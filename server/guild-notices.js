/**
 * ГИЛЬДИЯ СООБЩАЕТ О СЕБЕ (bigplan 77): вас исключили, назначили, гильдию распустили, усиление включили и оно кончилось.
 *
 * Раньше об этом не узнавал никто: у исключённого молча падали исследования, а казну тратил офицер, о котором лидер не
 * знал. Правило записи — как у займов (p2p-notices.js): запись той же транзакцией, что и событие, отправка — после COMMIT.
 *
 * Функции `note…` пишут и возвращают записанное; вызывающий отдаёт его в `pushGuildNotices`, когда всё закоммичено.
 * Рода игрока мы не знаем: «Заря исключила», «вступил» здесь писать нельзя.
 */

import { BOOSTS, say } from './characters/roster.js';
import { BOOST_PARAMS, liveBoostsOf } from './guild-boosts.js';
import { pushNotices, saveNotices } from './notices.js';
import { shortCredits } from './p2p-notices.js';
import { playerNameSql } from './player-names.js';

const MINE = { to: 'guild', tab: 'mine' };
const FIND = { to: 'guild', tab: 'find' };

export const pushGuildNotices = pushNotices;

async function nameOf(client, playerId) {
  const { rows } = await client.query(`SELECT ${playerNameSql('u')} AS name FROM users u WHERE u.id = $1`, [playerId]);
  return rows[0]?.name ?? 'Игрок';
}

/** Кто ведёт гильдию: о составе говорим им, а не всем подряд. */
async function staffOf(client, guildId, except) {
  const { rows } = await client.query(
    `SELECT player_id FROM guild_members WHERE guild_id = $1 AND role IN ('leader', 'officer') AND player_id <> ALL($2::int[])`,
    [guildId, except],
  );
  return rows.map((row) => row.player_id);
}

const headcount = async (client, guild) => {
  const { rows } = await client.query('SELECT COUNT(*)::int AS n FROM guild_members WHERE guild_id = $1', [guild.id]);
  return `Участников в «${guild.name}»: ${rows[0].n}.`;
};

const quoted = (kinds) => kinds.map((kind) => `«${BOOSTS[kind]?.title ?? kind}»`).join(', ');

/** «Усиление «Общий архив» на вас больше не действует.» Пусто — терять было нечего. */
export function lostBoostsText(kinds) {
  if (kinds.length === 0) return '';
  return kinds.length === 1
    ? `Усиление ${quoted(kinds)} на вас больше не действует.`
    : `Усиления ${quoted(kinds)} на вас больше не действуют.`;
}

const sentence = (...parts) => parts.filter(Boolean).join(' ');

export async function noteJoined(client, guild, playerId) {
  const name = await nameOf(client, playerId);
  const message = await headcount(client, guild);
  return saveNotices(client, (await staffOf(client, guild.id, [playerId])).map((to) => ({
    playerId: to, tone: 'success', link: MINE, title: `В гильдии новый участник: ${name}`, message,
  })));
}

export async function noteLeft(client, guild, playerId) {
  const name = await nameOf(client, playerId);
  const message = sentence('Выход по своему желанию.', await headcount(client, guild));
  return saveNotices(client, (await staffOf(client, guild.id, [playerId])).map((to) => ({
    playerId: to, link: MINE, title: `Больше не в гильдии: ${name}`, message,
  })));
}

/**
 * Исключение. Вызывать после удаления из состава, но `lost` узнать до него (liveBoostsOf).
 * @param {{ playerId: number, actorId: number, lost: string[], banHours?: number, absentDays?: number }} event
 *   absentDays — место уступил отсутствующий, а не провинившийся: говорим это прямо.
 */
export async function noteKicked(client, guild, { playerId, actorId, lost, banHours = 0, absentDays = 0 }) {
  const notices = [{
    playerId, tone: 'warning', link: FIND,
    title: `Вас исключили из гильдии «${guild.name}»`,
    message: sentence(
      absentDays > 0 && `Вас не было больше ${absentDays} дн., а мест в гильдии не осталось.`,
      lostBoostsText(lost),
      banHours > 0 ? `Вернуться в эту гильдию можно через ${banHours} ч.` : 'Вернуться можно, когда будет место.',
    ),
  }];
  const [name, actor] = [await nameOf(client, playerId), await nameOf(client, actorId)];
  for (const to of await staffOf(client, guild.id, [playerId, actorId])) {
    notices.push({ playerId: to, link: MINE, title: `Больше не в гильдии: ${name}`, message: `Исключение. Решение: ${actor}.` });
  }
  return saveNotices(client, notices);
}

/** @param {{ playerId: number, actorId: number, role: 'officer' | 'member' }} event */
export async function noteRole(client, guild, { playerId, actorId, role }) {
  const actor = await nameOf(client, actorId);
  return saveNotices(client, [role === 'officer'
    ? {
      playerId, tone: 'success', link: MINE,
      title: `Вы теперь офицер гильдии «${guild.name}»`,
      message: `Можно тратить казну на усиления, исключать рядовых участников и назначать офицеров. Решение: ${actor}.`,
    }
    : {
      playerId, link: MINE,
      title: `Вы больше не офицер гильдии «${guild.name}»`,
      message: `Тратить казну и исключать участников больше нельзя. Вы остались в гильдии. Решение: ${actor}.`,
    }]);
}

