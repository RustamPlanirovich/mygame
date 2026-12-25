/**
 * ИМЯ В ИГРЕ (bigplan 73) — единственное место, где решается, как игрока видят другие.
 *
 * ПОЧЕМУ ОТДЕЛЬНЫЙ МОДУЛЬ. Именем было начало почты: `split_part(email, '@', 1)` стоял в дюжине запросов —
 * чат, биржа, гильдии, займы, «Карта дня». Кто завёл почту «имя.фамилия@…», показывал имя и фамилию всем, нигде об этом не
 * читал и поменять не мог. Теперь другим игрокам уходит только `playerNameSql`, а почту видят сам игрок и персонал.
 * Новый запрос, который подставит почту мимо этого файла, поймает player-names-integration.test.js.
 *
 * ИМЯ ЕСТЬ У КАЖДОГО. Пока человек не выбрал своё, он «Игрок-4821». Число случайное и хранится в базе: по порядковому
 * номеру было бы видно, сколько всего игроков и кто пришёл раньше.
 *
 * СЛУЖЕБНЫЕ СЧЕТА (персонажи станции и «Гильдия вольных торговцев») колонкой не пользуются: их имя — часть
 * выдуманного адреса, и переименовывает их админка (characters/index.js).
 */

import crypto from 'node:crypto';
import { ROSTER } from './characters/roster.js';
import { serverNumber } from './game-params.js';

export const NAME_MIN_LENGTH = 3;
export const NAME_MAX_LENGTH = 20;
/** Первый выбор — в любой момент: пауза нужна против того, кто меняет имена, чтобы его не узнавали. */
export const RENAME_DAYS = serverNumber('player.rename_days', { default: 7, min: 0, max: 365 });

const DEFAULT_PREFIX = 'Игрок';
const NAME_INDEX = 'idx_users_game_name_key';
const DAY_MS = 24 * 3_600_000;

/**
 * Имя игрока внутри запроса, который видят другие. Почту в такие запросы не подставлять.
 * @param {string} users псевдоним таблицы users в запросе
 */
export const playerNameSql = (users) =>
  `CASE WHEN ${users}.service_account THEN split_part(${users}.email, '@', 1) ELSE COALESCE(${users}.game_name, '${DEFAULT_PREFIX}') END`;

/**
 * Колонки имени. Зовут и initDb, и initMarketTables: биржа и гильдии читают имя сразу, а часть тестов поднимает их без initDb.
 * `game_name_key` — то же имя без различий, которых не видно глазом (nameKey); по нему и держится уникальность.
 * `game_name_refused` — ключ имени, которое убрал модератор: его больше не возьмёт никто, в том числе прежний владелец.
 */
export async function addPlayerNameColumns(pool) {
  await pool.query(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS game_name TEXT,
      ADD COLUMN IF NOT EXISTS game_name_key TEXT,
      ADD COLUMN IF NOT EXISTS game_name_set_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS game_name_offer BOOLEAN NOT NULL DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS game_name_refused TEXT;
  `);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS ${NAME_INDEX} ON users (game_name_key)`);
}

// ── Каким имя может быть ────────────────────────────────────────────────────

/** Пробелы по краям и двойные — случайность, а полуширинные и сдвоенные знаки Unicode сводим к обычным. */
export const normalizeGameName = (raw) =>
  (typeof raw === 'string' ? raw.normalize('NFKC').trim().replace(/\s+/g, ' ') : '');

/*
 * Буквы — русские, латинские, украинские, белорусские и казахские. Не \p{L}: в нём есть и невидимые, и такие, что отличить
 * их от обычных нельзя.
 */
const ALLOWED = /^[a-zа-яёіїєґўәғқңөұүһ\d -]+$/i;
const LETTER = /[a-zа-яёіїєґўәғқңөұүһ]/gi;

