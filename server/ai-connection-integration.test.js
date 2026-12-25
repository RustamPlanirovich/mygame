/** Настройки нейросети на настоящей PostgreSQL: кто видит, что хранится и что уходит в журнал. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import express from 'express';
import { createAuditLog, createRoleGuard } from './admin.js';
import { createAiConnectionRoutes, initAiConnectionTable, loadAiConnection } from './ai-connection.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
const KEY = 'sk-very-secret-abcd';

describe.skipIf(!url)('Подключение нейросети — PostgreSQL', () => {
  let admin, pool, server, base, provider;
  const schema = `ai_connection_test_${process.pid}_${Date.now()}`;
  const [BOSS, HELPER] = [1, 2];

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 4 });
    await pool.query(`
      CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT, role TEXT);
      INSERT INTO users (email, role) VALUES ('boss@test.invalid', 'admin'), ('helper@test.invalid', 'moderator');
      CREATE TABLE admin_audit_log (id SERIAL PRIMARY KEY, admin_id INTEGER, admin_email TEXT, action TEXT,
                                    target_user_id INTEGER, details JSONB, ip_address TEXT);
    `);
    await initAiConnectionTable(pool);
    const app = express();
    app.use(express.json());
    createAiConnectionRoutes(app, pool, (req, _res, next) => { req.userId = Number(req.get('Test-User')); next(); }, {
      guard: createRoleGuard(pool), audit: createAuditLog(pool), fetchImpl: (...args) => provider(...args),
    });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}/api/admin/ai-connection`;
  }, 30000);

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => { await pool.query('TRUNCATE ai_connection, admin_audit_log'); });

  const call = async (who, method, body, path = '') => {
    const response = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json', 'Test-User': String(who) }, body: body && JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, text, ...JSON.parse(text) };
  };
  const full = { baseUrl: 'https://ai.example.com/v1', model: 'my-model', apiKey: KEY };

  it('ключ не выходит ни в ответ, ни в базу открытым текстом, ни в журнал', async () => {
    const saved = await call(BOSS, 'PUT', full);
    expect(saved).toMatchObject({ status: 200, connection: { baseUrl: full.baseUrl, model: 'my-model', hasKey: true, keyTail: 'abcd' } });
    const dump = JSON.stringify([
      saved.text, (await call(BOSS, 'GET')).text,
      (await pool.query('SELECT * FROM ai_connection')).rows, (await pool.query('SELECT * FROM admin_audit_log')).rows,
    ]);
    expect(dump).not.toContain(KEY);
    expect((await pool.query('SELECT action, details FROM admin_audit_log')).rows).toEqual([
      { action: 'ai.connection', details: { baseUrl: full.baseUrl, model: 'my-model', key: 'новый' } },
    ]);
    expect(await loadAiConnection(pool)).toEqual(full);
  });

  it('без нового ключа остаётся прежний, но на чужой адрес он не уходит', async () => {
    await call(BOSS, 'PUT', full);
    await call(BOSS, 'PUT', { baseUrl: 'https://ai.example.com/v2', model: 'other' });
    expect(await loadAiConnection(pool)).toEqual({ baseUrl: 'https://ai.example.com/v2', model: 'other', apiKey: KEY });
    expect(await call(BOSS, 'PUT', { baseUrl: 'https://evil.example.org/v1', model: 'other' })).toMatchObject({ status: 400, error: 'KEY_REQUIRED' });
    expect((await loadAiConnection(pool)).baseUrl).toBe('https://ai.example.com/v2');
    await call(BOSS, 'PUT', { ...full, apiKey: '' });
    expect(await loadAiConnection(pool)).toBeNull();
  });

  it('цена за токены хранится рядом с моделью: не прислали — прежняя, null — убрана, ерунду не берём', async () => {
    await call(BOSS, 'PUT', { ...full, pricePerMillion: 0.42 });
    expect((await call(BOSS, 'PUT', { baseUrl: full.baseUrl, model: 'other' })).connection.pricePerMillion).toBe(0.42);
    for (const pricePerMillion of [-1, 20_000, '3', Number.NaN]) {
      const refused = await call(BOSS, 'PUT', { ...full, pricePerMillion });
      // NaN в JSON превращается в null, то есть в «убрать».
      if (Number.isNaN(pricePerMillion)) expect(refused.connection.pricePerMillion).toBeNull();
      else expect(refused).toMatchObject({ status: 400, error: 'INVALID_PRICE' });
    }
    expect((await call(BOSS, 'GET')).connection.pricePerMillion).toBeNull();
  });

  it('модератор и игрок не видят настроек и не меняют их', async () => {
    for (const [method, path] of [['GET', ''], ['PUT', ''], ['POST', '/test']]) {
      expect((await call(HELPER, method, method === 'GET' ? undefined : full, path)).status, method + path).toBe(403);
    }
    expect((await pool.query('SELECT 1 FROM ai_connection')).rowCount).toBe(0);
  });

  it('проверка: без настроек — подсказка, с ними — ответ модели или причина отказа', async () => {
    expect(await call(BOSS, 'POST', {}, '/test')).toMatchObject({ status: 400, error: 'NOT_CONFIGURED' });
    await call(BOSS, 'PUT', full);
    provider = async () => new Response(JSON.stringify({ choices: [{ message: { content: ' Связь есть. ' } }], usage: { total_tokens: 12 } }));
    expect(await call(BOSS, 'POST', {}, '/test')).toMatchObject({ status: 200, answer: 'Связь есть.', tokens: 12 });
    provider = async () => new Response('no money', { status: 402 });
    expect(await call(BOSS, 'POST', {}, '/test')).toMatchObject({ status: 502, message: 'Провайдер ответил 402 (кончились деньги на счёте). no money' });
  });

  it('негодные адрес, модель и ключ отклоняются до записи', async () => {
    for (const patch of [{ baseUrl: 'http://ai.example.com' }, { model: ' ' }, { apiKey: 'ключ' }, { apiKey: 'a b' }, { apiKey: 5 }]) {
      expect((await call(BOSS, 'PUT', { ...full, ...patch })).status, JSON.stringify(patch)).toBe(400);
    }
    expect((await pool.query('SELECT 1 FROM ai_connection')).rowCount).toBe(0);
  });
});
