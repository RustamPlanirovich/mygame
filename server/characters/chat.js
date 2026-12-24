/**
 * ПЕРСОНАЖИ В ОБЩЕМ ЧАТЕ И В ЧАТЕ СВОЕЙ ГИЛЬДИИ (docs/CHARACTERS_PLAN.md, разделы 3 и 5): кому и когда ответить.
 *
 * Отвечают тому, кто обратился сам, и на вопрос, который две минуты не заметил никто из живых: разговор
 * игроков между собой важнее. Что сказать, решает ai-character.js; чего персонаж не знает, уходит
 * разработчику в «Связь» — так же, как и там.
 *
 * Усиление гильдии включают по просьбе только в её чате: просить может участник, а общий чат читают все. Решает и
 * платит шаг Старшей (guild.js), здесь — лишь узнать просьбу и рассказать, что вышло.
 *
 * Очередь — сама таблица чата, без таймеров на сообщения: перезапуск сервера ничего не теряет. Каждое
 * сообщение берут один раз — отметкой в `ai_chat_replies` ДО запроса к нейросети. Номера сообщений у двух чатов
 * свои и совпадают, поэтому отметка — всегда пара «канал и номер».
 */

import { composeReply, handoffByRule } from '../ai-character.js';
import { serverNumber } from '../game-params.js';
import { playerNameSql } from '../player-names.js';
import { stationFacts } from './index.js';
import { boostIn, BOOSTS, FOREMAN, GOODS, goodsIn, mentions, phrase, ROSTER, say, SIGNALMAN } from './roster.js';

export const REPLY_WAIT = serverNumber('character.reply_wait', { default: 120, min: 0, max: 3600 });

const MINUTE = 60_000;
/** Старше — уже не разговор: после простоя сервера отвечать на вчерашнее незачем. */
const WINDOW = 15 * MINUTE;
/** Столько после реплики персонажа следующая фраза игрока считается ответом ему. */
const FOLLOW_UP = 5 * MINUTE;
/** Дать дописать вторую строку: «Литейщик» — «есть сталь?». */
const TYPING = 3_000;
const GREETING_AFTER = 15_000;
/** Чат открывается со второй главы (constants/chapters.ts). */
export const CHAT_CHAPTER = 2;
/** Где спросили — так вопрос подписан в «Связи», если уходит разработчику. */
const CHANNELS = {
  global: { table: 'global_chat', from: 'Из общего чата' },
  guild: { table: 'guild_chat', from: 'Из чата гильдии' },
};
export const CHAT_HANDOFF_TEXT = 'Передаю ваше сообщение разработчику. Ответ придёт вам в «Связь».';

const isQuestion = (text) => /\?/.test(text)
  || /^(как|где|что|кто|чем|почему|зачем|сколько|когда|куда|можно ли|подскажите|помогите)(?![а-яё])/i.test(text.trim());
const WANTS = /(?<![а-яё])(куплю|купить|покупаю|нужн[аоы]?|ищу|прода[её]т|продаст|продайте|где взять)(?![а-яё])/i;
const OFFERS = /(?<![а-яё])(продам|продаю|продать|сбыть|купит|купите|кому|возьм[её]т)(?![а-яё])/i;
const LOANS = /(?<![а-яё])(за[йе]м[а-я]*|взаймы|в долг|одолж[а-я]+)(?![а-яё])/i;

/** Кому из торговцев подходит «куплю сталь» или «кому руду?»; null — такого нет. */
export function traderFor(text, speakers) {
  const found = (fits) => speakers.find(({ id }) => ROSTER[id]?.trade && fits(ROSTER[id])) ?? null;
  if (LOANS.test(text)) return found((c) => c.lends);
  const goods = goodsIn(text);
  if (goods.length === 0) return null;
  if (OFFERS.test(text)) return found((c) => goods.some((r) => c.trade.buys[r]));
  if (WANTS.test(text)) return found((c) => goods.some((r) => c.trade.sells[r]));
  return null;
}

const GUILD = /(?<![а-яё])(гильди[а-яё]*|клан(а|у|ом|е|ы)?)(?![а-яё])/i;
const JOIN = /(?<![а-яё])(возьм(и|ите|[её]т|[её]те)|прим(и|ите|ут|ете)|пустите|вступить|ищу|хочу|можно)(?![а-яё])/i;
/** «Есть гильдия?», «возьмите к себе» — это к Старшей. */
export const aboutGuild = (text) => (GUILD.test(text) ? isQuestion(text) || JOIN.test(text)
  : JOIN.test(text) && /(?<![а-яё])к (себе|вам)(?![а-яё])/i.test(text));