/** Знаки, которые читаются одинаково: «Литeйщик» с латинской «e» — для глаза тот же Литейщик. */
const LOOKALIKES = Object.fromEntries(Object.entries({
  а: 'a', в: 'b', с: 'c', е: 'eёє', н: 'h', і: 'iїl1', к: 'kқ', м: 'm', п: 'n', о: 'oө0', р: 'p', г: 'rғ', т: 't',
  и: 'u', х: 'x', у: 'yўұү', ш: 'w', з: '3', ч: '4', б: '6',
}).flatMap(([plain, twins]) => [...twins].map((twin) => [twin, plain])));

/** Имя без того, чего не видно: регистра, пробелов, дефисов и похожих букв. Одинаковые ключи — одно имя. */
export const nameKey = (name) =>
  [...name.toLowerCase().replace(/[\s-]/g, '')].map((sign) => LOOKALIKES[sign] ?? sign).join('');

/** За этими словами игрок ждёт персонал: ищем их где угодно в имени. */
const STAFF = ['админ', 'разраб', 'модератор', 'поддержк', 'официальн', 'admin', 'moderator', 'developer', 'support', 'official'].map(nameKey);
/** А эти под запретом только целиком: «Системник» или «Модерн» — обычные имена. */
const WHOLE = ['система', 'сервер', 'модер', 'игра', 'икар', 'протокол', 'игрок', 'гильдия', 'system', 'server', 'moder', 'icarus', 'player'].map(nameKey);
/** Единственное обычное слово, внутри которого стоит «админ». */
const BADMINTON = new RegExp(['бадминтон', 'badminton'].map(nameKey).join('|'), 'g');
/** «Игрок-4821» в виде ключа: цифры в нём уже сведены к похожим буквам, поэтому латинская «p» в «Игрок» не поможет. */
const DEFAULT_KEY = new RegExp(`^${nameKey(DEFAULT_PREFIX)}[${nameKey('0123456789')}]+$`);

/**
 * Годится ли имя само по себе, без базы. null — да, иначе код отказа: тексты — в src/core/auth/authErrors.ts.
 * @param {string} name уже после normalizeGameName
 */
export function nameProblem(name) {
  if (name === '') return 'NAME_REQUIRED';
  // Отдельно от прочих знаков: сюда по привычке впишут почту, ради которой всё и затевалось.
  if (name.includes('@')) return 'NAME_IS_EMAIL';
  if (!ALLOWED.test(name)) return 'NAME_BAD_CHARS';
  if (name.length < NAME_MIN_LENGTH) return 'NAME_TOO_SHORT';
  if (name.length > NAME_MAX_LENGTH) return 'NAME_TOO_LONG';
  if ((name.match(LETTER) ?? []).length < 2) return 'NAME_NO_LETTERS';
  const key = nameKey(name).replace(BADMINTON, '');
  // «Игрок-…» раздаёт сервер: по такому имени видно, что человек его ещё не выбрал.
  if (DEFAULT_KEY.test(key) || WHOLE.includes(key) || STAFF.some((word) => key.includes(word))) return 'NAME_RESERVED';
  return null;
}

/** Похоже ли имя на одно из имён станции: «Литейщик-2», «Старшая» вместо «Старшая смены». */
export function resemblesStation(name, stations) {
  const key = nameKey(name);
  return stations.some((station) => {
    const own = nameKey(station);
    // Короткое имя персонажа нашлось бы внутри половины обычных: его сравниваем целиком.
    return key === own || key === nameKey(station.split(' ')[0]) || (own.length >= 5 && key.includes(own));
  });
}

/** Как зовут станции сейчас. Имена по умолчанию — тоже: удалённого персонажа могут вернуть. */
async function stationNames(db) {
  const { rows } = await db.query(
    `SELECT name FROM ai_characters UNION SELECT ${playerNameSql('u')} FROM users u WHERE u.service_account`);
  return [...Object.values(ROSTER).map((c) => c.name), ...rows.map((r) => r.name)];
}

