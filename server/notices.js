/**
 * УВЕДОМЛЕНИЯ ИГРОКУ О ТОМ, ЧТО СЛУЧИЛОСЬ НА СЕРВЕРЕ БЕЗ НЕГО (bigplan 77).
 *
 * Заявку на бирже исполнили, взяли и вернули ваш заём, исключили из гильдии — всё это делает другой игрок и в
 * любое время, а поток событий ничего не хранит: кого не было на связи, тот не узнавал никогда. Здесь уведомление
 * сначала записано, потом отправлено. Клиент кладёт его в «Журнал» и отвечает, что получил; неполученное ждёт входа.
 *
 * ДВА ШАГА, А НЕ ОДИН. Запись идёт той же транзакцией, что и само событие (`saveNotices(client, …)`), а отправка —
 * после COMMIT (`pushNotices`): иначе игрок читал бы о сделке, которую база отменила.
 *
 * Старше месяца убирает market-retention.js.
 *
 * Имена других игроков в тексте — только из `playerNameSql` (player-names.js), почта наружу не уходит.
 */

import { realtimeHub } from './realtime.js';

/** За один вход. Старые сверх этого отмечаются полученными вместе с остальными — журнал всё равно короче. */
const LOAD_LIMIT = 100;
const MAX_TITLE = 120;
const MAX_MESSAGE = 500;
const TONES = new Set(['success', 'info', 'warning']);

export async function initNoticeTables(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS player_notices (
      id BIGSERIAL PRIMARY KEY,
      player_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tone TEXT NOT NULL DEFAULT 'info',
      title TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT '',
      link JSONB,
      received BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_player_notices_waiting ON player_notices (player_id, id) WHERE NOT received');
}

const rowToNotice = (row) => ({
  id: String(row.id),
  tone: row.tone,
  title: row.title,
  message: row.message,
  ...(row.link && { link: row.link }),
  createdAt: new Date(row.created_at).getTime(),
});

/**
 * Записать уведомления. Персонажам станции не пишем: читать их некому.
 *
 * @param db пул или соединение внутри транзакции события
 * @param {{ playerId: number, tone?: 'success'|'info'|'warning', title: string, message?: string, link?: object }[]} notices
 *   `link` — GoalTarget клиента (core/systems/goalLinks.ts): куда ведёт нажатие.
 * @returns записанное — передать в pushNotices после COMMIT
 */
export async function saveNotices(db, notices) {
  const saved = [];
  for (const { playerId, tone = 'info', title, message = '', link = null } of notices) {
    const { rows } = await db.query(
      `INSERT INTO player_notices (player_id, tone, title, message, link)
       SELECT id, $2, $3, $4, $5::jsonb FROM users WHERE id = $1 AND NOT COALESCE(service_account, FALSE)
       RETURNING *`,
      [playerId, TONES.has(tone) ? tone : 'info', String(title).slice(0, MAX_TITLE), String(message).slice(0, MAX_MESSAGE),
        link ? JSON.stringify(link) : null],
    );
    if (rows[0]) saved.push(rows[0]);
  }
  return saved;
}

/** Отправить записанное тем, кто на связи. Кого нет — получит при входе. */
export function pushNotices(saved) {
  for (const row of saved) realtimeHub.sendToUser(row.player_id, 'player.notice', rowToNotice(row));
}

/** Записать и сразу отправить — когда событие уже закоммичено. Сбой уведомления события не отменяет. */
export async function notifyPlayers(pool, notices) {
  try {
    pushNotices(await saveNotices(pool, notices));
  } catch (e) {
    console.warn('[notices] уведомление не записано:', e?.message ?? e);
  }
}

export function createNoticeRoutes(app, pool, authMiddleware) {
  /** Всё, чего игрок ещё не получил, от старых к новым. */
  app.get('/api/notices', authMiddleware, async (req, res) => {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM player_notices WHERE player_id = $1 AND NOT received ORDER BY id DESC LIMIT $2',
        [req.userId, LOAD_LIMIT],
      );
      res.json({ ok: true, notices: rows.reverse().map(rowToNotice) });
    } catch (e) {
      console.error('[notices] GET:', e);
      res.status(500).json({ ok: false, error: 'INTERNAL_ERROR' });
    }
  });

  /** «Получено всё до этого номера»: повтор и вторая вкладка ничего не меняют. */
  app.post('/api/notices/received', authMiddleware, async (req, res) => {
    const upTo = Number(req.body?.upTo);
    if (!Number.isSafeInteger(upTo) || upTo < 1) {
      res.status(400).json({ ok: false, error: 'INVALID_ID' });
      return;
    }
    try {
      await pool.query('UPDATE player_notices SET received = TRUE WHERE player_id = $1 AND id <= $2 AND NOT received', [req.userId, upTo]);
      res.json({ ok: true });
    } catch (e) {
      console.error('[notices] POST received:', e);
      res.status(500).json({ ok: false, error: 'INTERNAL_ERROR' });
    }
  });
}
