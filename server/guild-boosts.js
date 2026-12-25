/**
 * УСИЛЕНИЯ ЗА КАЗНУ ГИЛЬДИИ (docs/GUILD_TREASURY_PLAN.md).
 *
 * Казна только росла: участники вносили кредиты, а потратить их было не на что. Теперь лидер или
 * офицер покупает на неё усиление на сутки для всех.
 *
 * ПОЧЕМУ ЦЕНА РАСТЁТ. У игроков кредиты отличаются в миллиарды раз, и постоянная цена либо
 * недоступна новичкам, либо бесплатна для старых. Каждая покупка поднимает цену всех усилений,
 * каждые сутки без покупок опускают её на ступень — гильдия сама выходит на свой уровень трат.
 *
 * ПОЧЕМУ СИЛА ПИШЕТСЯ В СТРОКУ. Она зависит от числа активных участников и уровня в момент покупки.
 * Пересчёт на ходу менял бы выпуск у всех, когда кто-то один не зашёл.
 *
 * Таблица guild_boosts — и действующие усиления, и журнал: кто, что, когда и за сколько купил.
 */

import { serverNumber } from './game-params.js';
import { initNoticeTables } from './notices.js';
import { playerNameSql } from './player-names.js';

/** Числа из «Редактора игры»; объявления для редактора — src/core/constants/exchangeParams.ts. */
export const BOOST_PARAMS = {
  ENABLED: serverNumber('guild.boost_enabled', { default: 1, min: 0, max: 1 }),
  PRICE_GROWTH: serverNumber('guild.boost_price_growth', { default: 1.5, min: 1, max: 10 }),
  HOURS: serverNumber('guild.boost_hours', { default: 24, min: 1, max: 168 }),
  MAX_HOURS: serverNumber('guild.boost_max_hours', { default: 72, min: 1, max: 720 }),
  ACTIVE_DAYS: serverNumber('guild.boost_active_days', { default: 7, min: 1, max: 90 }),
  SECOND_LEVEL: serverNumber('guild.boost_second_level', { default: 4, min: 1, max: 11 }),
  THIRD_LEVEL: serverNumber('guild.boost_third_level', { default: 8, min: 1, max: 11 }),
};

const price = (key, value) => serverNumber(key, { default: value, min: 1, max: 1e12 });
const percent = (key, value, max = 100) => serverNumber(key, { default: value, min: 0, max });

/** Сила — в процентах (у комиссии — в процентных пунктах). */
const KINDS = {
  production: {
    price: price('guild.boost_production_price', 100_000),
    perMember: percent('guild.boost_production_per_member', 2),
    limit: percent('guild.boost_production_max', 10),
  },
  research: {
    price: price('guild.boost_research_price', 100_000),
    perMember: percent('guild.boost_research_per_member', 3),
    limit: percent('guild.boost_research_max', 15),
  },
  // Скидка не зависит от числа участников: торговать всё равно не с кем, если гильдия из одного.
  fee: {
    price: price('guild.boost_fee_price', 50_000),
    flat: percent('guild.boost_fee_discount', 0.5, 2),
  },
};

export const BOOST_KINDS = Object.keys(KINDS);
export const isBoostKind = (kind) => typeof kind === 'string' && Object.hasOwn(KINDS, kind);

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** Дороже одной операции сейфа казна всё равно не бывает нужна; заодно число остаётся точным в double. */
const MAX_PRICE = 1e15;

/** Ступень цены сейчас. Сутки, в которые покупали, не в счёт: иначе ежедневная покупка не дорожала бы. */
export function currentStep(step, boughtAt, now) {
  if (!(step > 0) || !boughtAt) return 0;
  const idleDays = Math.floor((now - new Date(boughtAt).getTime()) / DAY_MS) - 1;
  return Math.max(0, step - Math.max(0, idleDays));
}

export function boostPrice(kind, step) {
  const raw = KINDS[kind].price.get() * BOOST_PARAMS.PRICE_GROWTH.get() ** step;
  return Math.min(MAX_PRICE, Math.round(raw));
}

export function boostStrength(kind, activeMembers) {
  const { flat, perMember, limit } = KINDS[kind];
  if (flat) return flat.get();
  const raw = Math.min(limit.get(), perMember.get() * Math.max(1, activeMembers));
  return Math.round(raw * 100) / 100;
}