/** Занято ли имя игроком. Админка спрашивает о том же, когда переименовывает персонажа. */
export async function playerHasName(db, name, exceptId = null) {
  const { rowCount } = await db.query(
    'SELECT 1 FROM users WHERE game_name_key = $1 AND ($2::int IS NULL OR id <> $2)', [nameKey(name), exceptId]);
  return rowCount > 0;
}

/** Можно ли взять имя: null или код отказа. Последнее слово всё равно за уникальным индексом. */
export async function checkGameName(db, name, exceptId = null) {
  const problem = nameProblem(name);
  if (problem) return problem;
  if (resemblesStation(name, await stationNames(db))) return 'NAME_RESERVED';
  if ((await db.query('SELECT 1 FROM users WHERE game_name_refused = $1 LIMIT 1', [nameKey(name)])).rowCount > 0) return 'NAME_REFUSED';
  return (await playerHasName(db, name, exceptId)) ? 'NAME_TAKEN' : null;
}

const isNameTaken = (e) => e?.code === '23505' && e.constraint === NAME_INDEX;

/** HTTP-код отказа по имени. */
export const nameStatus = (code) => ({ NAME_TAKEN: 409, NAME_TOO_SOON: 429 })[code] ?? 400;

// ── Имя, пока человек не выбрал своё ────────────────────────────────────────

/** Числа удлиняются, только когда короткие кончаются: их девять тысяч. */
export function defaultName(attempt = 0) {
  const digits = Math.min(9, 4 + Math.floor(attempt / 8));
  return `${DEFAULT_PREFIX}-${crypto.randomInt(10 ** (digits - 1), 10 ** digits)}`;
}

/**
 * Записать игрока со свободным именем. `write` — запрос, который кладёт имя и ключ; занятое число он встретит отказом
 * индекса, и тогда пробуем следующее. Своё имя, занятое секундой раньше, — отказ NAME_TAKEN.
 * @template T
 * @param {string | null} wanted выбранное имя; null — дать «Игрок-…»
 * @param {(name: string, key: string) => Promise<T>} write
 * @returns {Promise<T | null>} null — выбранное имя занято
 */
export async function withFreeName(wanted, write) {
  for (let attempt = 0; ; attempt += 1) {
    const name = wanted ?? defaultName(attempt);
    try {
      return await write(name, nameKey(name));
    } catch (e) {
      if (!isNameTaken(e) || attempt > 60) throw e;
      if (wanted !== null) return null;
    }
  }
}

/** Дать имя тому, у кого его нет: строку завели мимо регистрации или прежней сборкой во время выкатки. */
export const giveDefaultName = (pool, userId) =>
  withFreeName(null, (name, key) =>
    pool.query('UPDATE users SET game_name = $2, game_name_key = $3 WHERE id = $1 AND game_name IS NULL', [userId, name, key]));

/** Таблицы, где имя лежит копией рядом с номером игрока. Читают их через playerNameSql, но и в самих строках почте не место. */
const COPIES = [
  ['global_chat', 'player_id', 'player_name'],
  ['guild_chat', 'player_id', 'player_name'],
  ['traders', 'player_id', 'player_name'],
  ['guild_boosts', 'bought_by', 'buyer_name'],
];

/**
 * Персонажи обращались к игроку по имени, то есть по началу почты: «ivan.petrov, беру сталь», «Приняла в смену: a, b и c».
 * Ищем имя только на таких местах: почта из одних цифр иначе испортила бы числа в репликах о заявках.
 */
