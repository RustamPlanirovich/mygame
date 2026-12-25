/**
 * СВЯЗЬ С РАЗРАБОТЧИКОМ (docs/CHARACTERS_PLAN.md, этапы 1 и 2).
 *
 * Чат, биржа и гильдии открываются со второй главы, и новичку, который застрял в первой, было не у
 * кого спросить. Здесь у каждого игрока один личный диалог: он пишет, персонал отвечает прямо в игре.
 *
 * ОТВЕЧЕНО ИЛИ НЕТ — НЕ ФЛАГ, А НОМЕР. `handled_id` — последнее сообщение игрока, которое персонал
 * видел, когда отвечал. Флаг «ждёт ответа» ответ снимал бы и с вопроса, пришедшего секундой раньше
 * него, — и тот терялся бы молча.
 *
 * Первым может отвечать персонаж — contact-character.js. Диалог, который он ведёт, в очередь персонала не
 * попадает, пока он не передаст его сам (`with_staff`) или не выйдет срок `ai_until`.
 */

import { checkRateLimit, normalizeLetter } from './chat.js';
import { playerNameSql } from './player-names.js';
import { realtimeHub } from './realtime.js';

/** Длиннее, чем в чате: рассказ о поломке в 500 символов не помещается. */
export const MAX_CONTACT_LENGTH = 2000;
/** Сообщений от игрока в сутки. Диалог читает человек, а не программа. */
export const DAILY_LIMIT = 50;
const HISTORY_LIMIT = 200;
const THREADS_LIMIT = 200;

