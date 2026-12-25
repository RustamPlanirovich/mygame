/**
 * ГИЛЬДИЯ ПЕРСОНАЖЕЙ (docs/CHARACTERS_PLAN.md, этап 4): её ведёт Старшая смены.
 *
 * Гильдия обычная, таблицы и усиления — те же, что у игроков; отличается только лидер. Поэтому и накрутить её
 * нельзя ничем, чего нельзя у обычной: персонажи не считаются активными участниками, не занимают мест, а их
 * взносы не дают ни опыта, ни уровня.
 *
 * ВЗНОС ПЕРСОНАЖА — доход его станции, а не деньги из сейфа биржи: в `market_vault` и журнале его нет. Потолок —
 * `character.guild_daily` за любые 24 часа на всех, поэтому сколько бы усилений ни просили, больше казна не получит.
 *
 * ПОРЯДОК ЗАМКОВ шага: биржа → строка персонажа → состав гильдии (lockGuild) → строка guilds → guild_members.
 * Последние два — как у взноса игрока: он замка состава не берёт, и обратный порядок закольцевал бы его с
 * исключением. Сделка на бирже обновляет ту же строку guilds, но замок биржи не пускает её, пока идёт шаг.
 */

import { serverNumber } from '../game-params.js';
import { BOOST_KINDS, BOOST_PARAMS, boostPrice, boostSlots, boostStrength, buyGuildBoost, currentStep, liveBoostsOf } from '../guild-boosts.js';
import { noteBoostBought, noteKicked, noteNewLeader } from '../guild-notices.js';
import { guildNameKey } from '../guild-rules.js';
import { lockGuild, replaceLeader } from '../guilds.js';
import { playerNameSql } from '../player-names.js';
import { STEP_MS } from './economy.js';
import { BOOSTS, FOREMAN, ROSTER, say } from './roster.js';

export const GUILD_DAILY = serverNumber('character.guild_daily', { default: 25_000, min: 0, max: 1_000_000_000 });
export const ABSENT_DAYS = serverNumber('character.guild_absent_days', { default: 30, min: 0, max: 365 });

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Столько имён в одном приветствии: длиннее — уже перекличка. */
const WELCOME_NAMES = 3;

/** Шесть знаков после запятой — точность казны и взносов. */
const units = (value) => Math.round(value * 1e6) / 1e6;

export const initialShift = (now) => ({ lastAt: now - STEP_MS, goal: null, gave: {}, greeted: [], greetedAt: 0 });

/** Что Старшая помнит и после удаления: вернувшись, она не внесёт второй раз за сутки и не поздоровается заново. */
export const shiftMemory = ({ gave, greeted, greetedAt, saidAt }) => ({ gave, greeted, greetedAt, saidAt });

/** На что копят: просьба игрока, иначе то, что не покупали дольше всех. null — усиления выключены. */
export function nextBoost(goal, { prices, boosts }) {
  if (!prices) return null;
  const boughtAt = (kind) => boosts.find((b) => b.kind === kind)?.boughtAt ?? 0;
  const kind = goal ?? [...BOOST_KINDS].sort((a, b) => boughtAt(a) - boughtAt(b))[0];
  return { kind, price: prices[kind] };
}

/**
 * Решение одного шага. Чистая функция.
 *
 * @param {object} previous состояние Старшей: `gave` — кто из персонажей, когда и сколько внёс; `greeted` — с кем
 *   из игроков здоровались; `goal` — усиление, о котором просили; `saidAt` — когда звала в гильдию в общем чате
 * @param {{ treasury: number, seats: number, slots: number, prices: Record<string, number> | null, active: number,
 *   boosts: { kind: string, strength: number, boughtAt: number, endsAt: number }[],
 *   characters: { id: string, playerId: number }[],
 *   players: { id: number, name: string, joinedAt: number, seenAt: number | null, gave: number }[],
 *   daily: number, absentDays: number, now: number, want?: string }} input
 *   seats — мест для живых; boosts — последняя покупка каждого вида; players — живые, по порядку вступления;
 *   want — игрок попросил это усиление; действующее просить незачем, такая просьба пропускается.
 */
