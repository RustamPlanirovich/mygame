/**
 * ПЕРСОНАЖИ В ОБЩЕМ ЧАТЕ (docs/CHARACTERS_PLAN.md, разделы 3 и 5): кому и когда ответить.
 *
 * Отвечают тому, кто обратился сам, и на вопрос, который две минуты не заметил никто из живых: разговор
 * игроков между собой важнее. Что сказать, решает ai-character.js; чего персонаж не знает, уходит
 * разработчику в «Связь» — так же, как и там.
 *
 * Очередь — сама таблица чата, без таймеров на сообщения: перезапуск сервера ничего не теряет. Каждое
 * сообщение берут один раз — отметкой в `ai_chat_replies` ДО запроса к нейросети.
 */

import { composeReply, handoffByRule } from '../ai-character.js';
import { serverNumber } from '../game-params.js';
import { stationFacts } from './index.js';
import { GOODS, goodsIn, mentions, phrase, ROSTER, say, SIGNALMAN } from './roster.js';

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
const CHAT_CHAPTER = 2;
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

/**
 * Кому пора ответить. Чистая функция.
 * @param {{ id: number, playerId: number, name: string, character: string | null, text: string, at: number,
 *   handled: boolean, replyTo: number | null, greeting: boolean, first: boolean }[]} messages по порядку;
 *   `replyTo` и `greeting` — о реплике персонажа: кому она и не приветствие ли
 * @param {{ id: string, name: string }[]} speakers включённые персонажи
 * @returns {{ playerId: number, name: string, ids: number[], text: string, speaker: string, direct: boolean, greeting: boolean }[]}
 */