/** Правила словами экрана: сколько даёт каждый активный, где предел, с какого уровня усилений больше. */
export const boostRules = () => ({
  enabled: BOOST_PARAMS.ENABLED.get() > 0,
  hours: BOOST_PARAMS.HOURS.get(),
  activeDays: BOOST_PARAMS.ACTIVE_DAYS.get(),
  priceGrowth: BOOST_PARAMS.PRICE_GROWTH.get(),
  secondLevel: BOOST_PARAMS.SECOND_LEVEL.get(),
  thirdLevel: BOOST_PARAMS.THIRD_LEVEL.get(),
  kinds: Object.fromEntries(BOOST_KINDS.map((kind) => {
    const { flat, perMember, limit } = KINDS[kind];
    return [kind, flat ? { flat: flat.get() } : { perMember: perMember.get(), limit: limit.get() }];
  })),
});

/** Сколько разных усилений действует одновременно. */
export function boostSlots(level) {
  const lvl = Number(level) || 0;
  return 1 + (lvl >= BOOST_PARAMS.SECOND_LEVEL.get() ? 1 : 0) + (lvl >= BOOST_PARAMS.THIRD_LEVEL.get() ? 1 : 0);
}

export async function initGuildBoostTables(pool) {
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ');
  /*
   * treasury_total — внесено за всё время: от него считается опыт. Пусто — трат ещё не было, и это
   * сама казна; так старым гильдиям не нужна миграция.
   */
  await pool.query('ALTER TABLE guilds ADD COLUMN IF NOT EXISTS treasury_total NUMERIC');
  await pool.query('ALTER TABLE guilds ADD COLUMN IF NOT EXISTS boost_step INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE guilds ADD COLUMN IF NOT EXISTS boost_bought_at TIMESTAMPTZ');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS guild_boosts (
      id BIGSERIAL PRIMARY KEY,
      guild_id UUID NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      strength NUMERIC NOT NULL,
      price NUMERIC NOT NULL,
      bought_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      buyer_name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      starts_at TIMESTAMPTZ NOT NULL,
      ends_at TIMESTAMPTZ NOT NULL
    );
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_guild_boosts_guild ON guild_boosts (guild_id, ends_at DESC)');
  // Сказано ли, что усиление кончилось. Пусто — куплено до появления таких уведомлений: о прошлом не пишем.
  await pool.query('ALTER TABLE guild_boosts ADD COLUMN IF NOT EXISTS end_told BOOLEAN');

  // Гильдия сообщает о себе сама (guild-notices.js), а биржу поднимают и без остального сервера.
  await initNoticeTables(pool);
  // Ключ названия, закрытый набор и запрет вернуться сразу после исключения — guild-rules.js.
  await pool.query('ALTER TABLE guilds ADD COLUMN IF NOT EXISTS name_key TEXT');
  await pool.query('ALTER TABLE guilds ADD COLUMN IF NOT EXISTS recruiting BOOLEAN NOT NULL DEFAULT TRUE');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS guild_bans (
      guild_id UUID NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
      player_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      until TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (guild_id, player_id)
    );
  `);
}

/**
 * Скидка с комиссии от действующего усиления, процентные пункты. Купленное до вступления игрока на
 * него не действует: иначе вступали бы на час ради одной сделки.
 */
export async function guildFeeDiscount(client, playerId) {
  if (!BOOST_PARAMS.ENABLED.get()) return 0;
  const { rows } = await client.query(
    `SELECT MAX(b.strength)::float8 AS strength
       FROM guild_members m
       JOIN guild_boosts b ON b.guild_id = m.guild_id AND b.created_at >= m.joined_at
      WHERE m.player_id = $1 AND b.kind = 'fee' AND b.starts_at <= NOW() AND b.ends_at > NOW()`,
    [playerId]
  );
  return rows[0]?.strength ?? 0;
}

/** Кто заходил недавно. Персонажи не в счёт: ими накручивали бы силу усилений. */
async function countActiveMembers(db, guildId) {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS n FROM guild_members m JOIN users u ON u.id = m.player_id
      WHERE m.guild_id = $1 AND u.ai_character IS NULL AND u.last_seen_at > NOW() - make_interval(secs => $2)`,
    [guildId, BOOST_PARAMS.ACTIVE_DAYS.get() * 86_400]
  );
  return rows[0].n;
}

