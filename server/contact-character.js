/**
 * ПЕРСОНАЖ В «СВЯЗИ» (docs/CHARACTERS_PLAN.md, этап 2) — отвечает игроку первым, а чего не знает, передаёт
 * разработчику. Что ответить, решает ai-character.js; здесь — чья сейчас очередь, лимиты и запись в базу.
 *
 * ВОПРОС НЕ ТЕРЯЕТСЯ НИ ПРИ КАКОМ СБОЕ. Пока персонаж пишет, у диалога стоит срок `ai_until`, и очередь
 * персонала его не показывает. Ответил — двигается `handled_id`; не смог, кончился лимит, упала сеть или
 * перезапустился сервер — `handled_id` стоит на месте, и вопрос виден персоналу как любой другой.
 *
 * ДИАЛОГ ВЕДЁТ КТО-ТО ОДИН. Всё, что меняет его состояние, идёт под замком строки `contact_threads`
 * (withThread): разработчик, ответивший, пока персонаж думал, важнее — опоздавший ответ выбрасывается.
 */

import { composeReply } from './ai-character.js';
import { loadAiConnection, requestCompletion } from './ai-connection.js';
import { normalizeLetter, normalizeMessage } from './chat.js';
import { MAX_CONTACT_LENGTH, MESSAGE_FIELDS, notifyStaff, readContext, rowToMessage, withThread } from './contact.js';
import { serverNumber } from './game-params.js';
import { playerHasName } from './player-names.js';
import { CHAT_CHAPTER, chatRole } from './characters/chat.js';
import { TRADE_DAILY } from './characters/index.js';
import { realtimeHub } from './realtime.js';
import { ROSTER, SIGNALMAN as ID } from './characters/roster.js';

export const PLAYER_DAILY = serverNumber('character.player_daily', { default: 20, min: 0, max: 50 });
export const DAILY_TOKENS = serverNumber('character.daily_tokens', { default: 900_000, min: 0, max: 100_000_000 });
export const STAFF_HOURS = serverNumber('character.staff_hours', { default: 24, min: 0, max: 720 });

/** Дольше самого медленного ответа: три запроса по 30 с. Нужен, только если процесс умер посреди ответа. */
const LEASE = "INTERVAL '180 seconds'";
/** Диалог сразу помечается ожидающим разработчика, а игрок видит, что его услышали. */
export const HANDOFF_TEXT = 'Передаю ваше сообщение разработчику. Ответ придёт сюда.';
/** «Думающие» модели тратят токены до первого слова ответа. */
const MAX_TOKENS = 1500;