export function renameInReply(text, before, after) {
  const escaped = before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(^|: |, | и )${escaped}(?=, | и |\\. |$)`, 'g'), (_all, lead) => `${lead}${after}`);
}

/**
 * Переписать имя там, где оно записано копией: в чатах, у торговцев, в журнале казны и в репликах персонажей.
 * @param {{ id: number, name: string, before: string }[]} named имя в users к этому времени уже новое
 */
async function rewriteCopies(client, named) {
  const ids = named.map((n) => n.id);
  for (const [table, owner, column] of COPIES) {
    await client.query(
      `UPDATE ${table} t SET ${column} = u.game_name FROM users u WHERE u.id = t.${owner} AND u.id = ANY($1::int[])`, [ids]);
  }
  for (const table of ['global_chat', 'guild_chat']) {
    const { rows } = await client.query(`SELECT c.id, c.message FROM ${table} c JOIN users u ON u.id = c.player_id WHERE u.service_account`);
    for (const { id, message } of rows) {
      const text = named.reduce((said, n) => (n.before ? renameInReply(said, n.before, n.name) : said), message);
      if (text !== message) await client.query(`UPDATE ${table} SET message = $2 WHERE id = $1`, [id, text]);
    }
  }
}

/** Всё или ничего: `work` получает соединение с открытой транзакцией. */
async function inTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Модератор убирает имя: игрок снова «Игрок-…», а прежнего нет нигде, где его видят другие.
 *
 * Недельной паузы нет намеренно: полоса «выберите имя» появляется сразу, и человек, чьё имя убрали по ошибке, не ходит
 * неделю безымянным. Прежнее имя при этом закрыто для всех, а тому, кто выбирает грубые раз за разом, — блокировка.
 * @returns {Promise<{ name: string, before: string } | null>} null — имя и так дала игра
 */
export const resetPlayerName = (pool, userId) =>
  withFreeName(null, (name, key) => inTransaction(pool, async (client) => {
    const { rows: [own] } = await client.query(
      'SELECT game_name, game_name_set_at FROM users WHERE id = $1 AND NOT service_account FOR UPDATE', [userId]);
    if (!own || own.game_name_set_at === null) return null;
    await client.query(
      `UPDATE users SET game_name = $2, game_name_key = $3, game_name_refused = game_name_key,
                        game_name_set_at = NULL, game_name_offer = TRUE WHERE id = $1`, [userId, name, key]);
    await rewriteCopies(client, [{ id: userId, name, before: own.game_name }]);
    return { name, before: own.game_name };
  }));

/**
 * Один раз для тех, кто играл до появления имён: дать «Игрок-…» и убрать начало почты из того, что уже записано. Зовётся
 * при старте, когда все таблицы готовы и до приёма запросов; когда безымянных нет, не делает ничего.
 * Всё одной транзакцией: оборвись она посередине, следующий старт уже не узнал бы, чьи строки поправлены не до конца.
 * @returns {Promise<number>} скольким игрокам дано имя
 */
export async function settlePlayerNames(pool) {
  const NAMELESS = 'FROM users WHERE game_name IS NULL AND NOT service_account';
  if ((await pool.query(`SELECT 1 ${NAMELESS} LIMIT 1`)).rowCount === 0) return 0;
  return inTransaction(pool, async (client) => {
    const { rows: nameless } = await client.query(`SELECT id, email ${NAMELESS} ORDER BY id FOR UPDATE`);
    const { rows: known } = await client.query('SELECT game_name_key AS key FROM users WHERE game_name_key IS NOT NULL');
    const taken = new Set(known.map((r) => r.key));
    const named = nameless.map(({ id, email }) => {
      for (let attempt = 0; ; attempt += 1) {
        const name = defaultName(attempt);
        const key = nameKey(name);
        if (taken.has(key)) continue;
        taken.add(key);
        return { id, name, key, before: email.split('@')[0].trim().slice(0, 32) };
      }
    });
    await client.query(
      `UPDATE users u SET game_name = n.name, game_name_key = n.key
         FROM unnest($1::int[], $2::text[], $3::text[]) AS n(id, name, key) WHERE u.id = n.id`,
      [named.map((n) => n.id), named.map((n) => n.name), named.map((n) => n.key)]);
    await rewriteCopies(client, named);
    // Покупатель удалил счёт: журнал подписывает его «Бывший участник», а начало почты осталось в строке.
    await client.query("UPDATE guild_boosts SET buyer_name = '' WHERE bought_by IS NULL");
    console.log(`[names] имена даны игрокам: ${named.length}`);
    return named.length;
  });
}

// ── Имя в профиле ───────────────────────────────────────────────────────────

const OWN_FIELDS = 'game_name, game_name_set_at, game_name_offer, game_name_refused';

/**
 * Что игрок знает о своём имени. `offer` — предложить выбрать его: один раз, тем, кто при регистрации о нём не слышал, и тем,
 * чьё убрал модератор (`removed`): без объяснения чужое «Игрок-…» вместо своего имени выглядело бы ошибкой игры.
 */
export function describeOwnName(row, now = Date.now()) {
  const nextChange = row.game_name_set_at === null ? 0 : new Date(row.game_name_set_at).getTime() + RENAME_DAYS.get() * DAY_MS;
  return {
    name: row.game_name,
    chosen: row.game_name_set_at !== null,
    offer: row.game_name_offer && row.game_name_set_at === null,
    removed: Boolean(row.game_name_refused) && row.game_name_set_at === null,
    renameDays: RENAME_DAYS.get(),
    nextChangeAt: nextChange > now ? nextChange : null,
  };
}

export function createPlayerNameRoutes(app, pool, authMiddleware) {
  const read = async (userId) => (await pool.query(`SELECT ${OWN_FIELDS} FROM users WHERE id = $1`, [userId])).rows[0];
  const handle = (action) => async (req, res) => {
    try {
      await action(req, res);
    } catch (e) {
      console.error(`[names] ${req.method} ${req.path}:`, e);
      if (!res.headersSent) res.status(500).json({ ok: false, error: 'INTERNAL_ERROR' });
    }
  };

  app.get('/api/profile/name', authMiddleware, handle(async (req, res) => {
    res.json({ ok: true, ...describeOwnName(await read(req.userId)) });
  }));

  app.put('/api/profile/name', authMiddleware, handle(async (req, res) => {
    const name = normalizeGameName(req.body?.name);
    const refuse = (error, extra) => void res.status(nameStatus(error)).json({ ok: false, error, ...extra });
    const own = await read(req.userId);
    if (name === own.game_name) {
      // «Сохранить», ничего не поменяв, — не смена: недельная пауза за это была бы наказанием.
      res.json({ ok: true, ...describeOwnName(own) });
      return;
    }
    const { nextChangeAt } = describeOwnName(own);
    if (nextChangeAt) return refuse('NAME_TOO_SOON', { nextChangeAt });
    const problem = await checkGameName(pool, name, req.userId);
    if (problem) return refuse(problem);
    // Пауза ещё раз в самом запросе: две вкладки, нажавшие вместе, иначе сменили бы имя дважды.
    const saved = await withFreeName(name, (value, key) => pool.query(
      `UPDATE users SET game_name = $2, game_name_key = $3, game_name_set_at = NOW(), game_name_offer = FALSE
        WHERE id = $1 AND (game_name_set_at IS NULL OR game_name_set_at <= NOW() - make_interval(secs => $4))
        RETURNING ${OWN_FIELDS}`,
      [req.userId, value, key, RENAME_DAYS.get() * 86_400]));
    if (saved === null) return refuse('NAME_TAKEN');
    if (saved.rowCount === 0) return refuse('NAME_TOO_SOON', { nextChangeAt: describeOwnName(await read(req.userId)).nextChangeAt });
    res.json({ ok: true, ...describeOwnName(saved.rows[0]) });
  }));

  /** «Оставить так»: больше не предлагать. Выбрать имя в «Профиле» по-прежнему можно. */
  app.post('/api/profile/name/later', authMiddleware, handle(async (req, res) => {
    await pool.query('UPDATE users SET game_name_offer = FALSE WHERE id = $1', [req.userId]);
    res.json({ ok: true });
  }));
}
