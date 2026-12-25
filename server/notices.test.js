/** Уведомления игроку на настоящей PostgreSQL (bigplan 77): отменённая сделка не сообщается, ушедший получит при входе, один раз. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import express from 'express';
import { createNoticeRoutes, initNoticeTables, notifyPlayers, pushNotices, saveNotices } from './notices.js';
import { purgeMarketHistory } from './market-retention.js';
import { realtimeHub } from './realtime.js';

const url = process.env.TEST_GUILD_DATABASE_URL;

describe.skipIf(!url)('уведомления игроку — PostgreSQL', () => {
  let admin, pool, server, base, ann, bob, station, sent;
  const schema = `notices_test_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 4 });
    await pool.query('CREATE TABLE users (id SERIAL PRIMARY KEY, service_account BOOLEAN)');
    await initNoticeTables(pool);
    await initNoticeTables(pool);
    const app = express();
    app.use(express.json());
    createNoticeRoutes(app, pool, (req, _res, next) => { req.userId = Number(req.get('Test-User')); next(); });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
    vi.spyOn(realtimeHub, 'sendToUser').mockImplementation((userId, event, payload) => { sent.push({ userId, event, payload }); });
  }, 30000);

  afterAll(async () => {
    vi.restoreAllMocks();
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE users CASCADE');
    const id = async (service) => (await pool.query('INSERT INTO users (service_account) VALUES ($1) RETURNING id', [service])).rows[0].id;
    ann = await id(null);
    bob = await id(false);
    station = await id(true);
    sent = [];
  });

  const list = async (user) => (await (await fetch(`${base}/api/notices`, { headers: { 'Test-User': user } })).json()).notices;
  const received = (user, upTo) => fetch(`${base}/api/notices/received`, {
    method: 'POST', headers: { 'Test-User': user, 'Content-Type': 'application/json' }, body: JSON.stringify({ upTo }),
  });

  it('отменённая транзакция не оставляет уведомления, а проведённая — оставляет', async () => {
    const client = await pool.connect();
    await client.query('BEGIN');
    await saveNotices(client, [{ playerId: ann, title: 'Отменено' }]);
    await client.query('ROLLBACK');
    await client.query('BEGIN');
    const saved = await saveNotices(client, [{ playerId: ann, title: 'Продано', message: 'Руда 5', tone: 'success', link: { to: 'market', tab: 'global' } }]);
    await client.query('COMMIT');
    client.release();
    pushNotices(saved);
    const [notice, ...rest] = await list(ann);
    expect(rest).toEqual([]);
    expect(notice).toMatchObject({ title: 'Продано', message: 'Руда 5', tone: 'success', link: { to: 'market', tab: 'global' } });
    expect(notice.createdAt).toBeGreaterThan(Date.now() - 60_000);
    expect(sent).toEqual([{ userId: ann, event: 'player.notice', payload: notice }]);
  });

  it('персонажам станции не пишем, чужого не видно', async () => {
    await notifyPlayers(pool, [{ playerId: station, title: 'Станции' }, { playerId: bob, title: 'Бобу' }]);
    expect(sent.map((s) => s.userId)).toEqual([bob]);
    expect(await list(station)).toEqual([]);
    expect(await list(ann)).toEqual([]);
  });

  it('«получено» закрывает своё до номера, а пришедшее позже ждёт', async () => {
    await notifyPlayers(pool, [{ playerId: ann, title: '1' }, { playerId: bob, title: 'b' }, { playerId: ann, title: '2' }]);
    const [first, second] = await list(ann);
    expect([first.title, second.title]).toEqual(['1', '2']);
    await received(ann, Number(first.id));
    expect((await list(ann)).map((n) => n.title)).toEqual(['2']);
    await received(ann, 1e9);
    expect(await list(ann)).toEqual([]);
    expect(await list(bob)).toHaveLength(1);
    for (const bad of [0, 'x', null, 1.5]) expect((await received(ann, bad)).status).toBe(400);
  });

  it('сбой записи событие не роняет, а месячное убирает чистка', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(notifyPlayers({ query: () => Promise.reject(new Error('нет связи')) }, [{ playerId: ann, title: 'x' }])).resolves.toBeUndefined();
    quiet.mockRestore();
    await notifyPlayers(pool, [{ playerId: ann, title: 'старое' }, { playerId: ann, title: 'новое' }]);
    await pool.query("UPDATE player_notices SET created_at = NOW() - INTERVAL '31 days' WHERE title = 'старое'");
    const client = await pool.connect();
    await purgeMarketHistory(client, { pauseMs: 0 });
    client.release();
    expect((await list(ann)).map((n) => n.title)).toEqual(['новое']);
  });
});
