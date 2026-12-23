/**
 * Разбор тела, лимиты и ответ на ошибку — на настоящем express, без базы
 * (аудит 12.2026, пп. 1, 18, 87, 93, 179).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import express from 'express';
import { createBodyParsers, rateLimit, requestTimeout, sendServerError } from './http-middleware.js';

let server, port;
const crashes = [];
const onCrash = (e) => crashes.push(e);

beforeAll(async () => {
  process.on('uncaughtException', onCrash);
  const app = express();
  app.use(requestTimeout(150, { msFor: (req) => (req.path === '/slow-save' ? 2_000 : undefined) }));
  const parsers = createBodyParsers(express.json, { smallLimit: 1_000, largeLimit: 100_000 });
  app.use(parsers.early);
  const auth = (req, res, next) => (req.headers.authorization === 'Bearer ok' ? next() : res.status(401).json({ error: 'NOT_AUTHENTICATED' }));
  app.post('/public', (req, res) => res.json({ body: req.body }));
  app.post('/private', auth, parsers.late, (req, res) => res.json({ keys: Object.keys(req.body), length: JSON.stringify(req.body).length }));
  app.post(['/slow', '/slow-save'], auth, parsers.late, (_req, res) => res.json({ ok: true }));
  app.get('/fail/:code', (req, res) => sendServerError(req, res, Object.assign(new Error('invalid input syntax for type integer'), { code: req.params.code })));
  const byToken = (req) => Boolean(req.headers.authorization);
  app.get('/limited',
    rateLimit({ name: 'anon', limit: 2, windowMs: 60_000, skip: byToken }),
    (req, _res, next) => { req.userId = req.headers['x-user']; next(); },
    rateLimit({ name: 'player', limit: 2, windowMs: 60_000, skip: (req) => !byToken(req) }),
    (_req, res) => res.json({ ok: true }));
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  port = server.address().port;
});

afterAll(async () => {
  process.off('uncaughtException', onCrash);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

/** Запрос, тело которого уходит частями с паузой между ними. */
function send(path, parts, { headers = {}, pauseMs = 0, method = 'POST' } = {}) {
  const chunks = parts.map((p) => Buffer.from(p));
  const length = chunks.reduce((n, c) => n + c.length, 0);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { ...(length ? { 'Content-Type': 'application/json' } : {}), ...(length && !headers['Transfer-Encoding'] ? { 'Content-Length': length } : {}), ...headers } }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
    });
    req.on('error', reject);
    (async () => {
      for (const [i, chunk] of chunks.entries()) {
        if (i > 0) await new Promise((r) => setTimeout(r, pauseMs));
        req.write(chunk);
      }
      req.end();
    })();
  });
}

const TOKEN = { Authorization: 'Bearer ok' };

describe('разбор тела', () => {
  it('хвост после сжатого тела не роняет процесс (GHSA-27r3-jxmh-p828, body-parser < 2.4.0)', async () => {
    const frame = Buffer.concat([gzipSync('{"a":1}'), Buffer.alloc(2)]);
    await send('/private', [frame, 'trailing'], { headers: { ...TOKEN, 'Content-Encoding': 'gzip' }, pauseMs: 50 });
    await new Promise((r) => setTimeout(r, 100));
    expect(crashes).toEqual([]);
  });

  it('большое и сжатое тело разбирается только после входа', async () => {
    const big = JSON.stringify({ pad: 'x'.repeat(5_000) });
    expect((await send('/private', ['['.repeat(5_000)])).status).toBe(401);
    expect((await send('/private', [gzipSync(big)], { headers: { 'Content-Encoding': 'gzip' } })).status).toBe(401);
    expect(await send('/private', [big], { headers: TOKEN })).toMatchObject({ status: 200, body: { keys: ['pad'], length: big.length } });
    expect(await send('/private', [gzipSync(big)], { headers: { ...TOKEN, 'Content-Encoding': 'gzip' } })).toMatchObject({ status: 200, body: { length: big.length } });
  });

  it('предел считается по распакованному размеру', async () => {
    const bomb = gzipSync(JSON.stringify({ pad: 'x'.repeat(200_000) }));
    expect(bomb.length).toBeLessThan(1_000);
    expect(await send('/private', [bomb], { headers: { ...TOKEN, 'Content-Encoding': 'gzip' } })).toMatchObject({ status: 413, body: { error: 'PAYLOAD_TOO_LARGE' } });
  });

  it('без тела req.body — пустой объект, битый JSON — 400, неизвестное сжатие — 415', async () => {
    expect(await send('/public', [])).toEqual({ status: 200, body: { body: {} } });
    expect(await send('/public', ['{"a":'])).toMatchObject({ status: 400, body: { error: 'INVALID_JSON' } });
    expect(await send('/private', ['{}'], { headers: { ...TOKEN, 'Content-Encoding': 'lzma' } })).toMatchObject({ status: 415 });
    // Тело без длины и без токена читается сразу: иначе вход через такой прокси не работал бы.
    expect(await send('/public', ['{"email":"a"}'], { headers: { 'Transfer-Encoding': 'chunked' } })).toMatchObject({ body: { body: { email: 'a' } } });
  });
});

describe('таймаут запроса', () => {
  it('медленная передача сейва укладывается в свой предел, остальные — нет', async () => {
    const parts = ['{"pad":"', 'x'.repeat(2_000), '"}'];
    expect((await send('/slow-save', parts, { headers: TOKEN, pauseMs: 150 })).status).toBe(200);
    expect(await send('/slow', parts, { headers: TOKEN, pauseMs: 150 })).toMatchObject({ status: 503, body: { error: 'REQUEST_TIMEOUT' } });
  });
});

describe('ответ на ошибку', () => {
  it('плохое значение — 400, занятая или оборванная база — 503, остальное — 500, и всегда без текста Postgres', async () => {
    for (const [code, status, error] of [['22P02', 400, 'INVALID_PARAMETER'], ['57014', 503, 'SERVICE_BUSY'], ['57P01', 503, 'SERVICE_BUSY'], ['42P01', 500, 'INTERNAL']]) {
      const reply = await send(`/fail/${code}`, [], { method: 'GET' });
      expect(reply).toMatchObject({ status, body: { ok: false, error } });
      expect(JSON.stringify(reply.body)).not.toContain('syntax');
    }
  });
});

describe('лимит запросов', () => {
  it('после входа считается на игрока, а не на адрес', async () => {
    const as = (user) => send('/limited', [], { method: 'GET', headers: { ...TOKEN, 'X-User': user } });
    const seen = [];
    for (const user of ['1', '1', '2', '2', '1']) seen.push((await as(user)).status);
    expect(seen).toEqual([200, 200, 200, 200, 429]);
  });
});