/**
 * Что видно о гильдиях в списке «Найти»: сколько активных и что включено сейчас. Без этого вступали наугад (bigplan 77).
 * @returns {Promise<Map<string, { activeMembers: number, liveBoosts: { kind: string, strength: number, endsAt: number }[] }>>}
 */
export async function describeGuildsActivity(db, guildIds) {
  const found = new Map(guildIds.map((id) => [id, { activeMembers: 0, liveBoosts: [] }]));
  if (guildIds.length === 0) return found;
  const [active, live] = await Promise.all([
    db.query(
      `SELECT m.guild_id, COUNT(*)::int AS n FROM guild_members m JOIN users u ON u.id = m.player_id
        WHERE m.guild_id = ANY($1::uuid[]) AND u.ai_character IS NULL AND u.last_seen_at > NOW() - make_interval(secs => $2)
        GROUP BY 1`,
      [guildIds, BOOST_PARAMS.ACTIVE_DAYS.get() * 86_400]
    ),
    // Купленное наперёд идёт следом за действующим: силу берём нынешнюю, а срок — последний.
    BOOST_PARAMS.ENABLED.get()
      ? db.query(
        `SELECT guild_id, kind, (ARRAY_AGG(strength ORDER BY starts_at))[1]::float8 AS strength, MAX(ends_at) AS ends_at
           FROM guild_boosts WHERE guild_id = ANY($1::uuid[]) AND ends_at > NOW() GROUP BY 1, 2 ORDER BY MIN(starts_at)`,
        [guildIds]
      )
      : { rows: [] },
  ]);
  for (const row of active.rows) found.get(row.guild_id).activeMembers = row.n;
  for (const row of live.rows) found.get(row.guild_id).liveBoosts.push({ kind: row.kind, strength: row.strength, endsAt: row.ends_at.getTime() });
  return found;
}

/** Что действует на участника сейчас. Спрашивать ДО того, как он вышел: правило смотрит на время вступления. */
export async function liveBoostsOf(db, guildId, playerId) {
  if (!BOOST_PARAMS.ENABLED.get()) return [];
  const { rows } = await db.query(
    `SELECT DISTINCT b.kind FROM guild_boosts b JOIN guild_members m ON m.guild_id = b.guild_id AND m.player_id = $2
      WHERE b.guild_id = $1 AND b.ends_at > NOW() AND b.created_at >= m.joined_at ORDER BY b.kind`,
    [guildId, playerId]
  );
  return rows.map((row) => row.kind);
}

const LOG_LIMIT = 20;

/** Всё про усиления для панели гильдии и для шага игры. `guild` — строка guilds. */
export async function describeGuildBoosts(db, guild, playerId) {
  if (!BOOST_PARAMS.ENABLED.get() || guild.organization_key) return null;
  const now = Date.now();
  const [live, log, activeMembers] = await Promise.all([
    db.query(
      `SELECT b.kind, b.strength::float8 AS strength, b.starts_at, b.ends_at, b.created_at >= m.joined_at AS mine
         FROM guild_boosts b JOIN guild_members m ON m.guild_id = b.guild_id AND m.player_id = $2
        WHERE b.guild_id = $1 AND b.ends_at > NOW() ORDER BY b.starts_at`,
      [guild.id, playerId]
    ),
    db.query(
      // Имя — нынешнее. Удалившего аккаунт не называем: копия имени пережила бы его.
      `SELECT b.kind, b.strength::float8 AS strength, b.price::text AS price, b.created_at,
              CASE WHEN u.id IS NULL THEN 'Бывший участник' ELSE ${playerNameSql('u')} END AS buyer_name
         FROM guild_boosts b LEFT JOIN users u ON u.id = b.bought_by
        WHERE b.guild_id = $1 ORDER BY b.id DESC LIMIT ${LOG_LIMIT}`,
      [guild.id]
    ),
    countActiveMembers(db, guild.id),
  ]);
  const step = currentStep(guild.boost_step, guild.boost_bought_at, now);
  return {
    // Часы игрока могут врать: клиент переводит сроки в свои по этой отметке.
    serverNow: now,
    slots: boostSlots(guild.level),
    activeMembers,
    hours: BOOST_PARAMS.HOURS.get(),
    maxHours: BOOST_PARAMS.MAX_HOURS.get(),
    active: live.rows.map((r) => ({
      kind: r.kind,
      strength: r.strength,
      startsAt: r.starts_at.getTime(),
      endsAt: r.ends_at.getTime(),
      forMe: r.mine,
    })),
    offers: BOOST_KINDS.map((kind) => ({
      kind,
      price: String(boostPrice(kind, step)),
      strength: boostStrength(kind, activeMembers),
    })),
    log: log.rows.map((r) => ({
      kind: r.kind,
      strength: r.strength,
      price: r.price,
      buyerName: r.buyer_name,
      at: r.created_at.getTime(),
    })),
  };
}

