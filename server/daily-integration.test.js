/**
 * Награда за карту дня на настоящей PostgreSQL (bigplan 80): один раз за сутки, в основную игру, а не в забег.
 * Запускается только с явно заданной TEST_GUILD_DATABASE_URL.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import express from 'express';
import { initAdminTables } from './admin.js';
import { createDailyRoutes, dailyDay, initDailyTables, previousDay } from './daily.js';
import { setServerTuning } from './game-params.js';
import { addPlayerNameColumns } from './player-names.js';
import { realtimeHub } from './realtime.js';

const url = process.env.TEST_GUILD_DATABASE_URL;

describe.skipIf(!url)('Карта дня — PostgreSQL', () => {
  let admin, pool, server, base, ann, sent;
  const schema = `daily_test_${process.pid}_${Date.now()}`;
  const today = dailyDay();

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 6 });
    await pool.query(`
      CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, role TEXT NOT NULL DEFAULT 'player', service_account BOOLEAN NOT NULL DEFAULT FALSE);
      CREATE TABLE sessions (user_id INTEGER, last_activity_at TIMESTAMPTZ);
      CREATE TABLE game_slots (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, last_played_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
      CREATE TABLE game_save (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, slot_id INTEGER, save_type TEXT NOT NULL DEFAULT 'auto', data JSONB, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    `);
    await addPlayerNameColumns(pool);
    // Второй старт сервера ничего не ломает.
    for (const init of [initAdminTables, initDailyTables]) { await init(pool); await init(pool); }
    const app = express();
    app.use(express.json());
    createDailyRoutes(app, pool, (req, _res, next) => { req.userId = Number(req.get('Test-User')); next(); });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
    vi.spyOn(realtimeHub, 'sendToUser').mockImplementation((userId, event, payload) => { sent.push({ userId, event, payload }); });
  }, 30_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    setServerTuning({});
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    setServerTuning({});
    sent = [];
    await pool.query('TRUNCATE users, game_slots, game_save, player_grants, daily_runs CASCADE');
    ann = (await pool.query("INSERT INTO users (email, game_name) VALUES ('ann@test.invalid', 'Анна') RETURNING id")).rows[0].id;
  });

  /** Игра; `ago` — сколько часов назад в неё играли. */
  async function slot(name, ago, mapId = 'map_crash_site') {
    const { rows } = await pool.query(
      "INSERT INTO game_slots (user_id, name, last_played_at) VALUES ($1, $2, NOW() - make_interval(hours => $3)) RETURNING id",
      [ann, name, ago],
    );
    await pool.query('INSERT INTO game_save (user_id, slot_id, data) VALUES ($1, $2, $3)', [ann, rows[0].id, { maps: { currentMapId: mapId } }]);
    return rows[0].id;
  }
  const call = async (method, path, body) => {
    const r = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', 'Test-User': String(ann) }, body: body && JSON.stringify(body),
    });
    return r.json();
  };
  const submit = (score, day = today) => call('POST', '/api/daily/score', { day, score });
  const grants = async () => (await pool.query('SELECT slot_id, deltas, source, admin_id FROM player_grants ORDER BY id')).rows;

  it('первый забег суток — 50 влияния в последнюю обычную игру, мимо забегов и песочницы', async () => {
    await slot('Старая', 90);
    const main = await slot('Основная', 5);
    await slot('Песочница', 2, 'map_creative');
    await slot(`Карта дня ${previousDay(today)}`, 1);
    await slot(`Карта дня ${today}`, 0);
    expect(await call('GET', '/api/daily')).toMatchObject({ ok: true, reward: 50, mine: null });
    expect(await submit(12)).toMatchObject({ ok: true, granted: 50, mine: { score: 12, rank: 1, rewarded: true } });
    expect(await grants()).toEqual([{ slot_id: main, deltas: { 'currency.influence': '50' }, source: 'daily', admin_id: null }]);
    expect(sent).toEqual([{ userId: ann, event: 'admin.grant.pending', payload: { grantId: expect.any(String), slotId: main, deltas: { 'currency.influence': '50' } } }]);
  });

  it('вторая попытка и повтор запроса не платят, вчерашний забег — отдельные сутки', async () => {
    await slot('Основная', 1);
    const replies = await Promise.all([submit(5), submit(5), submit(5), submit(5)]);
    expect(replies.map((r) => r.granted).sort()).toEqual([0, 0, 0, 50]);
    expect((await submit(99)).granted).toBe(0);
    expect(await grants()).toHaveLength(1);
    expect((await submit(3, previousDay(today))).granted).toBe(50);
  });

  it('пустой забег не в счёт, но и награды не лишает', async () => {
    await slot('Основная', 1);
    expect((await submit(0)).granted).toBe(0);
    expect((await submit(1)).granted).toBe(50);
  });

  it('основной игры нет — награда ждёт её, а не пропадает', async () => {
    await slot(`Карта дня ${today}`, 0);
    expect(await submit(7)).toMatchObject({ ok: true, granted: 0, mine: { rewarded: false } });
    const main = await slot('Новая', 0);
    expect((await submit(1)).granted).toBe(50);
    expect((await grants())[0].slot_id).toBe(main);
  });

  it('число — из редактора; ноль выключает награду', async () => {
    await slot('Основная', 1);
    setServerTuning({ 'daily.reward_influence': 0 });
    expect(await submit(4)).toMatchObject({ granted: 0, reward: 0 });
    setServerTuning({ 'daily.reward_influence': 120 });
    expect((await submit(4)).granted).toBe(120);
  });
});
