/**
 * СВОДКА ПАРТИИ для окна «Сохранения» (bigplan 73): глава, здания, ₡ и QP каждой игры, копии и прежней версии.
 *
 * Окно показывало только название и дату, и какая из трёх игр прошла дальше, было не понять. Запись, ревизии и
 * открытие копий — в saves.js и save-history.js; здесь одни SELECT.
 *
 * ЦЕНА. Сейв развитой базы — мегабайты, и каждая строка распаковывается целиком. Поэтому поля достаёт база за один
 * проход (в Node приходят только числа), число строк ограничено, а окно спрашивает сводку один раз при открытии.
 */
import { sendServerError } from './http-middleware.js';
import { Refusal } from './refusal.js';
import { parseId } from './saves.js';

/** Сколько строк распаковать за один запрос. У остальных окно оставит только дату. */
export const GAMES_LIMIT = 12;
export const COPIES_LIMIT = 12;
/** В истории строки не больше 24 последних и 14 суточных версий (save-history.js). */
export const VERSIONS_LIMIT = 38;

const SANDBOX_MAP_ID = 'map_creative';

/**
 * С какого престижа раздел или эра технологий существуют — те же числа, что в core/constants/chapters.ts. Каталоги
 * клиента серверу недоступны; расхождение ловит save-summary.test.js, сверяя обе стороны.
 */
export const CHAPTER_OF = { market: 1, culture: 2, politics: 3, galaxies: 4, fleet: 5, megastructures: 6 };
export const LAST_CHAPTER = 7;
export const TECH_CHAPTER = {
  ...tech(1, 'advanced_weapons artillery defense_systems radar_tech nuclear_physics nuclear_power advanced_defense'),
  ...tech(4, 'rocket_science satellites spaceships interplanetary first_colony intergalactic_gates space_stations ' +
    'quantum_tech advanced_colonies galactic_fleet entertainment_industry digital_media cultural_renaissance'),
  ...tech(6, 'megastructures time_control quantum_teleport ai_restoration galactic_rule social_engineering ' +
    'cloud_computing biotechnology genetic_engineering megastructure_engineering warp_physics antimatter_synthesis ' +
    'singularity_science transcendence'),
};
function tech(prestige, ids) {
  return Object.fromEntries(ids.split(' ').map((id) => [id, prestige]));
}

/*
 * Поля одной партии. Каждое — под проверкой типа: сейв старой версии или правленный руками даёт пустое место, а не
 * отказ всему списку. Строки режутся: вместо числа в поле могло лежать что угодно, и наружу оно уйти не должно.
 */
const object = (path) => `CASE WHEN jsonb_typeof(${path}) = 'object' THEN ${path} ELSE '{}' END`;
const size = (path) => `CASE WHEN jsonb_typeof(${path}) = 'array' THEN jsonb_array_length(${path}) ELSE 0 END`;
const text = (path, key) => `left(${path}->>'${key}', 40)`;
const FIELDS = `
  ${text('s.prestige', 'prestigeCount')} AS prestiges,
  ${text('s.prestige', 'availableQuantumPoints')} AS qp,
  ${text('s.currency', 'credits')} AS credits,
  ${text('s.ascension', 'ascensionCount')} AS ascensions,
  ${text('s.maps', 'currentMapId')} AS map,
  ${text('s.stats', 'contractsCompleted')} AS contracts,
  ${text('s.stats', 'totalPlayTime')} AS played,
  ${text('s.culture', 'currentLevel')} AS culture,
  CASE WHEN jsonb_typeof(s.grid->'tiles') = 'object'
       THEN (SELECT count(*)::int FROM jsonb_object_keys(s.grid->'tiles')) END AS buildings,
  ${size("s.politics->'activePolicies'")} AS policies,
  ${size("s.galaxies->'unlockedGalaxies'")} AS galaxies,
  ${size("s.galaxies->'platforms'")} AS platforms,
  ${size("s.fleet->'ships'")} AS ships,
  EXISTS (SELECT 1 FROM jsonb_each(${object("s.megastructures->'built'")}) m WHERE m.value->'active' = 'true') AS megastructure,
  ARRAY(SELECT t.key FROM jsonb_each(${object("s.research->'technologies'")}) t
         WHERE t.value = 'true' AND t.key = ANY($1)) AS technologies`;
const SECTIONS = 'prestige currency ascension maps stats culture grid politics galaxies fleet megastructures research'
  .split(' ')
  .map((name) => `${name} jsonb`)
  .join(', ');

/** Сводка строк `picked(id, data)`: каждая распаковывается один раз. */
const summaryQuery = (picked) => `
  WITH picked AS MATERIALIZED (${picked})
  SELECT picked.id, ${FIELDS}
    FROM picked CROSS JOIN LATERAL jsonb_to_record(${object('picked.data')}) AS s(${SECTIONS})`;

const count = (value) => {
  const n = Number(value);
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
};
/** Кредиты бывают больше обычного числа — уходят строкой, но только если это число. */
const amount = (value) => (typeof value === 'string' && /^\d+(\.\d+)?(e[+-]?\d+)*$/i.test(value) ? value : null);