export function pickDue(messages, speakers, { now, waitMs }) {
  const due = new Map();
  // Порядок — как в списке персонажей: на вопросы об игре первым отвечает Связист, новичков встречает Снабженец.
  const talkers = Object.keys(ROSTER).flatMap((id) => speakers.find((s) => s.id === id) ?? []);
  if (talkers.length === 0) return [];
  let greeted = messages.some((m) => m.greeting);
  messages.forEach((m, i) => {
    const age = now - m.at;
    if (m.character || m.handled || age > WINDOW) return;
    const take = (speaker, direct, greeting = false) => due.set(m.playerId, { ...m, speaker: speaker.id, direct, greeting });
    const question = isQuestion(m.text);

    const named = talkers.find((s) => mentions(m.text, s.name));
    const before = messages.slice(0, i).findLast((x) => x.playerId !== m.playerId);
    const partner = before?.character && m.at - before.at <= FOLLOW_UP
      && (before.replyTo === m.playerId || question || goodsIn(m.text).length > 0)
      && talkers.find((s) => s.id === before.character);
    if (named || partner) {
      if (age >= TYPING) take(named || partner, true);
      return;
    }
    const trader = traderFor(m.text, talkers);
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
  if (!order) return 'Заявки сейчас нет. Появится — увидите на бирже.';
  return `${order.type === 'buy' ? 'Беру' : 'Продаю'} ${say(order.q)} ${GOODS[resource].gen} по ${say(order.p)} ₡. Заявка на бирже.`;
}

/**
 * @param {ReturnType<typeof import('./index.js').createStations>} stations
 * @param {ReturnType<typeof import('../contact-character.js').createContactCharacter>} character запросы, лимиты и передача разработчику
 */
export function createCharacterChat(pool, stations, character) {
  async function read(now) {
    const { rows } = await pool.query(
      `SELECT g.id, g.player_id, g.player_name, g.message, g.created_at, g.chapter, u.ai_character AS character,
              EXISTS (SELECT 1 FROM ai_chat_replies r WHERE r.message_id = g.id) AS handled,
              reply.player_id AS reply_to, reply.outcome = 'greeting' AS greeting,
              NOT EXISTS (SELECT 1 FROM global_chat e WHERE e.player_id = g.player_id AND e.id < g.id)
                AND NOT EXISTS (SELECT 1 FROM ai_chat_replies r WHERE r.player_id = g.player_id) AS first
         FROM global_chat g JOIN users u ON u.id = g.player_id
         LEFT JOIN LATERAL (SELECT r.player_id, r.outcome FROM ai_chat_replies r WHERE r.reply_id = g.id LIMIT 1) reply ON TRUE
        WHERE g.created_at > $1 ORDER BY g.id DESC LIMIT 60`, [new Date(now - WINDOW - FOLLOW_UP)]);
    return rows.reverse().map((r) => ({
      id: r.id, playerId: r.player_id, name: r.player_name, character: r.character, text: r.message, chapter: r.chapter,
      at: new Date(r.created_at).getTime(), handled: r.handled, replyTo: r.reply_to, greeting: r.greeting === true, first: r.first,
    }));
  }

  /** Что сказать. null — промолчать. */
  async function compose(due, speaker, messages) {
    if (due.greeting) return { outcome: 'greeting', text: phrase(speaker.id, 'greeting', { name: speaker.name }) };
    const { trade, temper } = ROSTER[speaker.id];
    // Спросили о товаре — хозяйство решает, выставить ли его сейчас; нейросеть только расскажет.
    const want = trade && goodsIn(due.text).find((r) => trade.buys[r] || trade.sells[r]);
    if (want) await stations.step(speaker.id, { want });
    const state = trade ? await stations.overview(speaker.id) : null;
    const fallback = want ? { outcome: 'offer', text: offerLine(state, want) } : null;
    if (await character.limitReached(due.playerId)) return fallback;

    const { rows: [thread] } = await pool.query('SELECT context FROM contact_threads WHERE player_id = $1', [due.playerId]);
    const chapters = messages.filter((m) => due.ids.includes(m.id)).map((m) => m.chapter ?? 0);
    const context = { ...thread?.context, chapter: Math.max(CHAT_CHAPTER, thread?.context.chapter ?? 0, ...chapters) };
    try {
      const reply = await composeReply({
        ask: await character.createAsk(),
        name: speaker.name,
        question: due.text.slice(-2000),
        // Имена игроков провайдеру не нужны: в них часть почты.
        history: messages.filter((m) => m.id < Math.min(...due.ids)).map((m) => ({
          author: m.character ? 'character' : 'player', message: m.text,
          label: m.character ? m.name : m.playerId === due.playerId ? 'Этот игрок' : 'Другой игрок',
        })),
        context,
        remembered: await character.remembered(context.chapter),
        chat: { temper, facts: stationFacts(speaker.id, state), direct: due.direct },
      });
      if (reply.action === 'answer') return { outcome: 'answer', text: reply.text };
      // «Продам руду» сказано всем, но как раз про его товар: промолчать — упустить покупателя.
      if (reply.action === 'skip') return due.direct ? null : fallback;
      // О товаре ответит и сама заявка: ради этого разработчика не зовём.
      if (fallback && !handoffByRule(due.text)) return fallback;
      await character.takeFromChat(due.playerId, due.name, due.text, reply);
      return { outcome: 'handoff', text: CHAT_HANDOFF_TEXT };
    } catch (e) {
      console.warn('[characters] ответ в чат не получился:', e?.message ?? e);
      return fallback;
    }
  }

  async function reply(due, speakers, messages) {
    const { rows } = await pool.query(
      `INSERT INTO ai_chat_replies (message_id, player_id, character_id)
       SELECT id, $2, $3 FROM unnest($1::int[]) AS id ON CONFLICT DO NOTHING RETURNING message_id`,
      [due.ids, due.playerId, due.speaker]);
    if (rows.length === 0) return;
    const said = await compose(due, speakers.find((s) => s.id === due.speaker), messages);
    if (!said) return;
    // Говорят несколько человек — без имени не понять, кому ответ.
    const crowd = new Set(messages.filter((m) => !m.character).map((m) => m.playerId)).size > 1;
    const saved = await stations.speak(due.speaker, crowd ? `${due.name}, ${said.text[0].toLowerCase()}${said.text.slice(1)}` : said.text);
    if (!saved) return;
    await pool.query('UPDATE ai_chat_replies SET reply_id = $2, outcome = $3 WHERE message_id = ANY($1::int[])',
      [due.ids, Number(saved.id), said.outcome]);
    if (said.outcome === 'answer' || said.outcome === 'handoff') await character.count(said.outcome === 'answer' ? 'answers' : 'handoffs');
  }

  return {
    /** Один проход: ответить всем, кому пора. */
    async tick(now = Date.now()) {
      const { rows: speakers } = await pool.query('SELECT id, name FROM ai_characters WHERE enabled AND NOT removed ORDER BY id');
      if (speakers.length === 0) return;
      const messages = await read(now);
      for (const due of pickDue(messages, speakers, { now, waitMs: REPLY_WAIT.get() * 1000 })) await reply(due, speakers, messages);
    },
  };
}
