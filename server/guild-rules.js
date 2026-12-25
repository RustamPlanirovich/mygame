/**
 * ПРАВИЛА ГИЛЬДИИ, О КОТОРЫХ ИГРОК ДОЛЖЕН УЗНАТЬ ДО НАЖАТИЯ (bigplan 77): что даёт вступление и каждый уровень,
 * кого и на сколько не пустят обратно, занято ли название.
 *
 * Числа уходят на экран отсюда, а не пишутся в клиенте второй раз: их правит администратор, и подпись врала бы.
 */

import { boostRules, BOOST_PARAMS } from './guild-boosts.js';
import { GUILD_BONUS_LEVEL, GUILD_FEE, GUILD_XP, MAX_GUILD_LEVEL, guildLevelExperience, guildSeats } from './guild-bonuses.js';
import { serverNumber } from './game-params.js';
import { nameKey } from './player-names.js';

/** Исключённый возвращался в ту же минуту тем же «Вступить»: исключать было некого и незачем. */
export const KICK_BAN_HOURS = serverNumber('guild.kick_ban_hours', { default: 24, min: 0, max: 720 });

/**
 * Название без того, чего не видно глазом: регистра, пробелов и похожих букв. Сверяем и ищем по нему, а не в базе:
 * LOWER() и ILIKE при локали C не меняют регистр кириллицы, и рядом с «Третья смена» создавалась «ТРЕТЬЯ СМЕНА».
 */
export const guildNameKey = (name) => nameKey(String(name).normalize('NFKC'));

const NAME_INDEX = 'uq_guilds_name_key';

/**
 * Ключи названиям, у которых их ещё нет. Двойники уже есть и переименовывать их нельзя: название достаётся самой старой
 * гильдии, у остальных ключ с хвостом — поиск их найдёт, а новую с таким же названием не создать.
 */
export async function fillGuildNameKeys(pool) {
  const { rows } = await pool.query('SELECT id, name FROM guilds WHERE name_key IS NULL ORDER BY created_at, id');
  for (const { id, name } of rows) {
    const key = guildNameKey(name);
    await pool.query(
      `UPDATE guilds SET name_key = CASE WHEN EXISTS (SELECT 1 FROM guilds WHERE name_key = $2) THEN $2 || '#' || id ELSE $2 END WHERE id = $1`,
      [id, key],
    );
  }
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS ${NAME_INDEX} ON guilds (name_key)`);
  return rows.length;
}

/** Не пускать обратно. Повторное исключение отсчитывает срок заново. */
export async function banFromGuild(client, guildId, playerId) {
  const hours = KICK_BAN_HOURS.get();
  if (hours <= 0) return 0;
  await client.query(
    `INSERT INTO guild_bans (guild_id, player_id, until) VALUES ($1, $2, NOW() + make_interval(secs => $3))
     ON CONFLICT (guild_id, player_id) DO UPDATE SET until = EXCLUDED.until`,
    [guildId, playerId, hours * 3600],
  );
  return hours;
}

/** Куда игроку пока нельзя: [{ guildId, until }]. */
export async function guildBansOf(db, playerId) {
  const { rows } = await db.query('SELECT guild_id, until FROM guild_bans WHERE player_id = $1 AND until > NOW()', [playerId]);
  return rows.map((row) => ({ guildId: row.guild_id, until: row.until.getTime() }));
}

/** Что открывает каждый уровень, с первого: «Что дают уровни» и строка «Уровень 2: +5 мест» считают прибавку к прошлому. */
function describeLevels() {
  const opens = (level) => [
    ...Object.keys(GUILD_BONUS_LEVEL).filter((bonus) => GUILD_BONUS_LEVEL[bonus] === level),
    ...(BOOST_PARAMS.ENABLED.get() && BOOST_PARAMS.SECOND_LEVEL.get() === level ? ['second_boost'] : []),
    ...(BOOST_PARAMS.ENABLED.get() && BOOST_PARAMS.THIRD_LEVEL.get() === level ? ['third_boost'] : []),
  ];
  return Array.from({ length: MAX_GUILD_LEVEL }, (_, i) => i + 1).map((level) => ({
    level,
    experience: guildLevelExperience(level - 1),
    seats: guildSeats(level),
    opens: opens(level),
  }));
}

/** `GuildRulesDTO` в src/core/gameTypes.market.ts. */
export function describeGuildRules() {
  return {
    fee: {
      base: GUILD_FEE.BASE_PERCENT,
      member: GUILD_FEE.MEMBER_PERCENT,
      bulkOff: GUILD_FEE.BULK_DISCOUNT,
      bulkFrom: GUILD_FEE.BULK_ORDER_VALUE,
    },
    tradeXp: GUILD_XP.PER_TRADE,
    depositXp: GUILD_XP.DEPOSIT.get(),
    kickHours: KICK_BAN_HOURS.get(),
    levels: describeLevels(),
    boosts: boostRules(),
  };
}
