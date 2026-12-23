/** Удаление игрока с открытыми делами на бирже: чужое возвращается, своё списывается (аудит 12.2026, п. 175). */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import express from 'express';
import { initMarketTables, placeMarketOrder } from './market.js';
import { initP2PLendingTables } from './p2p-lending.js';
import { p2pTransaction, createLoanOffer, borrowLoan, fundLoanRequest } from './p2p-service.js';
import { beginTx, acquireMarketLock, createVaultRoutes, lockVaultRows, vaultCredit, dbUnits, fromUnits, feeUnits, VAULT_CREDITS } from './market-vault.js';
import { findLedgerMismatches } from './market-retention.js';
import { initTradingGuild, stepTradingGuild } from './trading-guild/index.js';
import { closePlayerExchange } from './player-exchange-cleanup.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
describe.skipIf(!url)('Удаление игрока и биржа — PostgreSQL', () => {
  let admin, pool, server, base, leaving, friend, third;
  const schema = `cleanup_test_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 12 });
    await pool.query("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'player')");
    await initMarketTables(pool);
    await initP2PLendingTables(pool);
    await pool.query('CREATE TABLE market_sim_resource_quotes (resource TEXT PRIMARY KEY, price NUMERIC)');
    await initTradingGuild(pool);
    const app = express();
    app.use(express.json());
    createVaultRoutes(app, pool, (req, _res, next) => { req.userId = Number(req.get('Test-User')); next(); });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 30000);

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE users, market_vault_ledger RESTART IDENTITY CASCADE');
    [leaving, friend, third] = (await pool.query("INSERT INTO users (email) VALUES ('x@test.invalid'), ('y@test.invalid'), ('z@test.invalid') RETURNING id")).rows.map((r) => r.id);
    for (const id of [leaving, friend, third]) {
      await fund(id, VAULT_CREDITS, '20000');
      await fund(id, 'steel', '500');
    }
  });

  const tx = (action) => p2pTransaction(pool, action);
  const fund = (playerId, resource, amount) => tx(async (client) => {
    await lockVaultRows(client, [{ playerId, resource }]);
    await vaultCredit(client, playerId, resource, dbUnits(amount), 'test_deposit');
  });
  const order = (playerId, type, price, quantity = '100') => tx((client) =>
    placeMarketOrder(client, { playerId, type, resource: 'steel', quantity, pricePerUnit: price, organization: true }));
  async function offer(sellerId, buyerId, amount) {
    const response = await fetch(`${base}/api/market/offers`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Test-User': String(sellerId) },
      body: JSON.stringify({ offerResource: 'steel', offerAmount: amount, wantCredits: '50', buyerId }),
    });
    expect(response.status).toBe(200);
  }
  async function lend(lenderId, borrowerId, amount, requiresCollateral = false) {
    return tx(async (client) => {
      const created = await createLoanOffer(client, lenderId, { amount, interestRate: '0.2', termDays: 30, requiresCollateral });
      return (await borrowLoan(client, created.id, borrowerId)).loan;
    });
  }
  async function vault(playerId, resource) {
    const row = (await pool.query('SELECT available::text AS a, locked::text AS l FROM market_vault WHERE player_id = $1 AND resource = $2', [playerId, resource])).rows[0];
    return { available: dbUnits(row?.a ?? '0'), locked: dbUnits(row?.l ?? '0') };
  }
  async function wealth(resource) {
    const row = (await pool.query(`SELECT
      (SELECT COALESCE(SUM(available + locked), 0) FROM market_vault WHERE resource = $1)::text AS held,
      (SELECT COALESCE(-SUM(delta), 0) FROM market_vault_ledger WHERE resource = $1 AND (reason LIKE '%fee%' OR reason = 'account_closed'))::text AS gone`, [resource])).rows[0];
    return dbUnits(row.held) + dbUnits(row.gone);
  }
  /** То же, что сделает админка: закрыть дела и удалить строку игрока одной транзакцией. */
  async function remove(playerId) {
    const client = await beginTx(pool);
    try {
      const summary = await closePlayerExchange(client, playerId);
      const deleted = await client.query('DELETE FROM users WHERE id = $1', [playerId]);
      await client.query('COMMIT');
      return { ...summary, deleted: deleted.rowCount };
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }

  it('игрок со всеми видами обязательств удаляется, остальные получают своё до копейки', async () => {
    await order(leaving, 'sell', '9');
    await order(leaving, 'buy', '1');
    await order(leaving, 'sell', '5', '10');
    await order(friend, 'buy', '5', '10'); // состоявшаяся сделка между ними
    await offer(leaving, null, '50');
    await offer(friend, leaving, '70'); // товар друга заперт предложением для удаляемого
    await tx((client) => createLoanOffer(client, leaving, { amount: '1500', interestRate: '0.1', termDays: 10 }));
    const owed = await lend(friend, leaving, '2000');
    const secured = await lend(leaving, third, '3000', true);
    expect((await vault(third, VAULT_CREDITS)).locked).toBeGreaterThan(dbUnits('3000'));
    const before = { credits: await wealth(VAULT_CREDITS), steel: await wealth('steel'),
      friend: await vault(friend, VAULT_CREDITS), third: await vault(third, VAULT_CREDITS) };

    // Без расчёта база удаление отвергает — ровно то, на что жаловалась админка.
    await expect(pool.query('DELETE FROM users WHERE id = $1', [leaving])).rejects.toMatchObject({ code: '23503' });

    const summary = await remove(leaving);
    expect(summary).toMatchObject({ deleted: 1, cancelledOrders: 2, closedOffers: 2, paidDebts: 1, writtenOffDebt: '0', closedLoans: 1 });
    expect(summary.forgivenDebt).toBe(fromUnits(dbUnits(secured.remaining_balance)));

    // Друг получил долг с процентами (за вычетом своей комиссии 1% с процентов), товар снова его.
    const interest = dbUnits(owed.remaining_balance) - dbUnits('2000');
    const friendNow = await vault(friend, VAULT_CREDITS);
    expect(friendNow.available - before.friend.available).toBe(dbUnits('2000') + interest - feeUnits(interest, dbUnits('1')));
    expect((await vault(friend, 'steel')).locked).toBe(0n);
    // Третий получил обратно весь залог.
    expect(await vault(third, VAULT_CREDITS)).toEqual({ available: before.third.available + before.third.locked, locked: 0n });

    expect(await wealth(VAULT_CREDITS)).toBe(before.credits);
    expect(await wealth('steel')).toBe(before.steel);
    expect(await findLedgerMismatches(pool)).toEqual([]);
    expect((await pool.query('SELECT 1 FROM market_vault WHERE player_id = $1', [leaving])).rowCount).toBe(0);
  });

  it('денег на долг не хватает: кредитор получает всё, что было, остаток виден в сводке', async () => {
    const owed = await lend(friend, leaving, '10000');
    await tx(async (client) => {
      const created = await createLoanOffer(client, leaving, { amount: '25000', interestRate: '0.1', termDays: 10 });
      await borrowLoan(client, created.id, third);
    });
    // Часть денег заперта в собственном ордере: до кредитора должна дойти и она.
    await order(leaving, 'buy', '1', '1000');
    const own = await vault(leaving, VAULT_CREDITS);
    expect(own.locked).toBeGreaterThanOrEqual(dbUnits('1000'));
    const left = own.available + own.locked;
    const before = (await vault(friend, VAULT_CREDITS)).available;
    const summary = await remove(leaving);
    expect(dbUnits(summary.writtenOffDebt)).toBe(dbUnits(owed.remaining_balance) - left);
    expect((await vault(friend, VAULT_CREDITS)).available).toBeGreaterThan(before + left - dbUnits('10'));
    expect(await findLedgerMismatches(pool)).toEqual([]);
  });

  it('кредитор гильдии: гарантия возвращается в её резерв, служебный счёт удалить нельзя', async () => {
    const now = Date.now();
    await initTradingGuild(pool, now);
    await stepTradingGuild(pool, { now, lendingEnabled: true });
    const later = now + 4 * 3600000;
    await stepTradingGuild(pool, { now: later, lendingEnabled: true });
    const request = (await pool.query("SELECT id, borrower_id FROM p2p_loan_requests WHERE status = 'open'")).rows[0];
    await tx((client) => fundLoanRequest(client, request.id, leaving, later));
    const guarantees = async () => (await pool.query(`SELECT ((SELECT SUM(unallocated) FROM p2p_guarantee_funds)
      + (SELECT COALESCE(SUM(guarantee_credits), 0) FROM p2p_loans))::text AS n`)).rows[0].n;
    const before = dbUnits(await guarantees());
    await remove(leaving);
    expect(dbUnits(await guarantees())).toBe(before);
    expect((await pool.query('SELECT status, loan_id FROM p2p_loan_requests WHERE id = $1', [request.id])).rows[0]).toEqual({ status: 'funded', loan_id: null });
    expect(await findLedgerMismatches(pool)).toEqual([]);
    await expect(remove(request.borrower_id)).rejects.toMatchObject({ status: 409, code: 'SERVICE_ACCOUNT' });
    expect((await pool.query('SELECT 1 FROM users WHERE id = $1', [request.borrower_id])).rowCount).toBe(1);
  });

  it('удаление одновременно с торговлей: ни дедлока, ни потерянных денег', async () => {
    for (let i = 0; i < 5; i += 1) await order(leaving, 'sell', `${2 + i}`, '40');
    const before = { credits: await wealth(VAULT_CREDITS), steel: await wealth('steel') };
    const results = await Promise.allSettled([
      ...Array.from({ length: 6 }, (_, i) => order(friend, 'buy', `${2 + i}`, '30')),
      remove(leaving),
      ...Array.from({ length: 6 }, (_, i) => order(third, 'buy', `${2 + i}`, '30')),
      ...Array.from({ length: 3 }, () => order(leaving, 'buy', '1', '10')),
    ]);
    expect(results[6].status).toBe('fulfilled');
    // Отказ допустим только ордерам самого удалённого: его уже нет.
    expect(results.slice(0, 13).map((r) => r.status)).toEqual(Array(13).fill('fulfilled'));
    expect(await wealth(VAULT_CREDITS)).toBe(before.credits);
    expect(await wealth('steel')).toBe(before.steel);
    expect(await findLedgerMismatches(pool)).toEqual([]);
  }, 20000);

  it('лок биржи берётся раньше любых строк: пока идёт чужая сделка, игрок не заблокирован', async () => {
    const trading = await beginTx(pool);
    let removal;
    try {
      await acquireMarketLock(trading);
      removal = remove(leaving);
      await new Promise((resolve) => setTimeout(resolve, 300));
      // Обратный порядок локов — это дедлок: сделка ждёт строку игрока, удаление ждёт сделку.
      await expect(trading.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE NOWAIT', [leaving])).resolves.toMatchObject({ rowCount: 1 });
      await trading.query('COMMIT');
    } finally { trading.release(); }
    expect((await removal).deleted).toBe(1);
  });

  it('у игрока без единой сделки ничего не ломается', async () => {
    const idle = (await pool.query("INSERT INTO users (email) VALUES ('idle@test.invalid') RETURNING id")).rows[0].id;
    expect(await remove(idle)).toMatchObject({ deleted: 1, cancelledOrders: 0, closedOffers: 0, vault: {} });
  });
});