const refuse = (status, error, message, extra = {}) => ({ ok: false, status, error, message, ...extra });

/**
 * Купить усиление. Вызывающий держит транзакцию и замок гильдии (lockGuild): состав, ступень цены и
 * список действующих усилений под ним не меняются. Отказ — вернуть объект, откатывает вызывающий.
 *
 * `expectedPrice` — цена, которую видел игрок: второй офицер мог купить секундой раньше, и списывать
 * молча в полтора раза больше нельзя.
 */
export async function buyGuildBoost(client, { guild, playerId, kind, expectedPrice }) {
  if (!BOOST_PARAMS.ENABLED.get()) return refuse(403, 'BOOSTS_DISABLED', 'Усиления гильдии сейчас выключены.');
  if (!isBoostKind(kind)) return refuse(400, 'UNKNOWN_BOOST', 'Такого усиления нет.');

  const member = await client.query('SELECT role FROM guild_members WHERE guild_id = $1 AND player_id = $2', [guild.id, playerId]);
  const role = member.rows[0]?.role;
  if (!role) return refuse(400, 'NOT_IN_GUILD', 'Вы не состоите в этой гильдии.');
  if (role !== 'leader' && role !== 'officer') {
    return refuse(403, 'TREASURY_FORBIDDEN', 'Тратить казну могут лидер и офицеры.');
  }

  const now = Date.now();
  const live = await client.query(
    'SELECT kind, MAX(ends_at) AS ends_at FROM guild_boosts WHERE guild_id = $1 AND ends_at > $2 GROUP BY kind',
    [guild.id, new Date(now)]
  );
  const same = live.rows.find((r) => r.kind === kind);
  const slots = boostSlots(guild.level);
  if (!same && live.rowCount >= slots) {
    return refuse(400, 'BOOST_SLOTS_FULL', `На этом уровне гильдии одновременно действует усилений: ${slots}. Дождитесь конца действующего.`);
  }
  // Повторная покупка встаёт следом за действующим, а не поверх: сутки оплачены полностью.
  const startsAt = same ? same.ends_at.getTime() : now;
  const endsAt = startsAt + BOOST_PARAMS.HOURS.get() * HOUR_MS;
  if (same && endsAt > now + BOOST_PARAMS.MAX_HOURS.get() * HOUR_MS) {
    return refuse(400, 'BOOST_QUEUE_FULL', `Запас усиления — не больше ${BOOST_PARAMS.MAX_HOURS.get()} ч.`);
  }

  const step = currentStep(guild.boost_step, guild.boost_bought_at, now);
  const cost = boostPrice(kind, step);
  if (Number(expectedPrice) !== cost) {
    return refuse(409, 'PRICE_CHANGED', 'Цена изменилась: кто-то купил усиление раньше. Проверьте новую цену.', { price: String(cost) });
  }

  const paid = await client.query(
    `UPDATE guilds
        SET treasury_total = COALESCE(treasury_total, treasury), treasury = treasury - $2::numeric,
            boost_step = $3, boost_bought_at = $4
      WHERE id = $1 AND treasury >= $2::numeric
      RETURNING treasury::text AS treasury`,
    [guild.id, String(cost), step + 1, new Date(now)]
  );
  if (paid.rowCount === 0) return refuse(400, 'TREASURY_LOW', 'В казне не хватает кредитов.');

  const strength = boostStrength(kind, await countActiveMembers(client, guild.id));
  await client.query(
    `INSERT INTO guild_boosts (guild_id, kind, strength, price, bought_by, buyer_name, created_at, starts_at, ends_at, end_told)
     VALUES ($1, $2, $3, $4, $5, (SELECT ${playerNameSql('u')} FROM users u WHERE u.id = $5), $6, $7, $8, FALSE)`,
    [guild.id, kind, strength, String(cost), playerId, new Date(now), new Date(startsAt), new Date(endsAt)]
  );
  return { ok: true, kind, strength, price: String(cost), startsAt, endsAt, extended: Boolean(same), treasury: paid.rows[0].treasury };
}