/*
 * Просьба включить усиление. Она тратит казну, поэтому ошибаться лучше в сторону вопроса: непонятая просьба
 * останется разговором, а вопрос, принятый за просьбу, купил бы не то.
 */
const ABOUT_BOOST = /(?<![а-яё])(что|чем|как|как(ой|ая|ое|ие)|сколько|когда|зачем|почему|кто|где|стоит ли|можно ли|самому|самим|игроку)(?![а-яё])/i;
const REFUSED = /(?<![а-яё])(не(?!\s+мог(ла|ли)?\s+бы)|без)(?![а-яё])/i;
const SWITCH_ON = /(?<![а-яё])(включ(и|ите|им|ишь|ай|айте)|запуст(и|ите|им|ишь)|активиру(й|йте|ем|ешь)|вруб(и|ите|ай|айте))(?![а-яё])/i;
const MAY_SWITCH = /(?<![а-яё])(мож(ешь|ете|но|ем)|мог(ла|ли)?\s+бы|хочу|хотим|хотелось бы|прошу|просим|давай(те)?)\s.*(?<![а-яё])(включить|запустить|активировать|врубить)(?![а-яё])/i;
const TITLE = '(общую смену|общая смена|(общий )?архив|торговую сеть|торговая сеть)';
const WISH = new RegExp(`(?<![а-яё])(давай(те)?|хочу|хотим|прошу|просим|можно|нуж(ен|на)|куп(и|ите|им)|постав(ь|ьте|им)) ((уже|теперь|лучше|тогда|сегодня|сейчас|снова|опять|ещё|пожалуйста|нам|на) ){0,3}${TITLE}(?![а-яё])`, 'i');
const WISH_AFTER = new RegExp(`(?<![а-яё])${TITLE} (давай(те)?|хочу|хотим|нуж(ен|на)|пожалуйста|плиз)(?![а-яё])`, 'i');

/** Какое усиление просят включить; null — не просят. Просьб несколько — действует последняя. */
export function boostRequest(text) {
  return (text.match(/[^.!?\n]+[.!?]*/g) ?? []).map((sentence) => {
    if (ABOUT_BOOST.test(sentence) || (sentence.includes('?') && /(?<![а-яё])нуж(ен|на)(?![а-яё])/i.test(sentence))) return null;
    // «Не архив, а общую смену»: от чего отказались, того не просили.
    const wanted = sentence.split(',').map((part) => {
      const at = part.search(REFUSED);
      return at < 0 ? part : boostIn(part.slice(0, at)) ? '' : part.slice(0, at);
    }).join(' ').replace(/(?<![а-яё])а(?![а-яё])/gi, ' ').replace(/\s+/g, ' ');
    return [SWITCH_ON, MAY_SWITCH, WISH, WISH_AFTER].some((way) => way.test(wanted)) ? boostIn(wanted) : null;
  }).findLast(Boolean) ?? null;
}

/**
 * Кому пора ответить. Чистая функция.
 * @param {{ id: number, playerId: number, name: string, character: string | null, text: string, at: number,
 *   handled: boolean, replyTo: number | null, greeting: boolean, first: boolean }[]} messages по порядку;
 *   `replyTo` и `greeting` — о реплике персонажа: кому она и не приветствие ли
 * @param {{ id: string, name: string }[]} speakers включённые персонажи; в чате гильдии — те, кто в ней состоит
 * @param {{ now: number, waitMs: number, guild?: boolean }} options `guild` — это чат гильдии
 * @returns {{ playerId: number, name: string, ids: number[], text: string, speaker: string, direct: boolean, greeting: boolean }[]}
 */
