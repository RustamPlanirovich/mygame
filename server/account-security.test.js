/**
 * Восстановление доступа и смена пароля (bigplan 55).
 *
 * Чистая часть (адрес для ссылок, хеш токена) идёт всегда. Сценарий целиком — на настоящей
 * PostgreSQL и только с явно заданной TEST_GUILD_DATABASE_URL (как у остальных
 * интеграционных тестов): таблицы в отдельной схеме, которая удаляется в конце.
 *
 * На базе проверяется то, что чистыми функциями не поймать: письмо уходит на адрес без учёта
 * регистра и не уходит на чужой/служебный, ссылка одноразовая и гасит все сессии, ошибка в
 * пароле ссылку не сжигает, смена пароля из профиля оставляет текущее устройство.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import express from 'express';
import crypto from 'node:crypto';
import {
  createAccountSecurityRoutes,
  findUsersByEmail,
  hashResetToken,
  initAccountSecurityTables,
  issueResetToken,
  resetPathFor,
  resolvePublicUrl,
} from './account-security.js';
import { hashPassword, verifyPassword } from './auth-password.js';

describe('адрес для ссылок сброса', () => {
  it('берётся только из PUBLIC_URL, хвостовой слэш срезается', () => {
    expect(resolvePublicUrl({ PUBLIC_URL: 'https://game.example.com/', NODE_ENV: 'production' })).toBe(
      'https://game.example.com'
    );
  });

  it('в production без PUBLIC_URL ссылку не из чего собрать — null, а не адрес из запроса', () => {
    expect(resolvePublicUrl({ NODE_ENV: 'production' })).toBeNull();
    expect(resolvePublicUrl({})).toBe('http://localhost:5173');
  });

  it('токен во фрагменте: не попадает в access-лог и Referer', () => {
    expect(resetPathFor('abc')).toBe('/#reset=abc');
  });

  it('в базе лежит хеш, а не токен', () => {
    const token = crypto.randomBytes(32).toString('base64url');
    expect(hashResetToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashResetToken(token)).not.toContain(token);
    expect(hashResetToken(token)).toBe(hashResetToken(token));
  });
});

const url = process.env.TEST_GUILD_DATABASE_URL;

describe.skipIf(!url)('Восстановление доступа — PostgreSQL', () => {
  let admin, pool, server, base;
  const schema = `auth_test_${process.pid}_${Date.now()}`;
  const mailer = {
    enabled: true,
    mode: 'log',
    sent: [],
    async send(message) {
      this.sent.push(message);
    },
  };
  const ids = {};

  const api = async (path, { method = 'POST', body, token } = {}) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };

  const waitFor = async (predicate, ms = 3000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (await predicate()) return true;
      await new Promise((r) => setTimeout(r, 25));
    }
    return false;
  };

  const tokenFromMail = (mail) => /#reset=([A-Za-z0-9_-]+)/.exec(mail.text)?.[1];

  const sessionsOf = async (userId) =>
    (await pool.query('SELECT token FROM sessions WHERE user_id = $1 ORDER BY id', [userId])).rows.map((r) => r.token);

  const addSession = async (userId) => {
    const token = crypto.randomBytes(16).toString('hex');
    await pool.query(
      `INSERT INTO sessions (user_id, token, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 day')`,
      [userId, token]
    );
    return token;
  };

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, max: 4 });
    pool.on('connect', (client) => {
      client.query(`SET search_path TO ${schema}`);
    });
    await pool.query(`
      CREATE TABLE users (
        id SERIAL PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        service_account BOOLEAN NOT NULL DEFAULT false,
        banned_until TIMESTAMPTZ
      );
      CREATE TABLE sessions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token TEXT UNIQUE NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        user_agent TEXT,
        ip_address TEXT
      );
    `);
    await initAccountSecurityTables(pool);
    // Второй старт сервера на той же базе — схема та же, без ошибок.
    await initAccountSecurityTables(pool);

    const hash = await hashPassword('old-password-1');
    for (const [key, email, extra] of [
      ['alice', 'alice@test.io', {}],
      ['bob', 'bob@test.io', {}],
      ['bot', 'bot@test.io', { service_account: true }],
      ['banned', 'banned@test.io', { banned_until: 'infinity' }],
      // Заведены до нормализации: адрес лежит как его ввели, и есть пара, отличающаяся регистром.
      ['legacy', 'Legacy@Test.io', {}],
      ['dupUpper', 'Dup@Test.io', {}],
      ['dupLower', 'dup@test.io', {}],
    ]) {
      const result = await pool.query(
        'INSERT INTO users (email, password, service_account, banned_until) VALUES ($1, $2, $3, $4) RETURNING id',
        [email, hash, extra.service_account ?? false, extra.banned_until ?? null]
      );
      ids[key] = result.rows[0].id;
    }

    const app = express();
    app.use(express.json());
    const authMiddleware = async (req, res, next) => {
      const token = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
      const found = await pool.query('SELECT user_id FROM sessions WHERE token = $1', [token]);
      if (found.rowCount === 0) {
        res.status(401).json({ ok: false, error: 'INVALID_TOKEN' });
        return;
      }
      req.userId = found.rows[0].user_id;
      req.token = token;
      next();
    };
    const createSession = async (userId) => {
      const token = await addSession(userId);
      return { token, expiresAt: new Date(Date.now() + 86_400_000) };
    };
    createAccountSecurityRoutes(app, {
      pool,
      authMiddleware,
      createSession,
      mailer,
      publicUrl: 'https://game.test',
      supportContact: '@support_team',
    });
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 30000);

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) {
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    }
  });

  it('форма узнаёт, что письмо отправить можно, и куда писать без него', async () => {
    const { body } = await api('/api/auth/recovery', { method: 'GET' });
    expect(body).toMatchObject({ ok: true, email: true, contact: '@support_team', passwordMinLength: 8, renameDays: 7 });
  });

  it('аккаунт, сохранённый с заглавными, находится по адресу в любом регистре; у дублей точное совпадение первым', async () => {
    const legacy = await findUsersByEmail(pool, 'legacy@test.io');
    expect(legacy.map((u) => u.id)).toEqual([ids.legacy]);
    expect((await findUsersByEmail(pool, ' LEGACY@TEST.IO ')).map((u) => u.id)).toEqual([ids.legacy]);

    expect((await findUsersByEmail(pool, 'Dup@Test.io')).map((u) => u.id)).toEqual([ids.dupUpper, ids.dupLower]);
    expect((await findUsersByEmail(pool, 'dup@test.io')).map((u) => u.id)).toEqual([ids.dupLower, ids.dupUpper]);
    expect(await findUsersByEmail(pool, 'nobody@test.io')).toEqual([]);
  });

  it('письмо уходит на адрес, введённый в другом регистре; для чужого адреса ответ тот же, письма нет', async () => {
    const known = await api('/api/auth/password-reset/request', { body: { email: '  Alice@Test.IO ' } });
    expect(known).toEqual({ status: 200, body: { ok: true } });
    expect(await waitFor(() => mailer.sent.length === 1)).toBe(true);
    expect(mailer.sent[0].to).toBe('alice@test.io');
    expect(mailer.sent[0].text).toContain('https://game.test/#reset=');

    const unknown = await api('/api/auth/password-reset/request', { body: { email: 'nobody@test.io' } });
    expect(unknown).toEqual(known);
    // Письмо уходит в фоне после ответа — даём фону время и убеждаемся, что второго нет.
    await new Promise((r) => setTimeout(r, 300));
    expect(mailer.sent).toHaveLength(1);
  });

  it('повторный запрос в течение двух минут нового письма не шлёт; служебному аккаунту не шлёт никогда', async () => {
    await api('/api/auth/password-reset/request', { body: { email: 'alice@test.io' } });
    await api('/api/auth/password-reset/request', { body: { email: 'bot@test.io' } });
    await new Promise((r) => setTimeout(r, 300));
    expect(mailer.sent).toHaveLength(1);
  });

  it('ссылка: ошибка в пароле её не сжигает, смена гасит все сессии и пускает новой, повтор отвергается', async () => {
    const token = tokenFromMail(mailer.sent[0]);
    expect(token).toBeTruthy();
    const oldSessions = [await addSession(ids.alice), await addSession(ids.alice)];

    const check = await api('/api/auth/password-reset/check', { body: { token } });
    expect(check.body).toMatchObject({ ok: true, email: 'a***e@test.io' });

    const short = await api('/api/auth/password-reset/confirm', { body: { token, newPassword: 'short' } });
    expect(short.body.error).toBe('PASSWORD_TOO_SHORT');

    const done = await api('/api/auth/password-reset/confirm', { body: { token, newPassword: 'brand-new-pass' } });
    expect(done.body.ok).toBe(true);
    expect(typeof done.body.token).toBe('string');

    const left = await sessionsOf(ids.alice);
    expect(left).toEqual([done.body.token]);
    expect(left).not.toContain(oldSessions[0]);

    const stored = (await pool.query('SELECT password FROM users WHERE id = $1', [ids.alice])).rows[0].password;
    expect((await verifyPassword('brand-new-pass', stored)).ok).toBe(true);
    expect((await verifyPassword('old-password-1', stored)).ok).toBe(false);

    const again = await api('/api/auth/password-reset/confirm', { body: { token, newPassword: 'another-pass-2' } });
    expect(again.body.error).toBe('RESET_TOKEN_USED');
  });

  it('просроченная ссылка называет причину, а не «недействительна»', async () => {
    const { token } = await issueResetToken(pool, { userId: ids.bob, source: 'admin', ttlMs: -1000 });
    const check = await api('/api/auth/password-reset/check', { body: { token } });
    expect(check.body.error).toBe('RESET_TOKEN_EXPIRED');
    const garbage = await api('/api/auth/password-reset/check', { body: { token: 'x'.repeat(43) } });
    expect(garbage.body.error).toBe('RESET_TOKEN_INVALID');
  });

  it('заблокированному пароль меняется, но сессия не выдаётся', async () => {
    const { token } = await issueResetToken(pool, { userId: ids.banned, source: 'admin', ttlMs: 60_000 });
    const done = await api('/api/auth/password-reset/confirm', { body: { token, newPassword: 'banned-new-pass' } });
    expect(done.body).toEqual({ ok: true, token: null });
    expect(await sessionsOf(ids.banned)).toEqual([]);
  });

  it('смена пароля из профиля: неверный текущий — 400 (не 401), успех оставляет это устройство и гасит остальные', async () => {
    const current = await addSession(ids.bob);
    const other = await addSession(ids.bob);
    const { token: pendingLink } = await issueResetToken(pool, { userId: ids.bob, source: 'email', ttlMs: 60_000 });

    const wrong = await api('/api/auth/password', {
      token: current,
      body: { currentPassword: 'nope-nope-nope', newPassword: 'bob-new-password' },
    });
    expect(wrong).toEqual({ status: 400, body: { ok: false, error: 'CURRENT_PASSWORD_WRONG' } });

    const ok = await api('/api/auth/password', {
      token: current,
      body: { currentPassword: 'old-password-1', newPassword: 'bob-new-password' },
    });
    expect(ok.body).toEqual({ ok: true, sessionsRevoked: 1 });
    expect(await sessionsOf(ids.bob)).toEqual([current]);
    expect(await sessionsOf(ids.bob)).not.toContain(other);

    // Ссылка, выданная до смены пароля, больше не работает.
    const stale = await api('/api/auth/password-reset/check', { body: { token: pendingLink } });
    expect(stale.body.error).toBe('RESET_TOKEN_USED');
  });

  it('сессии: своё устройство помечено, чужую сессию завершить нельзя, «выйти на других» не трогает текущую', async () => {
    const bobCurrent = (await sessionsOf(ids.bob))[0];
    const bobOther = await addSession(ids.bob);
    const aliceSession = (await sessionsOf(ids.alice))[0];
    const aliceSessionId = (await pool.query('SELECT id FROM sessions WHERE token = $1', [aliceSession])).rows[0].id;

    const list = await api('/api/auth/sessions', { method: 'GET', token: bobCurrent });
    expect(list.body.sessions).toHaveLength(2);
    expect(list.body.sessions[0].current).toBe(true);
    expect(JSON.stringify(list.body)).not.toContain(bobCurrent);

    const foreign = await api(`/api/auth/sessions/${aliceSessionId}`, { method: 'DELETE', token: bobCurrent });
    expect(foreign.status).toBe(404);
    expect(await sessionsOf(ids.alice)).toEqual([aliceSession]);

    const others = await api('/api/auth/logout-others', { token: bobCurrent });
    expect(others.body).toEqual({ ok: true, sessionsRevoked: 1 });
    expect(await sessionsOf(ids.bob)).toEqual([bobCurrent]);
    expect(await sessionsOf(ids.bob)).not.toContain(bobOther);
  });
});