/** Лидер сменился: сам передал или его счёта больше нет (`gone`). */
export async function noteNewLeader(client, guild, leaderId, { formerId = null, gone = false } = {}) {
  const name = await nameOf(client, leaderId);
  const { rows } = await client.query('SELECT player_id FROM guild_members WHERE guild_id = $1 AND player_id <> ALL($2::int[])',
    [guild.id, [leaderId, formerId ?? 0]]);
  return saveNotices(client, [
    {
      playerId: leaderId, tone: 'success', link: MINE,
      title: `Вы теперь лидер гильдии «${guild.name}»`,
      message: sentence(gone && 'Прежнего лидера больше нет в игре.', 'Казна, состав и роспуск гильдии теперь за вами.'),
    },
    ...rows.map((row) => ({ playerId: row.player_id, link: MINE, title: `Новый лидер гильдии «${guild.name}»: ${name}` })),
  ]);
}

/** Что теряет каждый участник: спросить до роспуска. */
export async function lostOnDisband(client, guild, playerIds) {
  const lost = new Map();
  for (const id of playerIds) lost.set(id, await liveBoostsOf(client, guild.id, id));
  return lost;
}

/** @param {Map<number, string[]>} lost у кого что пропало; распустившего в нём нет */
export const noteDisbanded = (client, guild, lost) => saveNotices(client, [...lost].map(([playerId, kinds]) => ({
  playerId, tone: 'warning', link: FIND,
  title: `Гильдию «${guild.name}» распустили`,
  message: sentence('Решение лидера.', lostBoostsText(kinds), 'Можно вступить в другую или создать свою.'),
})));

/**
 * Усиление куплено — всем участникам, вместе с покупателем: запись остаётся и у него в «Журнале». Кто и за сколько —
 * обязательно: казна общая, а тратит её и офицер без единого своего взноса.
 */
export async function noteBoostBought(client, guild, { kind, strength, price, extended, startsAt, endsAt }, buyerId) {
  const buyer = await nameOf(client, buyerId);
  const { title, gives } = BOOSTS[kind];
  const effect = gives(strength);
  // «на 0,5 п. п.» точкой уже кончается.
  const what = (extended ? `В это время ${effect}` : effect[0].toUpperCase() + effect.slice(1)).replace(/\.?$/, '.');
  const { rows } = await client.query('SELECT player_id FROM guild_members WHERE guild_id = $1', [guild.id]);
  return saveNotices(client, rows.map((row) => ({
    playerId: row.player_id, tone: 'success', link: MINE,
    title: extended ? `Гильдия продлила «${title}» ещё на ${say((endsAt - startsAt) / 3_600_000)} ч` : `Гильдия включила «${title}»`,
    message: `${what} Из казны ${shortCredits(price)} ₡, решение: ${buyer}.`,
  })));
}

/**
 * Закончившиеся усиления: без этого выпуск молча возвращался к прежнему. Продлённое не закончилось — о нём не пишем.
 * Отметка ставится той же транзакцией, поэтому второго сообщения не будет и после перезапуска.
 */
export async function noteEndedBoosts(client) {
  const { rows: ended } = await client.query(
    `UPDATE guild_boosts b SET end_told = TRUE FROM guilds g
      WHERE g.id = b.guild_id AND b.end_told = FALSE AND b.ends_at <= NOW()
      RETURNING b.guild_id, g.name, b.kind, b.created_at,
        EXISTS (SELECT 1 FROM guild_boosts n WHERE n.guild_id = b.guild_id AND n.kind = b.kind
                   AND n.starts_at <= b.ends_at AND n.ends_at > b.ends_at) AS goes_on`,
  );
  const saved = [];
  if (!BOOST_PARAMS.ENABLED.get()) return saved;
  for (const boost of ended.filter((b) => !b.goes_on)) {
    const { rows } = await client.query('SELECT player_id FROM guild_members WHERE guild_id = $1 AND joined_at <= $2',
      [boost.guild_id, boost.created_at]);
    saved.push(...await saveNotices(client, rows.map((row) => ({
      playerId: row.player_id, link: MINE,
      title: `Усиление ${quoted([boost.kind])} закончилось`,
      message: `Гильдия «${boost.name}». Включить снова можно за кредиты из казны.`,
    }))));
  }
  return saved;
}

let timer = null;
let running = null;

/** Раз в минуту: кончилось ли усиление, вышел ли срок запрета вернуться. */
export function startGuildMaintenance(pool) {
  const tick = () => {
    running ??= maintainGuilds(pool)
      .catch((e) => console.error('[guilds] обслуживание:', e?.message ?? e))
      .finally(() => { running = null; });
    return running;
  };
  clearInterval(timer);
  timer = setInterval(tick, 60_000);
  timer.unref();
  return tick();
}

export async function stopGuildMaintenance() {
  clearInterval(timer);
  await running;
}

export async function maintainGuilds(pool) {
  const client = await pool.connect();
  let saved = [];
  try {
    await client.query('BEGIN');
    saved = await noteEndedBoosts(client);
    await client.query('DELETE FROM guild_bans WHERE until <= NOW()');
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
  pushGuildNotices(saved);
  return saved.length;
}