export async function initContactTables(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS contact_threads (
      player_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      handled_id BIGINT NOT NULL DEFAULT 0,
      player_read_id BIGINT NOT NULL DEFAULT 0,
      context JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS contact_messages (
      id BIGSERIAL PRIMARY KEY,
      player_id INTEGER NOT NULL REFERENCES contact_threads(player_id) ON DELETE CASCADE,
      author TEXT NOT NULL CHECK (author IN ('player', 'staff')),
      staff_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_contact_messages_player ON contact_messages (player_id, id DESC)');
  await pool.query(`
    ALTER TABLE contact_threads
      ADD COLUMN IF NOT EXISTS with_staff BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS ai_until TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS handoff_reason TEXT,
      ADD COLUMN IF NOT EXISTS handoff_draft TEXT;
  `);
  // Сообщение персонажа: author у него 'staff' — для игрока это тоже ответ.
  await pool.query('ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS character_id TEXT;');
}

/** Где был игрок, когда спросил. Приходит от клиента, поэтому берём только известное и короткое. */
export function readContext(raw) {
  const context = {};
  if (Number.isInteger(raw?.chapter) && raw.chapter >= 1 && raw.chapter <= 99) context.chapter = raw.chapter;
  if (typeof raw?.step === 'string' && /^[a-z0-9_-]{1,60}$/i.test(raw.step)) context.step = raw.step;
  return context;
}

/** Поля сообщения для rowToMessage; таблица в запросе — `m`. */
export const MESSAGE_FIELDS = `m.id, m.author, m.message, m.created_at, m.character_id,
  (SELECT name FROM ai_characters WHERE id = m.character_id) AS character_name`;

export const rowToMessage = (row) => ({
  id: String(row.id),
  author: row.character_id ? 'character' : row.author,
  ...(row.character_id && { name: row.character_name ?? 'Соседняя станция' }),
  message: row.message,
  createdAt: new Date(row.created_at).getTime(),
});

/** Всё, что решает, чья очередь отвечать, — под замком диалога. null — диалога нет. */
export async function withThread(pool, playerId, action) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM contact_threads WHERE player_id = $1 FOR UPDATE', [playerId]);
    const result = rows[0] ? await action(client, rows[0]) : null;
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/** Номер сообщения из запроса; null — мусор. */
function parseMessageId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id >= 0 ? id : null;
}

async function readMessages(pool, playerId) {
  const { rows } = await pool.query(
    `SELECT ${MESSAGE_FIELDS} FROM contact_messages m WHERE player_id = $1 ORDER BY id DESC LIMIT $2`,
    [playerId, HISTORY_LIMIT]
  );
  return rows.reverse().map(rowToMessage);
}

/**
 * Персонал берём из базы, а не из роли при подключении: разжалованный модератор с открытой вкладкой
 * иначе продолжал бы получать чужую личную переписку.
 */
export async function notifyStaff(pool, payload) {
  try {
    const { rows } = await pool.query("SELECT id FROM users WHERE role IN ('moderator', 'admin')");
    for (const { id } of rows) realtimeHub.sendToUser(id, 'contact.staff', payload);
  } catch (e) {
    // Сообщение уже сохранено: сбой рассылки его не отменяет, очередь покажет его при открытии.
    console.warn('[contact] персонал не оповещён:', e?.message ?? e);
  }
}

/**
 * Ждёт ли последний вопрос человека (bigplan 77). Персонаж передал его и замолчал — и под письмом не было ни слова:
 * игрок не знал, прочтут ли его вообще. `thread` — строка contact_threads.
 */
export async function awaitsStaff(db, thread) {
  if (!thread || (thread.ai_until && new Date(thread.ai_until).getTime() > Date.now())) return false;
  const { rows } = await db.query(
    "SELECT EXISTS (SELECT 1 FROM contact_messages WHERE player_id = $1 AND author = 'player' AND id > $2) AS waiting",
    [thread.player_id, thread.handled_id]
  );
  return rows[0].waiting;
}

const refuse = (res, status, error, message, extra = {}) => res.status(status).json({ ok: false, error, message, ...extra });

const handle = (action) => async (req, res) => {
  try {
    await action(req, res);
  } catch (e) {
    console.error(`[contact] ${req.method} ${req.path}:`, e);
    if (!res.headersSent) refuse(res, 500, 'INTERNAL_ERROR', 'Сервер не справился. Попробуйте ещё раз.');
  }
};

/**
 * @param {(role: string) => import('express').RequestHandler} guard проверка роли из admin.js
 * @param {ReturnType<typeof import('./contact-character.js').createContactCharacter>} character кто отвечает первым
 */
export function createContactRoutes(app, pool, authMiddleware, guard, character) {
  const tellStaff = (payload) => notifyStaff(pool, payload);

  app.get('/api/contact', authMiddleware, handle(async (req, res) => {
    const [{ rows: [thread] }, name] = await Promise.all([
      pool.query('SELECT *, ai_until > NOW() AS answering FROM contact_threads WHERE player_id = $1', [req.userId]),
      character.active(),
    ]);
    const [waiting, messages] = thread ? await Promise.all([awaitsStaff(pool, thread), readMessages(pool, req.userId)]) : [false, []];
    res.json({
      ok: true,
      messages,
      readId: String(thread?.player_read_id ?? 0),
      character: name,
      answering: thread?.answering === true,
      waiting,
      // Следующий вопрос тоже возьмёт человек, а не персонаж: вводные слова панели говорят, кто сейчас отвечает.
      withStaff: waiting || (messages.length > 0 && character.isWithStaff(thread, messages.at(-1).createdAt)),
    });
  }));

  app.post('/api/contact', authMiddleware, handle(async (req, res) => {
    const message = normalizeLetter(req.body?.message, MAX_CONTACT_LENGTH);
    if (!message) return void refuse(res, 400, 'INVALID_MESSAGE', 'Сообщение пустое или слишком длинное.');
    const limit = checkRateLimit(req.userId, Date.now());
    if (!limit.ok) {
      const seconds = Math.ceil(limit.retryAfterMs / 1000);
      return void refuse(res, 429, limit.error, `Слишком часто. Следующее можно отправить через ${seconds} с.`, { retryAfterMs: limit.retryAfterMs });
    }
    const today = await pool.query(
      `SELECT COUNT(*)::int AS n FROM contact_messages
        WHERE player_id = $1 AND author = 'player' AND created_at > NOW() - INTERVAL '1 day'`,
      [req.userId]
    );
    if (today.rows[0].n >= DAILY_LIMIT) {
      return void refuse(res, 429, 'DAILY_LIMIT', `Не больше ${DAILY_LIMIT} сообщений в сутки. Ответ придёт сюда.`);
    }

    const name = await character.active();
    await pool.query(
      `INSERT INTO contact_threads (player_id, context) VALUES ($1, $2::jsonb)
       ON CONFLICT (player_id) DO UPDATE SET context = EXCLUDED.context, updated_at = NOW()`,
      [req.userId, JSON.stringify(readContext(req.body?.context))]
    );
    const { saved, playerName, who } = await withThread(pool, req.userId, async (client, thread) => {
      const { rows } = await client.query(
        `INSERT INTO contact_messages AS m (player_id, author, message) VALUES ($1, 'player', $2)
         RETURNING ${MESSAGE_FIELDS}, (SELECT ${playerNameSql('u')} FROM users u WHERE u.id = m.player_id) AS player_name`,
        [req.userId, message]
      );
      return { saved: rowToMessage(rows[0]), playerName: rows[0].player_name, who: await character.claim(client, thread, rows[0].id, name) };
    });
    // Соседние вкладки игрока и весь персонал. Пока отвечает персонаж, персонал не отвлекаем.
    realtimeHub.sendToUser(req.userId, 'contact.message', saved);
    await tellStaff({ playerId: String(req.userId), playerName, message: who === 'staff' ? saved : null });
    res.json({ ok: true, message: saved, answering: who !== 'staff', waiting: who === 'staff' });
    if (who === 'character') void character.answer(req.userId, playerName, name);
  }));

  app.post('/api/contact/read', authMiddleware, handle(async (req, res) => {
    const id = parseMessageId(req.body?.id);
    if (id === null) return void refuse(res, 400, 'INVALID_ID', 'Некорректный номер сообщения.');
    // Не дальше последнего сообщения: номер из будущего навсегда погасил бы значок новых ответов.
    const { rowCount } = await pool.query(
      `UPDATE contact_threads t SET player_read_id = last.id
         FROM (SELECT MAX(id) AS id FROM contact_messages WHERE player_id = $1 AND id <= $2) last
        WHERE t.player_id = $1 AND t.player_read_id < last.id`,
      [req.userId, id]
    );
    // Отвечавший видит, что ответ прочитан.
    if (rowCount > 0) await tellStaff({ playerId: String(req.userId), message: null });
    res.json({ ok: true });
  }));

  // ── Персонал ──────────────────────────────────────────────────────────────

  /** Сначала те, кто ждёт, и среди них — кто ждёт дольше; потом недавние. */
  app.get('/api/admin/contact', authMiddleware, guard('moderator'), handle(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT t.player_id, u.email, ${playerNameSql('u')} AS player_name, t.context, t.player_read_id, t.with_staff, t.handoff_reason, t.handoff_draft,
              w.since, w.n::int AS waiting, l.*
         FROM contact_threads t
         JOIN users u ON u.id = t.player_id
         JOIN LATERAL (SELECT MIN(created_at) AS since, COUNT(*) AS n FROM contact_messages
                        WHERE player_id = t.player_id AND author = 'player' AND id > t.handled_id
                          AND (t.ai_until IS NULL OR t.ai_until < NOW())) w ON TRUE
         -- Ждут ответа — показываем сам вопрос, а не «передаю разработчику» после него.
         JOIN LATERAL (SELECT ${MESSAGE_FIELDS} FROM contact_messages m WHERE player_id = t.player_id
                        ORDER BY (w.n > 0 AND author = 'player') DESC, id DESC LIMIT 1) l ON TRUE
        ORDER BY w.since ASC NULLS LAST, l.id DESC
        LIMIT $1`,
      [THREADS_LIMIT]
    );
    res.json({
      ok: true,
      character: await character.active(),
      threads: rows.map((r) => ({
        playerId: String(r.player_id),
        playerName: r.player_name,
        // Персоналу имени мало: человек мог его сменить, а искать его счёт надо по почте.
        email: r.email,
        online: realtimeHub.hasUser(r.player_id),
        context: r.context,
        waiting: r.waiting,
        waitingSince: r.since ? new Date(r.since).getTime() : null,
        readId: String(r.player_read_id),
        withStaff: r.with_staff,
        handoff: r.handoff_reason && { reason: r.handoff_reason, draft: r.handoff_draft },
        last: rowToMessage(r),
      })),
    });
  }));

  const threadId = (req) => {
    const id = Number(req.params.playerId);
    return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
  };

  app.get('/api/admin/contact/:playerId', authMiddleware, guard('moderator'), handle(async (req, res) => {
    const id = threadId(req);
    // Имя — вместе с перепиской: игрока, который ещё не писал, в очереди нет (bigplan 77).
    const { rows } = await pool.query(`SELECT u.email, ${playerNameSql('u')} AS player_name FROM users u WHERE u.id = $1`, [id]);
    if (rows.length === 0) return void refuse(res, 404, 'PLAYER_NOT_FOUND', 'Такого игрока нет.');
    res.json({ ok: true, player: { playerName: rows[0].player_name, email: rows[0].email }, messages: await readMessages(pool, id) });
  }));

  /**
   * Ответ. `seenId` — последнее сообщение на экране отвечающего: всё, что новее, продолжает ждать.
   * Дальше диалог ведёт человек: ответ персонажа поверх его слов сбил бы игрока с толку.
   */
  app.post('/api/admin/contact/:playerId', authMiddleware, guard('moderator'), handle(async (req, res) => {
    const [id, seenId] = [threadId(req), parseMessageId(req.body?.seenId)];
    const message = normalizeLetter(req.body?.message, MAX_CONTACT_LENGTH);
    if (!message || seenId === null) return void refuse(res, 400, 'INVALID_MESSAGE', 'Сообщение пустое или слишком длинное.');
    // Первым может написать и персонал — из карточки игрока (bigplan 77). Служебному счёту писать некуда.
    await pool.query(
      `INSERT INTO contact_threads (player_id) SELECT id FROM users WHERE id = $1 AND NOT service_account ON CONFLICT (player_id) DO NOTHING`, [id]);
    const { rows } = await pool.query(
      `WITH thread AS (
         UPDATE contact_threads SET handled_id = GREATEST(handled_id, $3), updated_at = NOW(),
                with_staff = TRUE, ai_until = NULL, handoff_reason = NULL, handoff_draft = NULL
          WHERE player_id = $1 RETURNING player_id, handled_id
       )
       INSERT INTO contact_messages AS m (player_id, author, staff_id, message)
       SELECT player_id, 'staff', $4, $2 FROM thread
       RETURNING ${MESSAGE_FIELDS}, m.player_id, (SELECT handled_id FROM thread) AS handled_id`,
      [id, message, seenId, req.userId]
    );
    if (rows.length === 0) return void refuse(res, 404, 'THREAD_NOT_FOUND', 'Диалога больше нет: игрок удалён.');
    const saved = rowToMessage(rows[0]);
    // Пока писали ответ, игрок мог дописать вопрос: он ещё ждёт.
    realtimeHub.sendToUser(id, 'contact.message', { ...saved, waiting: await awaitsStaff(pool, rows[0]) });
    await tellStaff({ playerId: String(id), message: saved });
    res.json({ ok: true, message: saved });
  }));

  /** Убрать из очереди без ответа: «спасибо» ответа не требует. Следующий вопрос снова возьмёт персонаж. */
  app.post('/api/admin/contact/:playerId/handled', authMiddleware, guard('moderator'), handle(async (req, res) => {
    const [id, seenId] = [threadId(req), parseMessageId(req.body?.seenId)];
    if (id === null || seenId === null) return void refuse(res, 400, 'INVALID_ID', 'Некорректный номер.');
    await pool.query(
      `UPDATE contact_threads SET handled_id = GREATEST(handled_id, $2), with_staff = FALSE, handoff_reason = NULL, handoff_draft = NULL
        WHERE player_id = $1`, [id, seenId]);
    await tellStaff({ playerId: String(id), message: null });
    res.json({ ok: true });
  }));
}