export function planShift(previous, input) {
  const { now, characters, players, seats } = input;
  const state = structuredClone(previous);
  state.lastAt = Math.max(state.lastAt, now);
  const live = input.boosts.filter((b) => b.endsAt > now);
  const runs = (kind) => live.some((b) => b.kind === kind);
  // Просят то, что и так действует, — прежнюю цель не трогаем: её просил кто-то другой.
  if (input.want && !runs(input.want)) state.goal = input.want;
  const next = nextBoost(state.goal, input);

  // 1. Взносы — поровну и не чаще раза в сутки. Предел общий и считается по сумме: состав за день мог смениться.
  const gifts = [];
  const lately = (id) => (state.gave[id]?.at > now - DAY ? state.gave[id].sum : 0);
  let room = input.daily - Object.keys(state.gave).reduce((sum, id) => sum + lately(id), 0);
  let missing = next ? units(next.price - input.treasury) : 0;
  const share = Math.floor(input.daily / characters.length);
  for (const { id, playerId } of characters) {
    const amount = lately(id) > 0 ? 0 : units(Math.min(share, room, missing));
    if (amount <= 0) continue;
    gifts.push({ playerId, amount });
    state.gave[id] = { at: now, sum: amount };
    room -= amount;
    missing = units(missing - amount);
  }

  // 2. Усиление — только если есть кому: живой, который недавно заходил.
  const buy = next && missing <= 0 && input.active > 0 && live.length < input.slots && !runs(next.kind) ? next : null;

  // 3. Приветствие: каждому одно за всё время, поэтому помним номера, а не срок, — вышел и вернулся, уже знакомы.
  const strangers = players.filter((p) => !state.greeted.includes(p.id)).slice(0, WELCOME_NAMES);
  const welcome = strangers.length > 0 && now >= state.greetedAt + HOUR ? strangers.map((p) => p.name) : [];
  if (welcome.length > 0) {
    state.greeted.push(...strangers.map((p) => p.id));
    state.greetedAt = now;
  }

  // 4. Мест нет — уступает отсутствующий: сначала тот, кто ничего не внёс в казну, из равных — кого нет дольше.
  const seen = (p) => p.seenAt ?? p.joinedAt;
  const absent = players.length >= seats && input.absentDays > 0
    ? players.filter((p) => seen(p) < now - input.absentDays * DAY).sort((a, b) => (a.gave > 0) - (b.gave > 0) || seen(a) - seen(b)) : [];
  const kick = absent[0]?.id ?? null;

  // 5. Приглашение — новость, как заявка у торговцев. Отметку «сказано» ставит announce(), до тех пор она свежая:
  // в пустой игре очередь на реплику длиннее, чем живёт новость.
  if (now >= (state.saidAt ?? 0) + DAY) {
    state.news = players.length - (kick ? 1 : 0) < seats ? { kind: 'invite', at: now } : null;
  }
  return { state, gifts, buy, welcome, kick };
}

/** Всё, от чего зависит решение; `guild` — строка guilds. */
async function readShift(db, guild, now) {
  const members = await db.query(
    `SELECT m.player_id, m.joined_at, m.contribution, ${playerNameSql('u')} AS name, u.last_seen_at, u.ai_character
       FROM guild_members m JOIN users u ON u.id = m.player_id WHERE m.guild_id = $1 ORDER BY m.joined_at, m.id`, [guild.id]);
  const boosts = await db.query(
    `SELECT DISTINCT ON (kind) kind, strength::float8 AS strength, created_at, ends_at
       FROM guild_boosts WHERE guild_id = $1 ORDER BY kind, ends_at DESC`, [guild.id]);
  const players = members.rows.filter((m) => !m.ai_character).map((m) => ({
    id: m.player_id, name: m.name, joinedAt: m.joined_at.getTime(), seenAt: m.last_seen_at?.getTime() ?? null,
    gave: Number(m.contribution),
  }));
  const step = currentStep(guild.boost_step, guild.boost_bought_at, now);
  return {
    treasury: Number(guild.treasury),
    seats: guild.max_members,
    slots: boostSlots(guild.level),
    prices: BOOST_PARAMS.ENABLED.get() ? Object.fromEntries(BOOST_KINDS.map((kind) => [kind, boostPrice(kind, step)])) : null,
    boosts: boosts.rows.map((b) => ({ kind: b.kind, strength: b.strength, boughtAt: b.created_at.getTime(), endsAt: b.ends_at.getTime() })),
    characters: members.rows.filter((m) => m.ai_character).map((m) => ({ id: m.ai_character, playerId: m.player_id })),
    players,
    active: players.filter((p) => p.seenAt > now - BOOST_PARAMS.ACTIVE_DAYS.get() * DAY).length,
  };
}