/** Глава — тем же правилом, что storyPrestigeOf на клиенте: до вознесения считаются и улики прогресса, после — нет. */
function chapterOf(row) {
  const prestiges = count(row.prestiges);
  if (prestiges === null) return null;
  const evidence = (count(row.ascensions) ?? 0) > 0 ? [] : [
    (count(row.contracts) ?? 0) > 0 && CHAPTER_OF.market,
    (count(row.culture) ?? 1) >= 2 && CHAPTER_OF.culture,
    row.policies > 0 && CHAPTER_OF.politics,
    (row.galaxies >= 2 || row.platforms > 0) && CHAPTER_OF.galaxies,
    row.ships > 0 && CHAPTER_OF.fleet,
    row.megastructure && CHAPTER_OF.megastructures,
    ...row.technologies.map((id) => TECH_CHAPTER[id]),
  ];
  return Math.min(LAST_CHAPTER, Math.max(prestiges, ...evidence.map(Number)) + 1);
}

/** Строка базы → то, что видит игрок. null — в сейве этого нет. */
export const describeSummary = (row) => ({
  chapter: chapterOf(row),
  buildings: row.buildings,
  credits: amount(row.credits),
  qp: count(row.qp),
  // Прежние версии одной игры отличаются только этим: здания и глава у них часто одни и те же (bigplan 77).
  playedSeconds: count(row.played),
  sandbox: row.map === SANDBOX_MAP_ID,
});

async function summaries(pool, picked, values) {
  const { rows } = await pool.query(summaryQuery(picked), [Object.keys(TECH_CHAPTER), ...values]);
  return Object.fromEntries(rows.map((row) => [row.id, describeSummary(row)]));
}

/** @param {{ pool: import('pg').Pool, authMiddleware: import('express').RequestHandler }} deps */
export function createSaveSummaryRoutes(app, { pool, authMiddleware }) {
  const route = (handler) => async (req, res) => {
    try {
      res.json({ ok: true, ...(await handler(req)) });
    } catch (e) {
      if (e instanceof Refusal) res.status(e.status).json(e.body);
      else sendServerError(req, res, e);
    }
  };
  const idOf = (value) => {
    const id = parseId(value);
    if (id === null) throw new Refusal(400, 'INVALID_ID');
    return id;
  };

  /** Другие игры и ручные копии игры `slotId`. Нынешнюю партию вкладка знает сама — её не распаковываем. */
  app.get('/api/save-summary/slots/:id', authMiddleware, route(async (req) => {
    const slotId = idOf(req.params.id);
    const owned = await pool.query('SELECT 1 FROM game_slots WHERE id = $1 AND user_id = $2', [slotId, req.userId]);
    if (owned.rowCount === 0) throw new Refusal(404, 'SLOT_NOT_FOUND');
    const games = await summaries(
      pool,
      `SELECT g.id, w.data
         FROM (SELECT id FROM game_slots WHERE user_id = $2 AND id <> $3
                ORDER BY last_played_at DESC NULLS LAST, updated_at DESC LIMIT ${GAMES_LIMIT}) g
        CROSS JOIN LATERAL (SELECT data FROM game_save WHERE slot_id = g.id AND user_id = $2
                             ORDER BY (save_type = 'auto') DESC, updated_at DESC, id DESC LIMIT 1) w`,
      [req.userId, slotId],
    );
    const copies = await summaries(
      pool,
      `SELECT id, data FROM game_save WHERE slot_id = $3 AND user_id = $2 AND save_type = 'manual'
        ORDER BY updated_at DESC, id DESC LIMIT ${COPIES_LIMIT}`,
      [req.userId, slotId],
    );
    return { games, copies };
  }));

  /** Одна записанная партия и когда: спор двух вкладок обязан назвать, что лежит «там» (bigplan 77). */
  app.get('/api/save-summary/saves/:id', authMiddleware, route(async (req) => {
    const saveId = idOf(req.params.id);
    const picked = 'SELECT id, data FROM game_save WHERE id = $2 AND user_id = $3';
    const party = (await summaries(pool, picked, [saveId, req.userId]))[saveId];
    if (!party) throw new Refusal(404, 'SAVE_NOT_FOUND');
    return { party };
  }));

  /** Прежние версии строки. `limit` — сколько их на экране: остальные спросят, когда игрок раскроет список. */
  app.get('/api/save-summary/saves/:id/history', authMiddleware, route(async (req) => {
    const saveId = idOf(req.params.id);
    const owned = await pool.query('SELECT 1 FROM game_save WHERE id = $1 AND user_id = $2', [saveId, req.userId]);
    if (owned.rowCount === 0) throw new Refusal(404, 'SAVE_NOT_FOUND');
    const limit = Math.min(parseId(req.query.limit) ?? VERSIONS_LIMIT, VERSIONS_LIMIT);
    const versions = await summaries(
      pool,
      `SELECT id, data FROM game_save_history WHERE save_id = $3 AND user_id = $2 ORDER BY game_save_history.id DESC LIMIT $4`,
      [req.userId, saveId, limit],
    );
    return { versions };
  }));
}

export { summaries };