export function pickDue(messages, speakers, { now, waitMs, guild = false }) {
  const due = new Map();
  // Порядок — как в списке персонажей: на вопросы об игре первым отвечает Связист, новичков встречает Снабженец.
  // В гильдии первая — Старшая: это её дом.
  const order = guild ? [FOREMAN, ...Object.keys(ROSTER).filter((id) => id !== FOREMAN)] : Object.keys(ROSTER);
  const talkers = order.flatMap((id) => speakers.find((s) => s.id === id) ?? []);
  if (talkers.length === 0) return [];
  const foreman = talkers.find((s) => s.id === FOREMAN);
  let greeted = messages.some((m) => m.greeting);
  messages.forEach((m, i) => {
    const age = now - m.at;
    if (m.character || m.handled || age > WINDOW) return;
    const take = (speaker, direct, greeting = false) => due.set(m.playerId, { ...m, speaker: speaker.id, direct, greeting });
    const question = isQuestion(m.text);
    // Включает усиления только Старшая, к кому бы ни обратились. О гильдии в общем чате тоже говорит она.
    const request = guild && foreman && boostRequest(m.text) !== null;
    const hers = foreman && (request || (!guild && aboutGuild(m.text)));

    const named = talkers.find((s) => mentions(m.text, s.name));
    const before = messages.slice(0, i).findLast((x) => x.playerId !== m.playerId);
    const partner = before?.character && m.at - before.at <= FOLLOW_UP
      && (before.replyTo === m.playerId || question || request || goodsIn(m.text).length > 0)
      && talkers.find((s) => s.id === before.character);
    if (named || partner) {
      if (age >= TYPING) take(request ? foreman : named || (hers ? foreman : partner), true);
      return;
    }
    const trader = hers ? foreman : traderFor(m.text, talkers);
    const alone = !messages.slice(i + 1).some((x) => !x.character && x.playerId !== m.playerId);
    if ((question || trader) && alone && waitMs > 0) {
      if (age >= waitMs && !due.get(m.playerId)?.direct) take(trader ?? talkers[0], false);
      return;
    }
    // Приветствие — одно на всех за раз и только молчащему чату: две одинаковые фразы подряд выдают машину.
    if (m.first && alone && !greeted && age >= GREETING_AFTER && !due.has(m.playerId)) {
      greeted = true;
      take(talkers.find((s) => s.id !== SIGNALMAN) ?? talkers[0], false, true);
    }
  });
  return [...due.values()].map((m) => {
    // Всё, что игрок написал подряд, — одно обращение: «привет», «Литейщик», «сталь есть?».
    const together = m.greeting ? [m] : messages.filter((x) => x.playerId === m.playerId && !x.handled && Math.abs(x.at - m.at) <= 2 * MINUTE);
    return { playerId: m.playerId, name: m.name, ids: together.map((x) => x.id), text: together.map((x) => x.text).join('\n'),
      speaker: m.speaker, direct: m.direct, greeting: m.greeting };
  });
}

/** Ответ о товаре без нейросети: провайдер молчит или лимит вышел, а заявка настоящая. */
export function offerLine(state, resource) {
  const order = state?.orders.find((o) => o.resource === resource);
  if (!order) return 'Заявки сейчас нет. Появится — увидите на «Рынке», вкладка «Игроки».';
  return `${order.type === 'buy' ? 'Беру' : 'Продаю'} ${say(order.q)} ${GOODS[resource].gen} по ${say(order.p)} ₡. Заявка: «Рынок», «Игроки».`;
}

/** Ответ на просьбу об усилении без нейросети — по настоящей казне. `guild` — CharacterGuild, свежая. */
export function boostLine(guild, kind, now = Date.now()) {
  const live = (guild?.boosts ?? []).filter((b) => b.endsAt > now);
  const left = (b) => `ещё ${Math.max(1, Math.round((b.endsAt - now) / (60 * MINUTE)))} ч`;
  const title = `«${BOOSTS[kind].title}»`;
  const mine = live.find((b) => b.kind === kind);
  if (mine) return `Включила усиление ${title}, действует ${left(mine)}.`;
  const next = guild?.next;
  if (!next) return 'Усиления гильдии сейчас выключены.';
  if (next.kind !== kind) return `Сейчас коплю на усиление «${BOOSTS[next.kind].title}».`;
  const lack = Math.ceil(next.price - guild.treasury);
  if (lack > 0) return `Коплю на усиление ${title}: в казне ${say(Math.floor(guild.treasury))} ₡, не хватает ${say(lack)} ₡.`;
  return `На усиление ${title} казны хватает, оно следующее.${live[0] ? ` Пока действует «${BOOSTS[live[0].kind].title}», ${left(live[0])}.` : ''}`;
}

