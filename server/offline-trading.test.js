/** Офлайн-трейдер на настоящей PostgreSQL: одно отсутствие оплачивается один раз (аудит 12.2026, п. 34). */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import express from 'express';
import { initOfflineTradingTables, createOfflineTradingRoutes } from './offline-trading.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
describe.skipIf(!url)('Офлайн-трейдер — PostgreSQL', () => {
  let admin, pool, server, base, player, stranger, slot, strangerSlot;
  const schema = `offline_test_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 8 });
    await pool.query('CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL)');
    await pool.query('CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TIMESTAMPTZ NOT NULL)');
    await pool.query('CREATE TABLE game_slots (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT)');
    await pool.query('CREATE TABLE ai_oracle_data (data_type TEXT UNIQUE, data JSONB, generated_at TIMESTAMPTZ, expires_at TIMESTAMPTZ)');
    await initOfflineTradingTables(pool);
    const app = express();
    app.use(express.json());
    createOfflineTradingRoutes(app, pool, (req, _res, next) => { req.userId = Number(req.get('Test-User')); next(); });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}/api/offline-trading`;
  }, 30000);

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE users, sessions RESTART IDENTITY CASCADE');
    [player, stranger] = (await pool.query("INSERT INTO users (email) VALUES ('a@test.invalid'), ('b@test.invalid') RETURNING id")).rows.map((r) => r.id);
    slot = (await pool.query("INSERT INTO game_slots (user_id, name) VALUES ($1, 'мой') RETURNING id", [player])).rows[0].id;
    strangerSlot = (await pool.query("INSERT INTO game_slots (user_id, name) VALUES ($1, 'чужой') RETURNING id", [stranger])).rows[0].id;
  });

  async function call(path, body, method = 'POST') {
    const response = await fetch(base + path, {
      method,
      headers: { 'Test-User': String(player), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  }
  const saved = { autotraderEnabled: true, riskTolerance: 'balanced', maxInvestmentPercent: 5, takeProfitPercent: 10, stopLossPercent: 5, portfolio: [], balance: '100000' };
  async function leaveFor(hours) {
    expect((await call('/save-state', { slotId: slot, ...saved })).status).toBe(200);
    await pool.query(`UPDATE offline_trading_state SET last_activity_at = NOW() - make_interval(hours => $1)`, [hours]);
  }

  it('шесть одновременных входов получают одну выплату, в журнале одна запись', async () => {
    await leaveFor(10);
    // Без прогрева все запросы ждут одно готовое соединение и идут по очереди: гонки нет,
    // и проверка зелёная даже на коде без блокировки.
    await Promise.all(Array.from({ length: 8 }, () => pool.query('SELECT pg_sleep(0.05)')));
    const answers = await Promise.all(Array.from({ length: 6 }, () => call('/calculate', { slotId: slot })));
    expect(answers.map((a) => a.status)).toEqual(Array(6).fill(200));
    const paid = answers.filter((a) => a.body.hasOfflineProfit);
    expect(paid).toHaveLength(1);
    expect(answers.filter((a) => a.body.reason === 'too_short')).toHaveLength(5);

    const logs = (await pool.query('SELECT total_profit FROM offline_trading_logs')).rows;
    expect(logs).toEqual([{ total_profit: paid[0].body.totalProfit }]);
    const state = (await pool.query('SELECT total_offline_trades AS n, total_offline_profit::numeric::text AS sum FROM offline_trading_state')).rows[0];
    expect(state.n).toBe(paid[0].body.tradesExecuted);
    expect(Number(state.sum)).toBeCloseTo(Number(paid[0].body.totalProfit), 1);
  });

  it('сбой записи журнала откатывает расчёт: отсутствие можно оплатить повторно', async () => {
    await leaveFor(10);
    await pool.query("ALTER TABLE offline_trading_state ADD CONSTRAINT broken CHECK (total_offline_trades = 0) NOT VALID");
    try {
      expect((await call('/calculate', { slotId: slot })).status).toBe(500);
      expect((await pool.query('SELECT 1 FROM offline_trading_logs')).rowCount).toBe(0);
    } finally { await pool.query('ALTER TABLE offline_trading_state DROP CONSTRAINT broken'); }
    expect((await call('/calculate', { slotId: slot })).body.hasOfflineProfit).toBe(true);
  });

  it('кривой, несуществующий и чужой слот — понятный отказ, а не 500', async () => {
    for (const slotId of ['abc', 1.5, -1, 99999999999, {}, null]) {
      expect((await call('/save-state', { slotId, ...saved })).status).toBe(400);
      expect((await call('/calculate', { slotId })).status).toBe(400);
    }
    for (const slotId of [999999, strangerSlot]) {
      const answer = await call('/save-state', { slotId, ...saved });
      expect(answer).toMatchObject({ status: 404, body: { ok: false, error: 'SLOT_NOT_FOUND' } });
    }
    for (const path of ['/save-state', '/calculate', '/beacon-save']) expect((await call(path)).status).toBe(400);
    expect((await call('/heartbeat')).status).toBe(200);
    for (const query of ['slotId=abc', `slotId=${slot}&limit=-5`, `slotId=${slot}&limit=1.5`]) {
      expect((await call(`/history?${query}`, undefined, 'GET')).status).toBe(400);
    }
    expect((await call('/stats?slotId=abc', undefined, 'GET')).status).toBe(400);
  });

  it('негодные настройки и баланс не роняют запрос, текст ошибки базы наружу не уходит', async () => {
    const odd = await call('/save-state', { slotId: slot, ...saved, maxInvestmentPercent: 'много', riskTolerance: 'x'.repeat(50), balance: '1e999', portfolio: ['\u0000'] });
    expect(odd.status).toBe(200);
    await pool.query("UPDATE offline_trading_state SET last_activity_at = NOW() - INTERVAL '10 hours'");
    const answer = await call('/calculate', { slotId: slot });
    expect(answer.status).toBe(200);
    expect(answer.body.totalProfit).toBe('0.00');
    await pool.query('ALTER TABLE offline_trading_state RENAME TO hidden');
    try {
      const broken = await call('/calculate', { slotId: slot });
      expect(broken).toEqual({ status: 500, body: { ok: false, error: 'INTERNAL', message: expect.stringMatching(/[а-яё]/i) } });
    } finally { await pool.query('ALTER TABLE hidden RENAME TO offline_trading_state'); }
  });
});
