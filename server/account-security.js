/**
 * Восстановление доступа, смена пароля и сессии игрока (bigplan 55).
 *
 * До этого пункта у игрока, забывшего пароль, не было НИЧЕГО: ни «Забыли пароль?» на форме
 * входа, ни смены пароля в профиле. Единственный путь — найти администратора, который через
 * админку придумает пароль и передаст его открытым текстом.
 *
 * Как устроен сброс:
 *   1. Игрок вводит e-mail → POST /password-reset/request. Ответ всегда одинаковый — по нему
 *      нельзя узнать, есть ли такой аккаунт; письмо уходит в фоне, после ответа (иначе время
 *      ответа выдало бы, нашёлся ли адрес).
 *   2. В письме ссылка `/#reset=<токен>`. Токен — во фрагменте, а не в пути или query: фрагмент
 *      не уходит на сервер, значит не попадает в access-лог nginx и в Referer.
 *   3. Страница проверяет токен (/check) и показывает, от какого аккаунта ссылка; новый пароль
 *      уходит в /confirm. Токен одноразовый, после смены гаснут все сессии и все прочие токены,
 *      а игрок сразу входит новой сессией.
 *
 * В базе лежит только sha256 от токена: утёкший дамп таблицы не даёт войти ни в один аккаунт.
 * Медленный хеш здесь не нужен — у токена 256 бит случайности, перебирать нечего.
 *
 * Запасной путь без почты — ссылку выдаёт администратор (admin.js, /players/:id/reset-link):
 * тот же токен, только срок дольше, потому что его передают через мессенджер.
 */
import crypto from 'node:crypto';
import { rateLimit, LIMITS } from './http-middleware.js';
import { verifyPassword, encodePasswordForStorage } from './auth-password.js';
import {
  PASSWORD_MIN_LENGTH,
  isPlausibleEmail,
  maskEmail,
  normalizeEmail,
  validateNewPassword,
} from './auth-policy.js';
import { buildPasswordResetMail } from './mailer.js';
import { RENAME_DAYS } from './player-names.js';

/** Ссылка из письма: час — достаточно, чтобы дойти до почты, и мало для пересланного письма. */
export const EMAIL_RESET_TTL_MS = 60 * 60_000;
/** Ссылка от администратора идёт через мессенджер, игрок может открыть её не сразу. */
export const ADMIN_RESET_TTL_MS = 24 * 60 * 60_000;
/** Не чаще одного письма на аккаунт за этот интервал — защита ящика игрока от спама. */
export const EMAIL_RESET_COOLDOWN_MS = 2 * 60_000;
/** И не больше стольких писем на аккаунт за сутки. */
export const EMAIL_RESET_DAILY_LIMIT = 5;

export function hashResetToken(token) {
  return crypto.createHash('sha256').update(String(token), 'utf8').digest('hex');
}

/** Путь, который открывает форму нового пароля. Разбирает его src/core/auth/resetLink.ts. */
export function resetPathFor(token) {
  return `/#reset=${token}`;
}

/**
 * Адрес игры для ссылок в письмах. Только из PUBLIC_URL, НЕ из заголовка Host запроса:
 * иначе злоумышленник запросит сброс чужого аккаунта с поддельным Host, и жертва получит
 * настоящее письмо со ссылкой на его домен — вместе с токеном.
 * Вне production без переменной — адрес dev-сервера vite.
 */
export function resolvePublicUrl(env = process.env) {
  const raw = String(env.PUBLIC_URL ?? '').trim().replace(/\/+$/, '');
  if (raw) return raw;
  return env.NODE_ENV === 'production' ? null : 'http://localhost:5173';
}

