/**
 * СОСТОЯНИЕ СЕРВЕРА ДЛЯ АДМИНКИ (bigplan 77): вкладка «Сервер» и блок «Ждёт вас» в «Обзоре».
 *
 * Хозяин игры на сервер по ssh не ходит. О том, что диск почти полон или копии базы неделю не снимаются, он узнавал,
 * когда игра уже лежала (24.12.2026 — именно так). Здесь то, что стоит проверять глазами: место, копия, сборка, сбои.
 *
 * КОПИЮ СНИМАЕТ cron мимо игры и кладёт в папку, куда игре заглядывать незачем. Поэтому не ищем файлы, а читаем отметку:
 * tools/backup-db.sh пишет её в `ops_marks` после того, как копия целиком прочитана. Нет отметки — так и говорим.
 */
import { statfs } from 'node:fs/promises';
import { DAILY_TOKENS } from './contact-character.js';
import { sendServerError } from './http-middleware.js';

const HOUR_MS = 3_600_000;
const RECENT_LIMIT = 20;

/**
 * Сколько ответов «сервер не справился» было за сутки. Живёт в памяти: после перезапуска счёт начинается заново, и экран
 * об этом говорит. Адрес — без параметров запроса: в них бывает личное.
 */
export function createErrorMeter(now = Date.now) {
  let hits = [];
  const note = (method, url) => {
    hits.push({ at: now(), route: `${method} ${String(url).split('?')[0].slice(0, 120)}` });
    // Сбой базы даёт тысячи ошибок в минуту; для ответа «много» хватает и этого.
    if (hits.length > 10_000) hits = hits.slice(-5_000);
  };
  return {
    note,
    read() {
      hits = hits.filter((h) => h.at > now() - 24 * HOUR_MS);
      return { day: hits.length, recent: hits.slice(-RECENT_LIMIT).reverse() };
    },
    /** 503 у /api/health — ответ проверяющему («база не отвечает»), а не сбой у игрока. */
    middleware(req, res, next) {
      const url = req.originalUrl;
      res.on('finish', () => {
        if (res.statusCode >= 500 && !url.startsWith('/api/health')) note(req.method, url);
      });
      next();
    },
  };
}

export async function initServerMarks(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ops_marks (
      key TEXT PRIMARY KEY,
      at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      details JSONB NOT NULL DEFAULT '{}'::jsonb
    );
  `);
}

/** Последняя копия базы; null — скрипт копий ещё ни разу не отметился. */
export async function readBackup(pool) {
  const { rows } = await pool.query(`SELECT at, details FROM ops_marks WHERE key = 'backup'`);
  if (rows.length === 0) return null;
  const { bytes, copies } = rows[0].details ?? {};
  return { at: rows[0].at, bytes: Number(bytes) || null, copies: Number(copies) || null };
}

/** Что ждёт человека: вопросы игроков, запас токенов персонажей, копия базы. */
export async function readAttention(pool) {
  const [{ rows }, backup] = await Promise.all([
    pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM contact_threads t WHERE EXISTS (
           SELECT 1 FROM contact_messages m
            WHERE m.player_id = t.player_id AND m.author = 'player' AND m.id > t.handled_id)) AS questions,
        EXISTS (SELECT 1 FROM ai_connection WHERE api_key IS NOT NULL) AS ai_connected,
        COALESCE((SELECT tokens FROM ai_usage WHERE day = CURRENT_DATE), 0)::float8 AS tokens`),
    readBackup(pool),
  ]);
  const { questions, ai_connected: connected, tokens } = rows[0];
  return { questions, ai: connected ? { tokens, dailyTokens: DAILY_TOKENS.get() } : null, backup };
}

const diskOf = async (dir) => {
  try {
    const s = await statfs(dir);
    return { totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize };
  } catch (e) {
    console.warn('[admin-server] место на диске не прочитано:', e?.message ?? e);
    return null;
  }
};

/** @param {{ pool: import('pg').Pool, authMiddleware: Function, guard: Function, buildInfo: { read: Function }, errors: ReturnType<typeof createErrorMeter>, dir: string }} deps */
export function createServerStatusRoutes(app, { pool, authMiddleware, guard, buildInfo, errors, dir }) {
  app.get('/api/admin/server', authMiddleware, guard('admin'), async (req, res) => {
    try {
      const [size, backup, disk, build] = await Promise.all([
        pool.query('SELECT pg_database_size(current_database())::float8 AS bytes'),
        readBackup(pool),
        diskOf(dir),
        buildInfo.read(),
      ]);
      res.json({
        ok: true,
        startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
        build: { commit: build.commit, builtAt: build.builtAt },
        disk,
        databaseBytes: size.rows[0].bytes,
        backup,
        errors: errors.read(),
      });
    } catch (e) {
      sendServerError(req, res, e);
    }
  });
}