async function createGuild(client, leaderId) {
  const { name, tag } = ROSTER[FOREMAN].guild;
  const { rows: others } = await client.query('SELECT name, tag FROM guilds');
  for (let n = 1; ; n += 1) {
    const [title, sign] = n === 1 ? [name, tag] : [`${name} ${n}`, `${tag}${n}`];
    if (others.some((g) => guildNameKey(g.name) === guildNameKey(title) || g.tag.toUpperCase() === sign)) continue;
    // Название могли занять в эту же секунду — тогда следующий номер.
    const { rows: [guild] } = await client.query(
      'INSERT INTO guilds (name, tag, leader_id, treasury_total, name_key) VALUES ($1, $2, $3, 0, $4) ON CONFLICT DO NOTHING RETURNING *',
      [title, sign, leaderId, guildNameKey(title)]);
    if (!guild) continue;
    await client.query("INSERT INTO guild_members (guild_id, player_id, role) VALUES ($1, $2, 'leader')", [guild.id, leaderId]);
    return guild;
  }
}

/** Состоят Старшая и включённые торговцы. Гильдию в `traders` им не пишем: её торговые бонусы — для игроков. */
async function syncCharacters(client, guildId) {
  await client.query(
    `DELETE FROM guild_members m USING users u
      WHERE m.guild_id = $1 AND u.id = m.player_id AND u.ai_character IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM ai_characters c WHERE c.player_id = m.player_id AND c.enabled)`, [guildId]);
  await client.query(
    `INSERT INTO guild_members (guild_id, player_id)
     SELECT $1, player_id FROM ai_characters WHERE enabled AND player_id IS NOT NULL AND id = ANY($2::text[])
     ON CONFLICT DO NOTHING`, [guildId, Object.keys(ROSTER).filter((id) => ROSTER[id].trade)]);
}

/**
 * Шаг Старшей внутри транзакции вызывающего: он держит замок биржи и её строку. Рассказать об этом игрокам
 * (поток событий, уведомления `notices`, чат) вызывающий должен после COMMIT.
 * @param {{ name: string, player_id: number, state: object }} row строка ai_characters
 */
export async function leadGuild(client, row, { now, want }) {
  const { rows: [found] } = await client.query('SELECT id FROM guilds WHERE leader_id = $1', [row.player_id]);
  const { id: guildId } = (found && await lockGuild(client, found.id)) ?? await createGuild(client, row.player_id);
  // Взнос игрока замка состава не берёт: без своего замка на строке казна сменилась бы между расчётом и записью.
  const { rows: [guild] } = await client.query('SELECT * FROM guilds WHERE id = $1 FOR NO KEY UPDATE', [guildId]);
  await syncCharacters(client, guildId);
  const { state, gifts, buy, welcome, kick } = planShift(row.state, {
    ...await readShift(client, guild, now), daily: GUILD_DAILY.get(), absentDays: ABSENT_DAYS.get(), now, want,
  });

  // treasury_total не трогаем: от него считается опыт гильдии.
  for (const { playerId, amount } of gifts) {
    await client.query('UPDATE guilds SET treasury = treasury + $2::numeric WHERE id = $1', [guildId, String(amount)]);
    await client.query('UPDATE guild_members SET contribution = contribution + $3::numeric WHERE guild_id = $1 AND player_id = $2',
      [guildId, playerId, String(amount)]);
  }
  const notices = [];
  if (kick) {
    const lost = await liveBoostsOf(client, guildId, kick);
    await client.query('DELETE FROM guild_members WHERE guild_id = $1 AND player_id = $2', [guildId, kick]);
    await client.query('UPDATE traders SET guild_id = NULL WHERE player_id = $1', [kick]);
    // Запрета вернуться здесь нет: место уступил отсутствующий, а не провинившийся.
    notices.push(...await noteKicked(client, guild, { playerId: kick, actorId: row.player_id, lost, absentDays: ABSENT_DAYS.get() }));
  }
  let bought = null;
  if (buy) {
    const result = await buyGuildBoost(client, {
      guild, playerId: row.player_id, kind: buy.kind, expectedPrice: buy.price,
    });
    // Отказ ничего не записал: цель остаётся, следующий шаг попробует снова.
    if (result.ok) {
      state.goal = null;
      bought = { kind: result.kind, strength: result.strength, price: Number(result.price), hours: (result.endsAt - result.startsAt) / HOUR };
      notices.push(...await noteBoostBought(client, guild, result, row.player_id));
    }
  }
  return { guildId, state, bought, welcome, kick, notices };
}