/** Каким персонаж входит в чат: для composeReply — отсюда, из «Спросить для пробы» и из экзамена (tools/ai-eval). */
export function chatRole(id, state, { direct, guild = false }) {
  const { temper, guild: leads } = ROSTER[id];
  const boosts = leads ? (state?.guild?.boosts ?? []).filter((b) => b.endsAt > Date.now()).map((b) => b.kind) : null;
  return { temper, facts: stationFacts(id, state), direct, guild, boosts };
}

/**
 * @param {ReturnType<typeof import('./index.js').createStations>} stations
 * @param {ReturnType<typeof import('../contact-character.js').createContactCharacter>} character запросы, лимиты и передача разработчику
 */
export function createCharacterChat(pool, stations, character) {
  /** Последний разговор комнаты. Кто из гильдии уже вышел, тому не отвечают: ответа он не увидит, а просьба — не участника. */
  async function read({ channel, guildId = null }, now) {
    const guild = channel === 'guild';
    const { rows } = await pool.query(
      `SELECT g.id, g.player_id, ${playerNameSql('u')} AS player_name, g.message, g.created_at, g.chapter, u.ai_character AS character,
              EXISTS (SELECT 1 FROM ai_chat_replies r WHERE r.channel = $2 AND r.message_id = g.id)
                ${guild ? 'OR NOT EXISTS (SELECT 1 FROM guild_members m WHERE m.guild_id = g.guild_id AND m.player_id = g.player_id)' : ''} AS handled,
              reply.player_id AS reply_to, reply.outcome = 'greeting' AS greeting,
              ${guild ? 'FALSE' : `NOT EXISTS (SELECT 1 FROM global_chat e WHERE e.player_id = g.player_id AND e.id < g.id)
                AND NOT EXISTS (SELECT 1 FROM ai_chat_replies r WHERE r.player_id = g.player_id)`} AS first
         FROM ${CHANNELS[channel].table} g JOIN users u ON u.id = g.player_id
         LEFT JOIN LATERAL (SELECT r.player_id, r.outcome FROM ai_chat_replies r WHERE r.channel = $2 AND r.reply_id = g.id LIMIT 1) reply ON TRUE
        WHERE g.created_at > $1 ${guild ? 'AND g.guild_id = $3' : ''} ORDER BY g.id DESC LIMIT 60`,
      [new Date(now - WINDOW - FOLLOW_UP), channel, ...(guild ? [guildId] : [])]);
    return rows.reverse().map((r) => ({
      id: r.id, playerId: r.player_id, name: r.player_name, character: r.character, text: r.message, chapter: r.chapter,
      at: new Date(r.created_at).getTime(), handled: r.handled, replyTo: r.reply_to, greeting: r.greeting === true, first: r.first,
    }));
  }

  /** Шаг мог сам объявить об усилении: это и есть ответ, а второе такое же сообщение следом выдало бы машину. */
  async function announced(guildId, id, kind, after) {
    const { rows } = await pool.query(
      `SELECT g.id FROM guild_chat g JOIN ai_characters c ON c.player_id = g.player_id
        WHERE g.guild_id = $1 AND c.id = $2 AND g.id > $3 AND strpos(g.message, $4) > 0 ORDER BY g.id DESC LIMIT 1`,
      [guildId, id, after, BOOSTS[kind].title]);
    return rows[0]?.id ?? null;
  }

  /** Что сказать. null — промолчать; `saidId` — уже сказано этим сообщением. */
  async function compose(due, speaker, messages, { channel, guildId }) {
    if (due.greeting) return { outcome: 'greeting', text: phrase(speaker.id, 'greeting', { name: speaker.name }) };
    const { trade, guild: leads } = ROSTER[speaker.id];
    // Спросили о товаре — хозяйство решает, выставить ли его сейчас; нейросеть только расскажет. Так же и усиление.
    const want = trade && goodsIn(due.text).find((r) => trade.buys[r] || trade.sells[r]);
    const boost = leads && guildId ? boostRequest(due.text) : null;
    if (want || boost) await stations.step(speaker.id, { want: want || boost });
    const saidId = boost && await announced(guildId, speaker.id, boost, messages.at(-1).id);
    if (saidId) return { outcome: 'boost', saidId };
    const state = trade || leads ? await stations.overview(speaker.id) : null;
    const fallback = want ? { outcome: 'offer', text: offerLine(state, want) }
      : boost ? { outcome: 'boost', text: boostLine(state?.guild, boost) } : null;
    if (await character.limitReached(due.playerId)) return fallback;

    const { rows: [thread] } = await pool.query('SELECT context FROM contact_threads WHERE player_id = $1', [due.playerId]);
    const chapters = messages.filter((m) => due.ids.includes(m.id)).map((m) => m.chapter ?? 0);
    const context = { ...thread?.context, chapter: Math.max(CHAT_CHAPTER, thread?.context.chapter ?? 0, ...chapters) };
    try {
      const reply = await composeReply({
        ask: await character.createAsk(),
        name: speaker.name,
        question: due.text.slice(-2000),
        // Имена игроков провайдеру не нужны: он чужая служба, а ответу они ничего не дают.
        history: messages.filter((m) => m.id < Math.min(...due.ids)).map((m) => ({
          author: m.character ? 'character' : 'player', message: m.text,
          label: m.character ? m.name : m.playerId === due.playerId ? 'Этот игрок' : 'Другой игрок',
        })),
        context,
        remembered: await character.remembered(context.chapter),
        chat: chatRole(speaker.id, state, { direct: due.direct, guild: Boolean(guildId) }),
      });
      if (reply.action === 'answer') return { outcome: 'answer', text: reply.text };
      // «Продам руду» сказано всем, но как раз про его товар: промолчать — упустить покупателя. Просьбу — тем более.
      if (reply.action === 'skip') return due.direct && !boost ? null : fallback;
      // О товаре ответит и сама заявка, об усилении — казна: ради этого разработчика не зовём.
      if (fallback && !handoffByRule(due.text)) return fallback;
      await character.takeFromChat(due.playerId, due.name, `${CHANNELS[channel].from}: ${due.text}`, reply);
      return { outcome: 'handoff', text: CHAT_HANDOFF_TEXT };
    } catch (e) {
      console.warn('[characters] ответ в чат не получился:', e?.message ?? e);
      return fallback;
    }
  }

  async function reply(due, room, messages) {
    const { rows } = await pool.query(
      `INSERT INTO ai_chat_replies (channel, message_id, player_id, character_id)
       SELECT $4, id, $2, $3 FROM unnest($1::int[]) AS id ON CONFLICT DO NOTHING RETURNING message_id`,
      [due.ids, due.playerId, due.speaker, room.channel]);
    if (rows.length === 0) return;
    const said = await compose(due, room.speakers.find((s) => s.id === due.speaker), messages, room);
    if (!said) return;
    let replyId = said.saidId;
    if (!replyId) {
      // Говорят несколько человек — без имени не понять, кому ответ.
      const crowd = new Set(messages.filter((m) => !m.character).map((m) => m.playerId)).size > 1;
      const text = crowd ? `${due.name}, ${said.text[0].toLowerCase()}${said.text.slice(1)}` : said.text;
      const saved = await stations.speak(due.speaker, text, { guildId: room.guildId });
      if (!saved) return;
      replyId = Number(saved.id);
    }
    await pool.query('UPDATE ai_chat_replies SET reply_id = $2, outcome = $3 WHERE channel = $4 AND message_id = ANY($1::int[])',
      [due.ids, replyId, said.outcome, room.channel]);
    if (said.outcome === 'answer' || said.outcome === 'handoff') await character.count(said.outcome === 'answer' ? 'answers' : 'handoffs');
  }

  return {
    /** Один проход по обоим чатам: ответить всем, кому пора. Сбой на одном сообщении остальным не мешает. */
    async tick(now = Date.now()) {
      const { rows: speakers } = await pool.query('SELECT id, name FROM ai_characters WHERE enabled AND NOT removed ORDER BY id');
      if (speakers.length === 0) return;
      const own = await stations.guildOf();
      const rooms = [{ channel: 'global', speakers }];
      if (own) rooms.push({ channel: 'guild', guildId: own.id, speakers: speakers.filter((s) => own.characters.includes(s.id)) });
      for (const room of rooms) {
        const messages = await read(room, now);
        for (const due of pickDue(messages, room.speakers, { now, waitMs: REPLY_WAIT.get() * 1000, guild: room.channel === 'guild' })) {
          await reply(due, room, messages).catch((e) => console.error('[characters] ответ в чат:', e?.message ?? e));
        }
      }
    },
  };
}
