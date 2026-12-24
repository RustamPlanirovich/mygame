/** Очистка биржи на настоящей PostgreSQL: старое уходит, чужие деньги — никогда (аудит 12.2026, п. 91). */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { initMarketTables, placeMarketOrder } from './market.js';
import { beginTx, acquireMarketLock, lockVaultRows, vaultCredit, vaultBalance, dbUnits, VAULT_CREDITS } from './market-vault.js';
import { ensureMarketIndexes, findLedgerMismatches, purgeMarketHistory, runMarketRetention,
  GUILD_CHAT_KEEP } from './market-retention.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
describe.skipIf(!url)('Очистка таблиц биржи — PostgreSQL', () => {
  let admin, pool, service, player, other;
  const schema = `retention_test_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 8 });
    await pool.query("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'player')");
    await pool.query('CREATE TABLE game_slots (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT)');
    await initMarketTables(pool);
    const client = await pool.connect();
    try { expect((await ensureMarketIndexes(client)).size).toBe(5); } finally { client.release(true); }
  }, 30000);

  afterAll(async () => {
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE users, market_vault_ledger, market_price_history RESTART IDENTITY CASCADE');
    const rows = await pool.query(`INSERT INTO users (email, service_account) VALUES
      ('guild@test.invalid', TRUE), ('a@test.invalid', FALSE), ('b@test.invalid', FALSE) RETURNING id`);
    [service, player, other] = rows.rows.map((r) => r.id);
  });

  const purge = async (options = {}) => {
    const client = await pool.connect();
    try { return await purgeMarketHistory(client, { batchSize: 3, pauseMs: 0, ...options }); }
    finally { client.release(); }
  };
  const count = async (table, where = 'TRUE') =>
    (await pool.query(`SELECT COUNT(*)::int AS n FROM ${table} WHERE ${where}`)).rows[0].n;

  async function order({ owner = player, status = 'cancelled', age = 400, filled = 0, escrowCredits = 0, escrowResource = 0 } = {}) {
    const result = await pool.query(
      `INSERT INTO market_orders (player_id, order_type, resource, quantity, quantity_filled, price_per_unit, status,
         created_at, expires_at, escrow_credits, escrow_resource)
       VALUES ($1, 'buy', 'steel', 10, $2, 1, $3, NOW() - make_interval(days => $4), NOW() - make_interval(days => $4), $5, $6)
       RETURNING id`, [owner, filled, status, age, escrowCredits, escrowResource]);
    return result.rows[0].id;
  }
  async function trade({ age = 400, pending = null } = {}) {
    const [buy, sell] = [await order({ status: 'filled', age, filled: 10 }), await order({ status: 'filled', age, filled: 10, owner: other })];
    const id = (await pool.query(
      `INSERT INTO market_trades (buy_order_id, sell_order_id, buyer_id, seller_id, resource, quantity, price_per_unit, total_amount, fee, executed_at)
       VALUES ($1, $2, $3, $4, 'steel', 10, 1, 10, 0, NOW() - make_interval(days => $5)) RETURNING id`, [buy, sell, player, other, age])).rows[0].id;
    if (pending) {
      await pool.query(`INSERT INTO market_pending_transactions (trade_id, player_id, transaction_type, resource, resource_amount, credits_amount, status)
        VALUES ($1, $2, 'sell', 'steel', 10, 10, $3)`, [id, other, pending]);
    }
    return { id, buy, sell };
  }
  /** Движения журнала вместе с балансом сейфа: одно в сутки, от старых к новым. */
  async function history(playerId, resource, days) {
    let balance = 0;
    for (let age = days; age >= 0; age -= 1) {
      balance += 5;
      await pool.query(`INSERT INTO market_vault_ledger (player_id, resource, delta, balance_after, reason, created_at)
        VALUES ($1, $2, 5, $3, 'deposit', NOW() - make_interval(days => $4) - INTERVAL '1 minute')`, [playerId, resource, balance, age]);
    }
    await pool.query('INSERT INTO market_vault (player_id, resource, available) VALUES ($1, $2, $3)', [playerId, resource, balance]);
  }

  it('живые ордера и невозвращённые залоги остаются, сколько бы им ни было лет', async () => {
    const kept = [
      await order({ status: 'open' }),
      await order({ status: 'partial', filled: 5 }),
      await order({ status: 'cancelled', escrowCredits: 7 }),
      await order({ status: 'expired', escrowResource: 3 }),
      await order({ status: 'filled', filled: 10, escrowCredits: 0.000001 }),
      await order({ status: 'cancelled', age: 29 }),
    ];
    for (let i = 0; i < 7; i += 1) await order();
    const removed = await purge();
    expect(removed.emptyOrders).toBe(7);
    const left = (await pool.query('SELECT id FROM market_orders')).rows.map((r) => r.id);
    expect(left.sort()).toEqual(kept.sort());
  });

  it('сделка с незакрытым расчётом держит и себя, и оба ордера, и запись расчёта', async () => {
    const waiting = [await trade({ pending: 'pending' }), await trade({ pending: 'failed' })];
    const settled = await trade({ pending: 'applied' });
    const fresh = await trade({ age: 179 });
    await purge();
    const trades = (await pool.query('SELECT id, buy_order_id, sell_order_id FROM market_trades')).rows;
    expect(trades.map((t) => t.id).sort()).toEqual([...waiting, fresh].map((t) => t.id).sort());
    // Ссылки на ордера не обнулились: ON DELETE SET NULL сработал бы молча.
    expect(trades.every((t) => t.buy_order_id && t.sell_order_id)).toBe(true);
    expect(await count('market_pending_transactions', "status <> 'applied'")).toBe(2);
    expect(await count('market_orders', `id IN ('${settled.buy}', '${settled.sell}')`)).toBe(0);
    expect(await count('market_orders')).toBe(6);
  });

  it('журнал: гильдии — месяц, игроку — полгода, баланс по журналу сходится до и после', async () => {
    // Давно не тронутые остатки: единственная старая строка — от неё считается баланс. Стоят
    // первыми, как в жизни: чистка идёт по id и до строк после свежих просто не доходит.
    await pool.query(`INSERT INTO market_vault_ledger (player_id, resource, delta, balance_after, reason, created_at)
      VALUES ($1, 'gold', 9, 9, 'deposit', NOW() - INTERVAL '900 days'), ($2, 'gold', 4, 4, 'deposit', NOW() - INTERVAL '900 days')`, [other, service]);
    await pool.query("INSERT INTO market_vault (player_id, resource, available) VALUES ($1, 'gold', 9), ($2, 'gold', 4)", [other, service]);
    await history(service, 'steel', 60);
    await history(player, VAULT_CREDITS, 200);
    expect(await findLedgerMismatches(pool)).toEqual([]);

    await purge();
    expect(await count('market_vault_ledger', `player_id = ${service} AND resource = 'steel'`)).toBe(30);
    expect(await count('market_vault_ledger', `player_id = ${player}`)).toBe(180);
    expect(await count('market_vault_ledger', "resource = 'gold'")).toBe(2);
    expect(await findLedgerMismatches(pool)).toEqual([]);

    // Обратная сторона: сверка обязана замечать пропажу, иначе её «сходится» ничего не стоит.
    await pool.query('UPDATE market_vault SET available = available - 1 WHERE player_id = $1', [player]);
    expect(await findLedgerMismatches(pool)).toHaveLength(1);
    expect(await purge()).toMatchObject({ [`serviceLedger:${service}`]: 0, playerLedger: 0 });
  });

  it('без индексов ордера и сделки не трогаются: удаление шло бы полным чтением', async () => {
    await order();
    await trade();
    await pool.query('ALTER INDEX idx_trades_sell_order RENAME TO hidden_index');
    try {
      const removed = await purge();
      expect(removed).not.toHaveProperty('emptyOrders');
      expect(removed).not.toHaveProperty('trades');
      expect(await count('market_orders')).toBe(3);
    } finally { await pool.query('ALTER INDEX hidden_index RENAME TO idx_trades_sell_order'); }
  });

  it('операции сейфа живут, пока жива игра, а после её удаления — месяц (аудит 12.2026, пп. 25, 205)', async () => {
    const { rows: [slot] } = await pool.query("INSERT INTO game_slots (user_id, name) VALUES ($1, 'Игра') RETURNING id", [player]);
    const add = (slotId) => pool.query(`INSERT INTO market_vault_ops (player_id, id, slot_id, kind, resource, amount, save_id, revision, vault_seq, created_at)
      SELECT $1, gen_random_uuid(), $2, 'deposit', 'steel', 1, 1, 1, n, NOW() - make_interval(days => 27 + n) FROM generate_series(1, 4) n`, [player, slotId]);
    await add(slot.id);
    await add(slot.id + 1000);
    expect((await purge({ batchSize: 1 })).vaultOps).toBe(2);
    const left = async (slotId) =>
      (await pool.query('SELECT vault_seq FROM market_vault_ops WHERE slot_id = $1 ORDER BY 1', [slotId])).rows.map((r) => r.vault_seq);
    expect([await left(slot.id), await left(slot.id + 1000)]).toEqual([[1, 2, 3, 4], [1, 2]]);
  });

  it('цены: последняя настоящая остаётся; чат гильдии держит последнюю тысячу', async () => {
    await pool.query(`INSERT INTO market_price_history (resource, price, volume, recorded_at)
      SELECT 'steel', n, 1, NOW() - make_interval(days => 40 + n) FROM generate_series(1, 5) n`);
    const guild = (await pool.query("INSERT INTO guilds (name, tag, leader_id) VALUES ('Т', 'Т', $1) RETURNING id", [player])).rows[0].id;
    await pool.query(`INSERT INTO guild_chat (guild_id, player_id, player_name, message, created_at)
      SELECT $1, $2, 'а', n::text, NOW() + make_interval(secs => n) FROM generate_series(1, $3::int) n`, [guild, player, GUILD_CHAT_KEEP + 8]);
    await purge();
    expect((await pool.query('SELECT price::int AS price FROM market_price_history')).rows).toEqual([{ price: 1 }]);
    expect((await pool.query('SELECT MIN(message::int) AS first, COUNT(*)::int AS n FROM guild_chat')).rows[0]).toEqual({ first: 9, n: GUILD_CHAT_KEEP });
  });

  it('чистка идёт вместе с торговлей: ордера ставятся, суммы сходятся', async () => {
    await history(service, 'steel', 400);
    for (let i = 0; i < 40; i += 1) await order();
    const tx = async (action) => {
      const client = await beginTx(pool);
      try {
        await acquireMarketLock(client);
        const result = await action(client);
        await client.query('COMMIT');
        return result;
      } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    };
    await tx(async (client) => {
      const locked = await lockVaultRows(client, [{ playerId: player, resource: VAULT_CREDITS }]);
      expect(vaultBalance(locked, player, VAULT_CREDITS).availableU).toBe(0n);
      await vaultCredit(client, player, VAULT_CREDITS, dbUnits('100000'), 'test_deposit');
    });
    const cleaning = purge({ batchSize: 2, pauseMs: 1 });
    const placed = await Promise.all(Array.from({ length: 12 }, () => tx((client) => placeMarketOrder(client, {
      playerId: player, type: 'buy', resource: 'steel', quantity: '10', pricePerUnit: '1', now: Date.now(), organization: true,
    }))));
    expect(placed).toHaveLength(12);
    expect((await cleaning).emptyOrders).toBe(40);
    expect(await count('market_orders', "status = 'open'")).toBe(12);
    expect(await findLedgerMismatches(pool)).toEqual([]);
  }, 20000);

  it('второй одновременный прогон уступает первому, соединения не текут', async () => {
    const results = await Promise.all([runMarketRetention(pool, { pauseMs: 0 }), runMarketRetention(pool, { pauseMs: 0 })]);
    expect(results.filter((r) => r === null).length).toBeLessThanOrEqual(1);
    const held = await pool.connect();
    try {
      await held.query('SELECT pg_advisory_lock($1::bigint)', [0x4d524554]);
      expect(await runMarketRetention(pool)).toBeNull();
    } finally { held.release(true); }
    expect(await runMarketRetention(pool)).toBeTypeOf('object');
    expect(pool.totalCount - pool.idleCount).toBe(0);
  });
});