/** Старшую удаляют: персонажи выходят, гильдия с казной достаётся живому участнику, а без живых закрывается. */
export async function handOverGuild(client, leaderId) {
  const { rows: [found] } = await client.query('SELECT id, name FROM guilds WHERE leader_id = $1', [leaderId]);
  if (!found) return null;
  await lockGuild(client, found.id);
  await client.query(
    'DELETE FROM guild_members m USING users u WHERE m.guild_id = $1 AND u.id = m.player_id AND u.ai_character IS NOT NULL', [found.id]);
  const heirId = await replaceLeader(client, found.id, leaderId);
  return { id: found.id, heirId, notices: heirId ? await noteNewLeader(client, found, heirId, { gone: true }) : [] };
}

/** Гильдия для админки, приглашения и нейросети (`CharacterGuild` в src/utils/adminApi.ts). null — её нет. */
export async function describeGuild(db, leaderId, state, now) {
  const { rows: [guild] } = await db.query('SELECT * FROM guilds WHERE leader_id = $1', [leaderId]);
  if (!guild) return null;
  const shift = await readShift(db, guild, now);
  return {
    id: guild.id, name: guild.name, tag: guild.tag, level: guild.level,
    players: shift.players.length, active: shift.active, seats: shift.seats, characters: shift.characters.length,
    treasury: shift.treasury,
    next: nextBoost(state?.goal, shift),
    boosts: shift.boosts.filter((b) => b.endsAt > now).map(({ kind, strength, endsAt }) => ({ kind, strength, endsAt })),
  };
}

/**
 * Гильдия словами — единственный источник чисел о ней для нейросети. Кто из участников персонаж, здесь не сказано:
 * остальные для неё — «станции», как и она сама. «Включишь» здесь нельзя: модель повторит «включу», а обещания
 * проверка ответа не пропускает (ai-character.js).
 */
export function guildFacts(g, now) {
  if (!g) return 'Гильдии у тебя сейчас нет.';
  const free = Math.max(0, g.seats - g.players);
  const [days, slots, daily] = [BOOST_PARAMS.ACTIVE_DAYS.get(), boostSlots(g.level), GUILD_DAILY.get()];
  const about = (kind, strength) => `«${BOOSTS[kind].title}» (${BOOSTS[kind].gives(strength)})`;
  const lines = [
    `Ты ведёшь гильдию «${g.name}» [${g.tag}], её уровень — ${g.level}.`,
    `В ней ${g.players + g.characters} из ${g.seats + g.characters} участников: ты, торговцы и вступившие станции. Вступивших станций — ${g.players}, за последние ${days} дн. заходили ${g.active}. Свободных мест: ${free}.`,
    'Вступают так: раздел «Гильдия», вкладка «Найти», у нужной гильдии нажать «Вступить».',
    `В казне ${say(Math.floor(g.treasury))} ₡. Внести может каждый участник: там же, кнопка «Внести». Кредиты спишутся из его сейфа биржи и назад не возвращаются.`,
  ];
  if (daily > 0) lines.push(`Ты и торговцы вносите сами: вместе не больше ${say(daily)} ₡ в сутки, пока не хватает на следующее усиление.`);
  for (const b of g.boosts) lines.push(`Сейчас действует ${about(b.kind, b.strength)}, ещё ${Math.max(1, Math.round((b.endsAt - now) / HOUR))} ч.`);
  if (g.boosts.length === 0) lines.push('Сейчас ни одно усиление не действует.');
  if (g.next) {
    const missing = Math.ceil(g.next.price - g.treasury);
    const when = missing > 0 ? `Не хватает ${say(missing)} ₡.`
      : g.active === 0 ? `Казны хватает, усиление включится, как только в гильдии будет станция, которая заходила за последние ${days} дн.`
        : g.boosts.length >= slots || g.boosts.some((b) => b.kind === g.next.kind) ? 'Казны хватает, усиление включится, когда кончится действующее.'
          : 'Казны хватает, усиление включится в ближайшие минуты.';
    lines.push(`Копите на ${about(g.next.kind, boostStrength(g.next.kind, g.active))}: цена ${say(g.next.price)} ₡, действует ${say(BOOST_PARAMS.HOURS.get())} ч. ${when}`);
    lines.push(`Одновременно действует усилений: ${slots}. Каждое помогает всем, кто вступил до его включения.`);
    lines.push(`Участник может попросить в чате гильдии другое усиление: ${BOOST_KINDS.map((kind) => `«${BOOSTS[kind].title}»`).join(', ')}. Тогда копить будете на него.`);
  } else lines.push('Усиления гильдий сейчас отключены.');
  lines.push('Казна идёт только на усиления: кредитов из неё не получает никто. Лидерство и офицерство ты не отдаёшь, гильдию ведёшь сама.');
  return lines.join('\n');
}