export async function initAccountSecurityTables(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL DEFAULT 'email',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      request_ip TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_tokens(user_id, created_at DESC);
  `);
  /*
   * Вход и регистрация ищут по LOWER(email) (auth-policy.js). Индекс НЕ уникальный: в базе уже
   * есть пара аккаунтов, отличающихся только регистром, и уникальный индекс просто не создался
   * бы. Новые дубли не появятся — регистрация проверяет LOWER(email) и пишет адрес в нижнем
   * регистре, а на точное значение уже стоит UNIQUE.
   */
  await pool.query('CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email))');
}

/**
 * Выпустить токен сброса. Возвращает сам токен — он нигде не сохраняется и показывается
 * ровно один раз (в письме или админке).
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {{ userId: number, source: 'email' | 'admin', ttlMs: number, createdBy?: number | null, ip?: string | null }} params
 */
export async function issueResetToken(db, { userId, source, ttlMs, createdBy = null, ip = null }) {
  const token = crypto.randomBytes(32).toString('base64url');
  const result = await db.query(
    `INSERT INTO password_reset_tokens (user_id, token_hash, source, created_by, expires_at, request_ip)
     VALUES ($1, $2, $3, $4, NOW() + ($5::bigint * INTERVAL '1 millisecond'), $6)
     RETURNING expires_at`,
    [userId, hashResetToken(token), source, createdBy, Math.round(ttlMs), ip]
  );
  return { token, expiresAt: result.rows[0].expires_at };
}

/**
 * Поиск аккаунтов по e-mail без учёта регистра. Сначала точное совпадение — для пары
 * аккаунтов-дублей из времён, когда регистр учитывался (см. idx_users_email_lower).
 */
export async function findUsersByEmail(db, rawEmail, columns = 'id, email') {
  const normalized = normalizeEmail(rawEmail);
  const exact = typeof rawEmail === 'string' ? rawEmail.trim() : '';
  const result = await db.query(
    `SELECT ${columns} FROM users WHERE LOWER(email) = $1 ORDER BY (email = $2) DESC, id LIMIT 5`,
    [normalized, exact]
  );
  return result.rows;
}

function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || null;
}

/**
 * @param {import('express').Express} app
 * @param {{
 *   pool: import('pg').Pool,
 *   authMiddleware: import('express').RequestHandler,
 *   createSession: (userId: number, userAgent?: string, ip?: string | null) => Promise<{ token: string, expiresAt: Date }>,
 *   mailer: ReturnType<typeof import('./mailer.js').createMailer>,
 *   supportContact?: string | null,
 *   publicUrl?: string | null,
 * }} deps
 */
export function createAccountSecurityRoutes(app, deps) {
  const { pool, authMiddleware, createSession, mailer } = deps;
  const supportContact = deps.supportContact?.trim() || null;
  const publicUrl = deps.publicUrl ?? resolvePublicUrl();
  const emailRecovery = mailer.enabled && publicUrl !== null;

  if (mailer.enabled && publicUrl === null) {
    console.warn('[auth] почта настроена, но PUBLIC_URL не задан — ссылку сброса не из чего собрать, восстановление по почте выключено.');
  }

  const bad = (res, status, error) => res.status(status).json({ ok: false, error });
  const fail = (res, e) => res.status(500).json({ ok: false, error: String(e?.message ?? e) });

  /*
   * Отдельное ведро: письма — это не перебор паролей, и пять попыток «не пришло, отправь ещё»
   * не должны съедать попытки входа из общего auth-ведра.
   */
  const resetRequestLimiter = rateLimit(LIMITS.passwordReset);
  const authLimiter = rateLimit(LIMITS.auth);

  // Что умеет восстановление на этом сервере — форма решает, обещать ли письмо.
  app.get('/api/auth/recovery', (_req, res) => {
    res.json({
      ok: true,
      email: emailRecovery,
      contact: supportContact,
      passwordMinLength: PASSWORD_MIN_LENGTH,
      // Регистрация спрашивает «Имя в игре», и о паузе между сменами говорит до выбора, а не после (bigplan 77).
      renameDays: RENAME_DAYS.get(),
    });
  });

  /**
   * Письмо уходит после ответа. Ошибки здесь только в лог: игроку уже ответили, и ответ
   * обязан быть одинаковым при любом исходе.
   */
  async function sendResetEmails(rawEmail, ip) {
    const accounts = await findUsersByEmail(pool, rawEmail, 'id, email, service_account');
    for (const account of accounts) {
      if (account.service_account) continue;
      const recent = await pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE created_at > NOW() - ($2::bigint * INTERVAL '1 millisecond'))::int AS recent,
           COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '1 day')::int AS today
         FROM password_reset_tokens WHERE user_id = $1 AND source = 'email'`,
        [account.id, EMAIL_RESET_COOLDOWN_MS]
      );
      const { recent: recentCount, today } = recent.rows[0];
      if (recentCount > 0 || today >= EMAIL_RESET_DAILY_LIMIT) {
        console.log(`[auth] сброс пароля #${account.id}: письмо не отправлено (лимит: ${recentCount} за 2 мин, ${today} за сутки)`);
        continue;
      }
      const { token } = await issueResetToken(pool, {
        userId: account.id,
        source: 'email',
        ttlMs: EMAIL_RESET_TTL_MS,
        ip,
      });
      const mail = buildPasswordResetMail({
        link: publicUrl + resetPathFor(token),
        ttlMinutes: Math.round(EMAIL_RESET_TTL_MS / 60_000),
        accountEmail: account.email,
      });
      await mailer.send({ to: account.email, ...mail });
      console.log(`[auth] сброс пароля #${account.id}: письмо отправлено`);
    }
  }

  app.post('/api/auth/password-reset/request', resetRequestLimiter, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    if (!isPlausibleEmail(email)) {
      bad(res, 400, 'INVALID_EMAIL');
      return;
    }
    if (!emailRecovery) {
      bad(res, 503, 'RECOVERY_EMAIL_DISABLED');
      return;
    }
    res.json({ ok: true });
    sendResetEmails(req.body.email, clientIp(req)).catch((e) => {
      console.error('[auth] не удалось отправить письмо сброса пароля:', e?.message ?? e);
    });
  });

  /** Состояние токена без побочных эффектов. */
  async function lookupToken(db, token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
    const result = await db.query(
      `SELECT t.id, t.user_id, t.expires_at, t.used_at, (t.expires_at > NOW()) AS alive,
              u.email, u.service_account
       FROM password_reset_tokens t JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = $1`,
      [hashResetToken(token)]
    );
    return result.rows[0] ?? null;
  }

  /** Код ошибки для мёртвого токена или null. Различаем случаи: «уже использована» и
   *  «устарела» ведут игрока к разным действиям (войти или запросить новую). */
  function tokenProblem(row) {
    if (!row || row.service_account) return 'RESET_TOKEN_INVALID';
    if (row.used_at) return 'RESET_TOKEN_USED';
    if (!row.alive) return 'RESET_TOKEN_EXPIRED';
    return null;
  }

  app.post('/api/auth/password-reset/check', authLimiter, async (req, res) => {
    try {
      const row = await lookupToken(pool, req.body?.token);
      const problem = tokenProblem(row);
      if (problem) {
        bad(res, 400, problem);
        return;
      }
      res.json({ ok: true, email: maskEmail(row.email), expiresAt: row.expires_at });
    } catch (e) {
      fail(res, e);
    }
  });

  app.post('/api/auth/password-reset/confirm', authLimiter, async (req, res) => {
    const { token, newPassword } = req.body ?? {};
    let client = null;
    try {
      const row = await lookupToken(pool, token);
      const problem = tokenProblem(row);
      if (problem) {
        bad(res, 400, problem);
        return;
      }
      // Пароль проверяем ДО того, как погасить токен: ошибка в пароле не должна сжигать ссылку.
      const passwordError = validateNewPassword(newPassword, { email: row.email });
      if (passwordError) {
        bad(res, 400, passwordError);
        return;
      }
      const stored = await encodePasswordForStorage(newPassword);

      client = await pool.connect();
      await client.query('BEGIN');
      /*
       * Гашение токена — условный UPDATE: из двух одновременных подтверждений одной ссылки
       * пройдёт ровно одно, второе получит 0 строк.
       */
      const consumed = await client.query(
        `UPDATE password_reset_tokens SET used_at = NOW()
         WHERE id = $1 AND used_at IS NULL AND expires_at > NOW()
         RETURNING user_id`,
        [row.id]
      );
      if (consumed.rowCount === 0) {
        await client.query('ROLLBACK');
        bad(res, 400, 'RESET_TOKEN_USED');
        return;
      }
      await client.query('UPDATE users SET password = $1 WHERE id = $2', [stored, row.user_id]);
      // Остальные ссылки этого аккаунта тоже мертвы: пароль уже другой.
      await client.query(
        'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
        [row.user_id]
      );
      // Сброс пароля — обычно реакция на «меня взломали» или «я не помню, где вошёл»: гасим всё.
      const killed = await client.query('DELETE FROM sessions WHERE user_id = $1', [row.user_id]);
      await client.query('COMMIT');
      client.release();
      client = null;
      console.log(`[auth] пароль #${row.user_id} изменён по ссылке сброса, сессий погашено: ${killed.rowCount}`);

      // Заблокированному новую сессию не выдаём: пароль сменён, а о бане расскажет вход.
      const ban = await pool.query(
        'SELECT (banned_until IS NOT NULL AND banned_until > NOW()) AS is_banned FROM users WHERE id = $1',
        [row.user_id]
      );
      if (ban.rows[0]?.is_banned) {
        res.json({ ok: true, token: null });
        return;
      }
      const session = await createSession(row.user_id, req.headers['user-agent'], clientIp(req));
      res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
    } catch (e) {
      if (client) {
        await client.query('ROLLBACK').catch(() => {});
        client.release();
      }
      fail(res, e);
    }
  });

  // Смена пароля из профиля. Текущая сессия остаётся, остальные гаснут.
  app.post('/api/auth/password', authMiddleware, authLimiter, async (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body ?? {};
      const result = await pool.query('SELECT email, password FROM users WHERE id = $1', [req.userId]);
      const user = result.rows[0];
      if (!user) {
        bad(res, 404, 'USER_NOT_FOUND');
        return;
      }
      const check = await verifyPassword(currentPassword, user.password);
      /*
       * 400, а не 401: клиент понимает 401 как «сессия кончилась» и выкидывает на форму входа —
       * за опечатку в старом пароле игрока бы разлогинило.
       */
      if (!check.ok) {
        bad(res, 400, 'CURRENT_PASSWORD_WRONG');
        return;
      }
      const passwordError = validateNewPassword(newPassword, { email: user.email });
      if (passwordError) {
        bad(res, 400, passwordError);
        return;
      }
      if (newPassword === currentPassword) {
        bad(res, 400, 'PASSWORD_UNCHANGED');
        return;
      }
      const stored = await encodePasswordForStorage(newPassword);
      await pool.query('UPDATE users SET password = $1 WHERE id = $2', [stored, req.userId]);
      await pool.query(
        'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
        [req.userId]
      );
      const killed = await pool.query(
        'DELETE FROM sessions WHERE user_id = $1 AND token <> $2',
        [req.userId, req.token]
      );
      console.log(`[auth] пароль #${req.userId} изменён из профиля, других сессий погашено: ${killed.rowCount}`);
      res.json({ ok: true, sessionsRevoked: killed.rowCount });
    } catch (e) {
      fail(res, e);
    }
  });

  // Где я сейчас вошёл. Токены не отдаются — только признак «это устройство».
  app.get('/api/auth/sessions', authMiddleware, async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT id, created_at, last_activity_at, expires_at, user_agent, ip_address, (token = $2) AS current
         FROM sessions WHERE user_id = $1 AND expires_at > NOW()
         ORDER BY (token = $2) DESC, last_activity_at DESC
         LIMIT 50`,
        [req.userId, req.token]
      );
      res.json({ ok: true, sessions: result.rows });
    } catch (e) {
      fail(res, e);
    }
  });

  app.delete('/api/auth/sessions/:id', authMiddleware, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        bad(res, 400, 'INVALID_SESSION_ID');
        return;
      }
      // Свою текущую так не закрыть — для этого есть «Выйти»: иначе клиент остался бы с мёртвым токеном.
      const result = await pool.query(
        'DELETE FROM sessions WHERE id = $1 AND user_id = $2 AND token <> $3',
        [id, req.userId, req.token]
      );
      if (result.rowCount === 0) {
        bad(res, 404, 'SESSION_NOT_FOUND');
        return;
      }
      res.json({ ok: true });
    } catch (e) {
      fail(res, e);
    }
  });

  app.post('/api/auth/logout-others', authMiddleware, async (req, res) => {
    try {
      const result = await pool.query(
        'DELETE FROM sessions WHERE user_id = $1 AND token <> $2',
        [req.userId, req.token]
      );
      res.json({ ok: true, sessionsRevoked: result.rowCount });
    } catch (e) {
      fail(res, e);
    }
  });
}
