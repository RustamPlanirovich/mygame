/** Запуск только с явно заданной TEST_GUILD_DATABASE_URL; свои таблицы в отдельной схеме. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import express from 'express';
import { initMarketTables, placeMarketOrder, closeOrderAndRefund, createMarketRoutes } from '../market.js';
import { createGuildRoutes } from '../guilds.js';
import { initCharacterTables } from '../contact-character.js';
import { initContactTables } from '../contact.js';
import { initTradingGuild, stepTradingGuild } from './index.js';
import { STEP_MS, RESOURCES } from './engine.js';
import { beginTx, acquireMarketLock, lockVaultRows, vaultCredit, dbUnits, VAULT_CREDITS } from '../market-vault.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
describe.skipIf(!url)('Торговая гильдия — транзакции PostgreSQL', () => {
  let admin, pool, server, baseUrl;
  const schema = `guild_test_${process.pid}_${Date.now()}`;
  let now, guildId, playerId;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 8 });
    await pool.query(`CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL)`);
    await initMarketTables(pool);
    await pool.query('CREATE TABLE market_sim_resource_quotes (resource TEXT PRIMARY KEY, price NUMERIC)');
    await initTradingGuild(pool);
    // Список гильдий прячет гильдию выключенного персонажа — таблица персонажей должна быть.
    await initContactTables(pool);
    await initCharacterTables(pool);
    const app = express();
    app.use(express.json());
    const auth = (req, _res, next) => { req.userId = playerId; next(); };
    createGuildRoutes(app, pool, auth);
    createMarketRoutes(app, pool, auth);
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  }, 30000);

  afterAll(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE users, market_vault_ledger RESTART IDENTITY CASCADE');
    now = Date.now();
    guildId = await initTradingGuild(pool, now);
    const user = await pool.query("INSERT INTO users (email, password) VALUES ('player@example.invalid', '') RETURNING id");
    playerId = user.rows[0].id;
  });

  async function transaction(fn) {
    const client = await beginTx(pool);
    try { await acquireMarketLock(client); const result = await fn(client); await client.query('COMMIT'); return result; }
    catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }

  async function fund(id, resource, amount) {
    await transaction(async client => {
      await lockVaultRows(client, [{ playerId: id, resource }]);
      await vaultCredit(client, id, resource, dbUnits(amount), 'test_deposit');
    });
  }

  async function assertLedger() {
    const mismatch = await pool.query(`SELECT v.* FROM market_vault v
      LEFT JOIN (SELECT player_id, resource, SUM(delta) AS total FROM market_vault_ledger GROUP BY player_id, resource) l
      USING (player_id, resource) WHERE v.available + v.locked <> COALESCE(l.total, 0) OR v.available < 0 OR v.locked < 0`);
    expect(mismatch.rows).toEqual([]);
  }

  it('старт и конкурирующие шаги не дублируют капитал и ордеры', async () => {
    expect(await initTradingGuild(pool, now)).toBe(guildId);
    const results = await Promise.all([stepTradingGuild(pool, { now }), stepTradingGuild(pool, { now })]);
    expect(results.sort()).toEqual([false, true]);
    expect((await pool.query("SELECT * FROM market_orders WHERE status = 'open'")).rowCount).toBe(8);
    expect((await pool.query("SELECT * FROM market_vault_ledger WHERE reason = 'guild_initial_capital'")).rowCount).toBe(5);
    await assertLedger();
  });

  it('одинокий игрок покупает товар с настоящим серверным списанием', async () => {
    await stepTradingGuild(pool, { now });
    await fund(playerId, VAULT_CREDITS, '10000');
    const before = await pool.query('SELECT SUM(available + locked)::text AS total FROM market_vault WHERE resource = $1', [VAULT_CREDITS]);
    const response = await fetch(`${baseUrl}/api/market/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'buy', resource: 'ore', quantity: '10', pricePerUnit: '100' }) });
    const body = await response.json();
    expect(body.ok, JSON.stringify(body)).toBe(true);
    expect(body.executedTrades).toHaveLength(1);
    const vault = await pool.query('SELECT available::text AS available FROM market_vault WHERE player_id = $1 AND resource = $2', [playerId, 'ore']);
    expect(dbUnits(vault.rows[0].available)).toBe(dbUnits('10'));
    const after = await pool.query('SELECT SUM(available + locked)::text AS total FROM market_vault WHERE resource = $1', [VAULT_CREDITS]);
    const fee = (await pool.query('SELECT SUM(fee)::text AS fee FROM market_trades')).rows[0].fee;
    expect(dbUnits(before.rows[0].total) - dbUnits(after.rows[0].total)).toBe(dbUnits(fee));
    await assertLedger();
  });

  it('гильдия покупает у игрока, частичный остаток отменяется с возвратом', async () => {
    await stepTradingGuild(pool, { now });
    await fund(playerId, 'ore', '1000');
    const order = await transaction(client => placeMarketOrder(client, {
      playerId, type: 'sell', resource: 'ore', quantity: '1000', pricePerUnit: '0.01',
    }));
    expect(order.executedTrades).toHaveLength(1);
    const after = (await pool.query('SELECT * FROM market_orders WHERE id = $1', [order.newOrder.id])).rows[0];
    expect(after.status).toBe('partial');
    await transaction(client => closeOrderAndRefund(client, after, 'cancelled'));
    const vault = (await pool.query('SELECT available::text AS available, locked::text AS locked FROM market_vault WHERE player_id = $1 AND resource = $2', [playerId, 'ore'])).rows[0];
    expect(dbUnits(vault.locked)).toBe(0n);
    expect(dbUnits(vault.available)).toBe(dbUnits('900'));
    await assertLedger();
  });

  it('два покупателя не могут получить одну партию дважды', async () => {
    await stepTradingGuild(pool, { now });
    const second = (await pool.query("INSERT INTO users (email, password) VALUES ('second@example.invalid', '') RETURNING id")).rows[0].id;
    for (const id of [playerId, second]) await fund(id, VAULT_CREDITS, '50000');
    const results = await Promise.all([playerId, second].map(id => transaction(client => placeMarketOrder(client, {
      playerId: id, type: 'buy', resource: 'ore', quantity: '100', pricePerUnit: '100',
    }))));
    expect(results.reduce((sum, r) => sum + r.executedTrades.length, 0)).toBe(1);
    await assertLedger();
  });

  it('откат после хозяйственных списаний позволяет безопасно повторить шаг', async () => {
    await pool.query(`CREATE FUNCTION fail_guild_orders() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$`);
    await pool.query('CREATE TRIGGER fail_orders BEFORE INSERT ON market_orders FOR EACH ROW EXECUTE FUNCTION fail_guild_orders()');
    await expect(stepTradingGuild(pool, { now })).rejects.toThrow('test failure');
    expect((await pool.query("SELECT * FROM market_vault_ledger WHERE reason <> 'guild_initial_capital'")).rowCount).toBe(0);
    await pool.query('DROP TRIGGER fail_orders ON market_orders');
    await pool.query('DROP FUNCTION fail_guild_orders()');
    await stepTradingGuild(pool, { now });
    expect((await pool.query("SELECT * FROM market_orders WHERE status = 'open'")).rowCount).toBe(8);
    await assertLedger();
  });

  it('выключатель возвращает все резервы и не продолжает торговать', async () => {
    await stepTradingGuild(pool, { now });
    await stepTradingGuild(pool, { now: now + STEP_MS, enabled: false });
    expect((await pool.query("SELECT * FROM market_orders WHERE status IN ('open', 'partial')")).rowCount).toBe(0);
    expect((await pool.query('SELECT * FROM market_vault WHERE locked <> 0')).rowCount).toBe(0);
    const boundary = (await pool.query('SELECT MAX(id)::text AS id FROM market_vault_ledger')).rows[0].id;
    await stepTradingGuild(pool, { now: now + STEP_MS * 288 * 30 });
    const output = (await pool.query("SELECT SUM(delta)::text AS amount FROM market_vault_ledger WHERE id > $1 AND reason = 'guild_production' AND resource = 'ice'", [boundary])).rows[0].amount;
    expect(dbUnits(output)).toBe(dbUnits('20'));
    await assertLedger();
  });

  it('профиль закрыт для вступления и изменений, служебные поля не публикуются', async () => {
    await stepTradingGuild(pool, { now });
    for (const action of ['join', 'leave', 'promote', 'treasury/deposit']) {
      expect((await fetch(`${baseUrl}/api/guilds/${guildId}/${action}`, { method: 'POST' })).status).toBe(403);
    }
    const list = await (await fetch(`${baseUrl}/api/guilds`)).json();
    expect(list.ok, JSON.stringify(list)).toBe(true);
    expect(list.guilds[0].membershipClosed).toBe(true);
    expect(list.guilds[0].development.project.materials.length).toBeGreaterThan(0);
    expect(JSON.stringify(list)).not.toMatch(/organization_key|service_account|@trade\.invalid/);
    const leaderboard = await (await fetch(`${baseUrl}/api/traders/leaderboard`)).json();
    expect(leaderboard.traders).toEqual([]);
  });

  it('необеспеченная заявка не попадает в книгу', async () => {
    await expect(transaction(client => placeMarketOrder(client, {
      playerId, type: 'sell', resource: RESOURCES[0], quantity: '10', pricePerUnit: '1',
    }))).rejects.toMatchObject({ payload: { error: 'INSUFFICIENT_VAULT_BALANCE' } });
    expect((await pool.query('SELECT * FROM market_orders')).rowCount).toBe(0);
  });

  it('панель собственной гильдии игрока продолжает работать', async () => {
    const own = (await pool.query("INSERT INTO guilds (name, tag, leader_id) VALUES ('Своя гильдия', 'OWN', $1) RETURNING id", [playerId])).rows[0].id;
    await pool.query("INSERT INTO guild_members (guild_id, player_id, role) VALUES ($1, $2, 'leader')", [own, playerId]);
    const result = await (await fetch(`${baseUrl}/api/guilds/my`)).json();
    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(result.guild.id).toBe(own);
    expect(result.guild.membershipClosed).toBe(false);
  });

  it('поставки игрока попадают в проект, завершение переживает повторный шаг', async () => {
    await stepTradingGuild(pool, { now });
    await fund(playerId, 'steel', '1600');
    await transaction(client => placeMarketOrder(client, {
      playerId, type: 'sell', resource: 'steel', quantity: '1600', pricePerUnit: '0.1',
    }));
    let state;
    for (let tick = 1; tick <= 36; tick++) {
      await stepTradingGuild(pool, { now: now + tick * STEP_MS });
      state = (await pool.query('SELECT state FROM trading_guild_state')).rows[0].state;
      if (state.project.finishAt) break;
    }
    expect(state.project.finishAt).toBeGreaterThan(now);
    await stepTradingGuild(pool, { now: state.project.finishAt });
    expect(await stepTradingGuild(pool, { now: state.project.finishAt })).toBe(false);
    const guild = (await pool.query('SELECT level FROM guilds WHERE id = $1', [guildId])).rows[0];
    expect(guild.level).toBe(2);
    await assertLedger();
  });
});