export async function initCharacterTables(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_characters (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT FALSE
    );
  `);
  await pool.query(`
    ALTER TABLE ai_characters
      ADD COLUMN IF NOT EXISTS player_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS state JSONB,
      ADD COLUMN IF NOT EXISTS removed BOOLEAN NOT NULL DEFAULT FALSE;
  `);
  // Выключены: включает администратор. Удалённый остаётся строкой с пометкой — иначе вернулся бы при старте.
  for (const [id, { name }] of Object.entries(ROSTER)) {
    await pool.query('INSERT INTO ai_characters (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [id, name]);
  }
  // Какое сообщение чата кто взял и чем кончилось (characters/chat.js). Ссылки на чат нет: его чистят.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_chat_replies (
      message_id INTEGER PRIMARY KEY,
      player_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL,
      reply_id INTEGER,
      outcome TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  // Номера сообщений в общем чате и в чате гильдии свои, поэтому ключ — канал и номер, а не один номер.
  await pool.query("ALTER TABLE ai_chat_replies ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'global'");
  if (!(await pool.query("SELECT to_regclass('uq_ai_chat_replies_message') AS idx")).rows[0].idx) {
    await pool.query('CREATE UNIQUE INDEX uq_ai_chat_replies_message ON ai_chat_replies (channel, message_id)');
    await pool.query('ALTER TABLE ai_chat_replies DROP CONSTRAINT IF EXISTS ai_chat_replies_pkey');
  }
  await pool.query('CREATE INDEX IF NOT EXISTS idx_ai_chat_replies_player ON ai_chat_replies (player_id, created_at)');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_ai_chat_replies_reply ON ai_chat_replies (reply_id)');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_usage (
      day DATE PRIMARY KEY DEFAULT CURRENT_DATE,
      requests INTEGER NOT NULL DEFAULT 0,
      tokens BIGINT NOT NULL DEFAULT 0,
      answers INTEGER NOT NULL DEFAULT 0,
      handoffs INTEGER NOT NULL DEFAULT 0
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_answers (
      id SERIAL PRIMARY KEY,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      chapter INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  // Прошлый процесс не дописал ответ — отвечать разработчику.
  await pool.query(
    `UPDATE contact_threads SET ai_until = NULL, with_staff = TRUE, handoff_reason = 'Сервер перезапустился, не дав ответить'
      WHERE ai_until IS NOT NULL`
  );
}

const useDay = (pool, field, tokens = 0) => pool.query(
  `INSERT INTO ai_usage (day, ${field}, tokens) VALUES (CURRENT_DATE, 1, $1)
   ON CONFLICT (day) DO UPDATE SET ${field} = ai_usage.${field} + 1, tokens = ai_usage.tokens + EXCLUDED.tokens`,
  [tokens]
);

/** Кому отвечать на новое сообщение. `lastAt` — когда в диалоге писали до него, мс. */
export function whoAnswers({ enabled, writing, waitingBefore, withStaff, lastAt, now, staffHours }) {
  if (writing) return 'writing';
  // Прошлый вопрос ещё ждёт человека — и новый ему же: ответ персонажа закрыл бы оба.
  if (!enabled || waitingBefore) return 'staff';
  if (withStaff && now - lastAt < staffHours * 3_600_000) return 'staff';
  return 'character';
}

/** @param {{ fetchImpl?: typeof fetch, retryMs?: number }} options */
export function createContactCharacter(pool, { fetchImpl, retryMs = 2_000 } = {}) {
  /** Имя включённого персонажа, у которого есть чем думать; null — отвечает только разработчик. */
  async function active(db = pool) {
    const { rows } = await db.query(
      `SELECT name FROM ai_characters WHERE id = $1 AND enabled AND NOT removed
          AND EXISTS (SELECT 1 FROM ai_connection WHERE api_key IS NOT NULL)`,
      [ID]
    );
    return rows[0]?.name ?? null;
  }

  /** Запрос к модели с одной повторной попыткой; расход пишется, даже если ответ потом не пригодится. */
  async function createAsk(spent = { tokens: 0 }) {
    const connection = await loadAiConnection(pool);
    if (!connection) throw new Error('Подключение к нейросети не настроено.');
    const request = (messages) => requestCompletion(connection, { messages, maxTokens: MAX_TOKENS }, fetchImpl);
    return async (messages) => {
      const reply = await request(messages).catch(async () => {
        await new Promise((resolve) => setTimeout(resolve, retryMs));
        return request(messages);
      });
      spent.tokens += reply.tokens;
      await useDay(pool, 'requests', reply.tokens);
      return reply.content;
    };
  }

  const remembered = async (chapter) => (await pool.query(
    'SELECT question AS title, answer AS text FROM ai_answers WHERE chapter <= $1', [chapter])).rows;

  async function limitReached(playerId) {
    const { rows } = await pool.query(
      `SELECT COALESCE((SELECT tokens FROM ai_usage WHERE day = CURRENT_DATE), 0)::float8 AS tokens,
              (SELECT COUNT(*)::int FROM contact_messages WHERE player_id = $1 AND character_id IS NOT NULL
                  AND created_at > NOW() - INTERVAL '1 day')
              + (SELECT COUNT(DISTINCT (channel, reply_id))::int FROM ai_chat_replies WHERE player_id = $1 AND outcome IN ('answer', 'handoff')
                  AND created_at > NOW() - INTERVAL '1 day') AS answers`,
      [playerId]
    );
    if (rows[0].tokens >= DAILY_TOKENS.get()) return 'Кончился суточный запас токенов';
    if (rows[0].answers >= PLAYER_DAILY.get()) return 'Игрок исчерпал ответы персонажа на сегодня';
    return null;
  }

  async function compose(playerId, name) {
    const { rows: [thread] } = await pool.query('SELECT handled_id, context FROM contact_threads WHERE player_id = $1', [playerId]);
    if (!thread) return null;
    const { rows } = await pool.query(
      `SELECT ${MESSAGE_FIELDS} FROM contact_messages m WHERE player_id = $1 ORDER BY id DESC LIMIT 30`, [playerId]);
    const messages = rows.reverse().map(rowToMessage);
    const pending = messages.filter((m) => m.author === 'player' && Number(m.id) > Number(thread.handled_id));
    if (pending.length === 0) return null;
    const lastId = Number(pending.at(-1).id);

    const limit = await limitReached(playerId);
    if (limit) return { lastId, reply: { action: 'handoff', reason: limit, draft: '' } };
    try {
      const reply = await composeReply({
        ask: await createAsk(),
        name,
        question: pending.map((m) => m.message).join('\n').slice(-4000),
        history: messages.filter((m) => !pending.includes(m)),
        context: thread.context,
        remembered: await remembered(thread.context.chapter ?? 1),
      });
      return { lastId, reply };
    } catch (e) {
      return { lastId, reply: { action: 'handoff', reason: `Нейросеть не ответила: ${e?.message ?? e}`.slice(0, 200), draft: '' } };
    }
  }

  /** Записать ответ или передачу. true — пока отвечал, игрок дописал ещё. */
  async function publish(playerId, playerName, { lastId, reply }) {
    const done = await withThread(pool, playerId, async (client, thread) => {
      if (thread.with_staff || !thread.ai_until) return null; // Ответил разработчик.
      const answered = reply.action === 'answer';
      // Выключили, пока он думал: молча отдаём диалог разработчику.
      const silent = !(await active(client));
      const { rows: [{ more }] } = await client.query(
        "SELECT EXISTS (SELECT 1 FROM contact_messages WHERE player_id = $1 AND author = 'player' AND id > $2) AS more", [playerId, lastId]);
      const saved = silent ? null : rowToMessage((await client.query(
        `INSERT INTO contact_messages AS m (player_id, author, character_id, message) VALUES ($1, 'staff', $2, $3) RETURNING ${MESSAGE_FIELDS}`,
        [playerId, ID, answered ? reply.text : HANDOFF_TEXT]
      )).rows[0]);
      if (answered && !silent) {
        await client.query(
          `UPDATE contact_threads SET handled_id = GREATEST(handled_id, $2), updated_at = NOW(),
                  ai_until = CASE WHEN $3 THEN NOW() + ${LEASE} END WHERE player_id = $1`, [playerId, lastId, more]);
        return { saved, more, answered };
      }
      await client.query(
        `UPDATE contact_threads SET ai_until = NULL, with_staff = TRUE, handoff_reason = $2, handoff_draft = $3, updated_at = NOW()
          WHERE player_id = $1`,
        [playerId, silent ? 'Персонажа выключили' : reply.reason, (answered ? reply.text : reply.draft) || null]
      );
      const { rows: [last] } = await client.query(
        `SELECT ${MESSAGE_FIELDS} FROM contact_messages m WHERE player_id = $1 AND author = 'player' ORDER BY id DESC LIMIT 1`, [playerId]);
      return { saved, more: false, answered: false, question: rowToMessage(last) };
    });
    if (!done) return false;
    await useDay(pool, done.answered ? 'answers' : 'handoffs');
    if (done.saved) realtimeHub.sendToUser(playerId, 'contact.message', { ...done.saved, answering: done.more, waiting: !done.answered });
    await notifyStaff(pool, { playerId: String(playerId), playerName, message: done.question ?? null });
    return done.more;
  }

  return {
    active,
    createAsk,

    /** Следующий вопрос возьмёт человек: диалог у него, и срок с последнего сообщения не вышел (`whoAnswers`). */
    isWithStaff: (thread, lastAt) => thread.with_staff && Date.now() - lastAt < STAFF_HOURS.get() * 3_600_000,

    remembered,
    limitReached,
    count: (field) => useDay(pool, field),

    /**
     * Вопрос из чата, на который персонаж не ответил, — разработчику, в диалог этого игрока. Ответ придёт туда же: в
     * чате его через час уже не найти. Из какого чата вопрос, сказано в начале `text`.
     */
    async takeFromChat(playerId, playerName, text, { reason, draft }) {
      await pool.query('INSERT INTO contact_threads (player_id) VALUES ($1) ON CONFLICT DO NOTHING', [playerId]);
      const saved = await withThread(pool, playerId, async (client) => {
        const { rows } = await client.query(
          `INSERT INTO contact_messages AS m (player_id, author, message) VALUES ($1, 'player', $2) RETURNING ${MESSAGE_FIELDS}`,
          [playerId, text.slice(0, MAX_CONTACT_LENGTH)]);
        await client.query(
          `UPDATE contact_threads SET with_staff = TRUE, ai_until = NULL, handoff_reason = $2, handoff_draft = $3, updated_at = NOW()
            WHERE player_id = $1`, [playerId, reason, draft || null]);
        return rowToMessage(rows[0]);
      });
      realtimeHub.sendToUser(playerId, 'contact.message', { ...saved, waiting: true });
      await notifyStaff(pool, { playerId: String(playerId), playerName, message: saved });
    },

    /** Решить под замком диалога, кто отвечает, и занять его. Вызывается сразу после записи вопроса. */
    async claim(client, thread, messageId, name) {
      const { rows: [before] } = await client.query(
        `SELECT MAX(created_at) AS last_at, COALESCE(BOOL_OR(author = 'player' AND id > $3), FALSE) AS waiting
           FROM contact_messages WHERE player_id = $1 AND id < $2`,
        [thread.player_id, messageId, thread.handled_id]
      );
      const who = whoAnswers({
        enabled: name !== null,
        writing: thread.ai_until !== null && new Date(thread.ai_until).getTime() > Date.now(),
        waitingBefore: before.waiting,
        withStaff: thread.with_staff,
        lastAt: before.last_at ? new Date(before.last_at).getTime() : 0,
        now: Date.now(),
        staffHours: STAFF_HOURS.get(),
      });
      if (who === 'character') {
        await client.query(
          `UPDATE contact_threads SET ai_until = NOW() + ${LEASE}, with_staff = FALSE, handoff_reason = NULL, handoff_draft = NULL
            WHERE player_id = $1`, [thread.player_id]);
      }
      return who;
    },

    /** Ответить на всё, что ждёт. Идёт в фоне: игрок свой вопрос уже видит отправленным. */
    async answer(playerId, playerName, name) {
      try {
        for (;;) {
          const ready = await compose(playerId, name);
          if (!ready || !(await publish(playerId, playerName, ready))) return;
        }
      } catch (e) {
        console.error('[character] ответ не записан:', e);
        // База моргнула: вернём вопрос в очередь сразу, а не через три минуты, когда выйдет срок.
        await pool.query(
          `UPDATE contact_threads SET ai_until = NULL, with_staff = TRUE, handoff_reason = 'Ответ не записался'
            WHERE player_id = $1 AND ai_until IS NOT NULL`, [playerId]).catch(() => undefined);
        await notifyStaff(pool, { playerId: String(playerId), message: null });
      }
    },

    /** Вопрос администратора для пробы: ничего не пишет, кроме расхода. `chat` — как если бы спросили в чате (chatRole). */
    async tryOut(name, question, context, chat = null) {
      const spent = { tokens: 0 };
      const startedAt = Date.now();
      const reply = await composeReply({
        ask: await createAsk(spent), name, question, history: [], context, remembered: await remembered(context.chapter ?? 1), chat,
      });
      return { ...reply, tokens: spent.tokens, ms: Date.now() - startedAt };
    },
  };
}

/** Чужая должность в подписи — обман игрока, каким бы удобным имя ни казалось. */
export function normalizeName(raw) {
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!/^[\p{L}\d][\p{L}\d .-]{1,23}$/u.test(name) || /разраб|админ|модер|поддержк|developer|admin|support/i.test(name)) return null;
  return name;
}

/**
 * @param {{ guard: Function, audit: Function, character: ReturnType<typeof createContactCharacter>,
 *   stations: ReturnType<typeof import('./characters/index.js').createStations> }} deps
 */
export function createCharacterRoutes(app, pool, authMiddleware, { guard, audit, character, stations }) {
  const refuse = (res, status, error, message) => res.status(status).json({ ok: false, error, message });
  const handle = (action) => async (req, res) => {
    try {
      await action(req, res);
    } catch (e) {
      console.error(`[character] ${req.method} ${req.path}:`, e);
      if (!res.headersSent) refuse(res, 500, 'INTERNAL_ERROR', 'Сервер не справился. Попробуйте ещё раз.');
    }
  };

  async function overview() {
    const [characters, usage, answers] = await Promise.all([
      pool.query('SELECT id, name, enabled, removed FROM ai_characters'),
      pool.query(
        `SELECT day = CURRENT_DATE AS today, requests, tokens::float8 AS tokens, answers, handoffs FROM ai_usage
          WHERE day > CURRENT_DATE - 30`),
      pool.query('SELECT id, question, answer, chapter, created_at FROM ai_answers ORDER BY id DESC LIMIT 200'),
    ]);
    const sum = (rows) => rows.reduce(
      (all, r) => ({ requests: all.requests + r.requests, tokens: all.tokens + r.tokens, answers: all.answers + r.answers, handoffs: all.handoffs + r.handoffs }),
      { requests: 0, tokens: 0, answers: 0, handoffs: 0 }
    );
    const order = Object.keys(ROSTER);
    const present = characters.rows.filter((c) => !c.removed && ROSTER[c.id]).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    return {
      ok: true,
      characters: await Promise.all(present.map(async ({ id, name, enabled }) => ({
        id, name, enabled, about: ROSTER[id].about, trades: Boolean(ROSTER[id].trade), leads: Boolean(ROSTER[id].guild), station: await stations.overview(id),
      }))),
      removed: characters.rows.filter((c) => c.removed && ROSTER[c.id]).map(({ id, name }) => ({ id, name })),
      tradeDaily: TRADE_DAILY.get(),
      usage: { today: sum(usage.rows.filter((r) => r.today)), month: sum(usage.rows), dailyTokens: DAILY_TOKENS.get() },
      answers: answers.rows.map((r) => ({
        id: r.id, question: r.question, answer: r.answer, chapter: r.chapter, createdAt: new Date(r.created_at).getTime(),
      })),
    };
  }

  /** Сравниваем здесь, а не в базе: LOWER() с локалью C не понижает кириллицу. */
  const nameTaken = async (id, name) => {
    const { rows } = await pool.query('SELECT name FROM ai_characters WHERE id <> $1 AND NOT removed', [id]);
    if (rows.some((r) => r.name.toLowerCase() === name.toLowerCase())) return 'Так уже зовут другого персонажа.';
    // Двух собеседников с одним именем в чате не различить.
    return (await playerHasName(pool, name)) ? 'Так уже зовут одного из игроков.' : null;
  };

  app.get('/api/admin/characters', authMiddleware, guard('admin'), handle(async (_req, res) => {
    res.json(await overview());
  }));

  app.put('/api/admin/characters/:id', authMiddleware, guard('admin'), handle(async (req, res) => {
    const name = normalizeName(req.body?.name);
    const enabled = req.body?.enabled;
    if (!name) return void refuse(res, 400, 'INVALID_NAME', 'Имя: от 2 до 24 букв и цифр, без должностей вроде «Разработчик».');
    if (typeof enabled !== 'boolean') return void refuse(res, 400, 'INVALID_ENABLED', 'Не указано, включён ли персонаж.');
    const { id } = req.params;
    // Торговать и говорить о своих заявках можно и без нейросети, а отвечать в «Связи» — нет.
    if (enabled && id === ID && !(await loadAiConnection(pool))) {
      return void refuse(res, 400, 'NOT_CONFIGURED', 'Сначала сохраните адрес, модель и ключ провайдера.');
    }
    const taken = await nameTaken(id, name);
    if (taken) return void refuse(res, 400, 'NAME_TAKEN', taken);
    const { rowCount } = await pool.query('UPDATE ai_characters SET name = $2, enabled = $3 WHERE id = $1 AND NOT removed', [id, name, enabled]);
    if (rowCount === 0) return void refuse(res, 404, 'NOT_FOUND', 'Такого персонажа нет.');
    await stations.rename(pool, id, name);
    // Первый шаг сразу: администратор видит запас и заявки, а не пустую строку на пять минут.
    if (enabled) await stations.step(id);
    else await stations.pause(id);
    await audit(req, 'ai.character', null, { name, enabled });
    res.json(await overview());
  }));

  app.delete('/api/admin/characters/:id', authMiddleware, guard('admin'), handle(async (req, res) => {
    const removed = await stations.remove(req.params.id);
    if (!removed) return void refuse(res, 404, 'NOT_FOUND', 'Такого персонажа нет.');
    await audit(req, 'ai.character_removed', null, removed);
    res.json(await overview());
  }));

  /** Вернуть удалённого: выключенным и с новым счётом. */
  app.post('/api/admin/characters/:id/restore', authMiddleware, guard('admin'), handle(async (req, res) => {
    const { id } = req.params;
    const { rows } = await pool.query('SELECT name FROM ai_characters WHERE id = $1 AND removed', [id]);
    if (!rows[0]) return void refuse(res, 404, 'NOT_FOUND', 'Среди удалённых такого нет.');
    if (await nameTaken(id, rows[0].name)) return void refuse(res, 400, 'NAME_TAKEN', `Имя «${rows[0].name}» занял другой персонаж. Сначала переименуйте его.`);
    await pool.query('UPDATE ai_characters SET removed = FALSE WHERE id = $1', [id]);
    await audit(req, 'ai.character_restored', null, { name: rows[0].name });
    res.json(await overview());
  }));

  app.post('/api/admin/characters/:id/try', authMiddleware, guard('admin'), handle(async (req, res) => {
    const question = normalizeLetter(req.body?.question, MAX_CONTACT_LENGTH);
    if (!question) return void refuse(res, 400, 'INVALID_MESSAGE', 'Вопрос пустой или слишком длинный.');
    const { id } = req.params;
    const { rows } = await pool.query('SELECT name FROM ai_characters WHERE id = $1 AND NOT removed', [id]);
    if (rows.length === 0 || !ROSTER[id]) return void refuse(res, 404, 'NOT_FOUND', 'Такого персонажа нет.');
    // Торговца спрашивают в общем чате, Старшую — в чате её гильдии, Связиста — в «Связи».
    const chat = id === ID ? null : chatRole(id, await stations.overview(id), { direct: true, guild: Boolean(ROSTER[id].guild) });
    const context = readContext(req.body?.context);
    if (chat) context.chapter = Math.max(CHAT_CHAPTER, context.chapter ?? 0);
    try {
      res.json({ ok: true, ...(await character.tryOut(rows[0].name, question, context, chat)) });
    } catch (e) {
      refuse(res, 502, 'PROVIDER_ERROR', e.message);
    }
  }));

  /** Ответ, который персонаж будет знать. Запоминает и модератор: он же и отвечает игрокам. */
  app.post('/api/admin/character-answers', authMiddleware, guard('moderator'), handle(async (req, res) => {
    const [question, answer] = [normalizeMessage(req.body?.question, 500), normalizeLetter(req.body?.answer, MAX_CONTACT_LENGTH)];
    if (!question || !answer) return void refuse(res, 400, 'INVALID_MESSAGE', 'Нужны вопрос (до 500 знаков) и ответ.');
    const chapter = readContext(req.body).chapter ?? 1;
    await pool.query('INSERT INTO ai_answers (question, answer, chapter) VALUES ($1, $2, $3)', [question, answer, chapter]);
    await audit(req, 'ai.answer_saved', null, { question });
    res.json({ ok: true });
  }));

  app.delete('/api/admin/character-answers/:id', authMiddleware, guard('admin'), handle(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1 || id > 2147483647) return void refuse(res, 400, 'INVALID_ID', 'Некорректный номер.');
    const { rows } = await pool.query('DELETE FROM ai_answers WHERE id = $1 RETURNING question', [id]);
    if (rows[0]) await audit(req, 'ai.answer_deleted', null, { question: rows[0].question });
    res.json(await overview());
  }));
}
