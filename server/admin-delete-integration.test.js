/**
 * Удаление игрока из админки на настоящей PostgreSQL (аудит 12.2026, п. 175).
 *
 * Правила расчёта с биржей проверяет player-exchange-cleanup.test.js; здесь — сам маршрут:
 * удаление проходит у игрока с историей займов, чужой залог возвращается, а любой отказ
 * откатывает расчёт целиком. Запускается только с явно заданной TEST_GUILD_DATABASE_URL.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import express from 'express';
import { initMarketTables, placeMarketOrder } from './market.js';
import { initP2PLendingTables } from './p2p-lending.js';
import { borrowLoan, createLoanOffer, p2pTransaction } from './p2p-service.js';
import { dbUnits, lockVaultRows, vaultCredit, VAULT_CREDITS } from './market-vault.js';
import { initTradingGuild } from './trading-guild/index.js';
import { createAdminRoutes, initAdminTables } from './admin.js';

const url = process.env.TEST_GUILD_DATABASE_URL;

describe.skipIf(!url)('Удаление игрока из админки — PostgreSQL', () => {
  let admin, pool, server, base, boss, leaving, friend;
  const schema = `admin_delete_test_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 12 });
    await pool.query(`
      CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL DEFAULT '',
                          role TEXT NOT NULL DEFAULT 'player', current_slot_id INTEGER);
      CREATE TABLE sessions (id SERIAL PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
                             token TEXT, expires_at TIMESTAMPTZ, last_activity_at TIMESTAMPTZ);
      CREATE TABLE game_slots (id SERIAL PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, name TEXT);
    `);
    await initMarketTables(pool);
    await initP2PLendingTables(pool);
    await pool.query('CREATE TABLE market_sim_resource_quotes (resource TEXT PRIMARY KEY, price NUMERIC)');
    await initTradingGuild(pool);
    await initAdminTables(pool);
    const app = express();
    app.use(express.json());
    createAdminRoutes(app, pool, (req, _res, next) => { req.userId = Number(req.get('Test-User')); next(); });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 30000);

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE users, guilds, market_vault_ledger, admin_audit_log RESTART IDENTITY CASCADE');
    [boss, leaving, friend] = (await pool.query(
      "INSERT INTO users (email, role) VALUES ('boss@test.invalid', 'admin'), ('leaving@test.invalid', 'player'), ('friend@test.invalid', 'player') RETURNING id"
    )).rows.map((r) => r.id);
    for (const playerId of [leaving, friend]) {
      await tx(async (client) => {
        await lockVaultRows(client, [{ playerId, resource: VAULT_CREDITS }]);
        await vaultCredit(client, playerId, VAULT_CREDITS, dbUnits('20000'), 'test_deposit');
      });
    }
  });

  const tx = (action) => p2pTransaction(pool, action);
  const remove = async (id, email = 'leaving@test.invalid') => {
    const response = await fetch(`${base}/api/admin/players/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'Test-User': String(boss) },
      body: JSON.stringify({ confirmEmail: email }),
    });
    return { status: response.status, ...(await response.json()) };
  };
  const exists = async (id) => (await pool.query('SELECT 1 FROM users WHERE id = $1', [id])).rowCount === 1;
  const credits = async (id) => (await pool.query(
    `SELECT available::float8 AS available, locked::float8 AS locked FROM market_vault
      WHERE player_id = $1 AND resource = $2`, [id, VAULT_CREDITS])).rows[0];
  const buy = (playerId) => tx((client) => placeMarketOrder(client, {
    playerId, type: 'buy', resource: 'steel', quantity: '10', pricePerUnit: '5', organization: true,
  }));

  it('игрок с займом и заявкой удаляется, залог возвращается заёмщику', async () => {
    await buy(leaving);
    await tx(async (client) => {
      const offer = await createLoanOffer(client, leaving, {
        amount: '1000', interestRate: '0.2', termDays: 30, requiresCollateral: true,
      });
      await borrowLoan(client, offer.id, friend);
    });
    expect((await credits(friend)).locked).toBeGreaterThan(0);

    const answer = await remove(leaving);

    expect(answer).toMatchObject({ status: 200, ok: true, deleted: { id: leaving } });
    expect(answer.cascade).toMatchObject({ p2pLoans: 1, marketOrders: 1, guilds: [], exchange: { closedLoans: 1, cancelledOrders: 1 } });
    expect(await exists(leaving)).toBe(false);
    expect((await credits(friend)).locked).toBe(0);
    // Запись об удалении переживает игрока и хранит, что вернули и что списали.
    const log = await pool.query("SELECT details FROM admin_audit_log WHERE action = 'player.delete'");
    expect(log.rows[0].details.cascade.exchange).toMatchObject({ closedLoans: 1 });
  });

  it('служебный счёт биржи: понятный отказ 409, а не ошибка сервера', async () => {
    await pool.query('UPDATE users SET service_account = true WHERE id = $1', [leaving]);
    const answer = await remove(leaving);
    expect(answer).toMatchObject({ status: 409, ok: false, error: 'SERVICE_ACCOUNT' });
    expect(answer.message).toMatch(/биржа/);
    expect(await exists(leaving)).toBe(true);
  });

  it('отказ после расчёта с биржей откатывает его: заявка и сейф остаются на месте', async () => {
    await buy(leaving);
    const before = await credits(leaving);
    // Чужая таблица без каскада — та же ошибка, на которой удаление падало до п. 175.
    await pool.query('CREATE TABLE stray (user_id INTEGER REFERENCES users(id))');
    try {
      await pool.query('INSERT INTO stray VALUES ($1)', [leaving]);
      expect((await remove(leaving)).status).toBe(500);
    } finally {
      await pool.query('DROP TABLE stray');
    }
    expect(await exists(leaving)).toBe(true);
    expect(await credits(leaving)).toEqual(before);
    expect((await pool.query("SELECT 1 FROM market_orders WHERE status = 'open'")).rowCount).toBe(1);
  });
});
