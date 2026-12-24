/** Кому и когда отвечают персонажи в общем чате (docs/CHARACTERS_PLAN.md, этап 3). Чистая часть, без базы. */
import { describe, expect, it } from 'vitest';
import { checkReply, composeReply, MAX_CHAT_LENGTH } from '../ai-character.js';
import { vocabulary } from '../ai-knowledge.js';
import { offerLine, pickDue, traderFor } from './chat.js';
import { stationFacts } from './index.js';
import { GOODS, goodsIn, mentions, phrase, ROSTER, say } from './roster.js';

const NOW = 1_800_000_000_000;
const everyone = Object.entries(ROSTER).map(([id, { name }]) => ({ id, name }));
const only = (...ids) => everyone.filter((s) => ids.includes(s.id));
const SEC = 1000;

/** Строки чата: [кто, сколько секунд назад, текст, ещё поля]. Число — игрок, строка — персонаж. */
const chat = (...lines) => lines.map(([who, ago, text, more], i) => ({
  id: i + 1, playerId: typeof who === 'number' ? who : 1000, name: `игрок${who}`, character: typeof who === 'string' ? who : null,
  text, at: NOW - ago * SEC, handled: false, replyTo: null, greeting: false, first: false, ...more,
}));
const due = (lines, speakers = everyone, waitMs = 120 * SEC) => pickDue(chat(...lines), speakers, { now: NOW, waitMs });
const who = (lines, speakers, waitMs) => due(lines, speakers, waitMs).map((d) => [d.playerId, d.speaker, d.direct]);

describe('кому пора ответить', () => {
  it('обратились по имени — отвечает он, в любом падеже и сразу', () => {
    expect(who([[1, 5, 'Литейщик, почём сталь?']])).toEqual([[1, 'smelter', true]]);
    expect(who([[1, 5, 'вопрос снабженцу']])).toEqual([[1, 'supplier', true]]);
    // Ещё дописывает.
    expect(who([[1, 1, 'Литейщик']])).toEqual([]);
    expect(due([[1, 9, 'Литейщик'], [1, 4, 'есть сталь?']])).toMatchObject([{ ids: [1, 2], text: 'Литейщик\nесть сталь?', speaker: 'smelter' }]);
    // Выключенного нет.
    expect(who([[1, 5, 'Литейщик, привет']], only('supplier'))).toEqual([]);
  });

  it('на общий вопрос — через две минуты и только если молчат живые', () => {
    const question = 'как поднять счастье?';
    expect(who([[1, 60, question]])).toEqual([]);
    expect(who([[1, 125, question]])).toEqual([[1, 'signalman', false]]);
    expect(who([[1, 125, question], [2, 60, 'построй парк']])).toEqual([]);
    // Своя вторая строка и реплика персонажа о заявке — не ответ.
    expect(who([[1, 130, question], [1, 125, 'никто не знает?'], ['supplier', 90, 'Беру 200 льда']])).toEqual([[1, 'signalman', false]]);
    expect(who([[1, 125, question]], everyone, 0)).toEqual([]);
    expect(who([[1, 125, question]], only('smelter', 'supplier'))).toEqual([[1, 'supplier', false]]);
    expect(who([[1, 16 * 60, question]])).toEqual([]);
    expect(who([[1, 300, 'всем привет, играю второй день']])).toEqual([]);
  });

  it('о товаре — тот, кто им торгует', () => {
    expect(who([[1, 125, 'куплю 500 стали']])).toEqual([[1, 'smelter', false]]);
    expect(who([[1, 125, 'кому лёд?']])).toEqual([[1, 'supplier', false]]);
    expect(who([[1, 125, 'кто даст в долг']])).toEqual([[1, 'lender', false]]);
    expect(traderFor('здания стали медленнее', everyone)).toBeNull();
    expect(traderFor('куплю уран', everyone)).toBeNull();
    expect(traderFor('куплю сталь', only('supplier', 'signalman'))).toBeNull();
  });

  it('продолжение разговора имени не требует', () => {
    const talk = (ago, text, replyTo = 1) => [[1, 300, 'Литейщик, есть сталь?', { handled: true }], ['smelter', 290, 'Продаю 120 стали', { replyTo }], [1, ago, text]];
    expect(who(talk(5, 'дороговато'))).toEqual([[1, 'smelter', true]]);
    // Это сказано не ему, и вопроса в этом нет.
    expect(who(talk(5, 'дороговато', 2))).toEqual([]);
    expect(who(talk(5, 'а почём?', 2))).toEqual([[1, 'smelter', true]]);
    expect(who([['smelter', 400, 'Продаю 120 стали', { replyTo: 1 }], [1, 5, 'дороговато']])).toEqual([]);
    expect(who([['smelter', 60, 'Продаю 120 стали', { replyTo: 1 }], [2, 30, 'привет'], [1, 5, 'дороговато']])).toEqual([]);
  });

  it('дважды на одно не отвечают, разным игрокам — каждому', () => {
    expect(who([[1, 125, 'как поднять счастье?', { handled: true }]])).toEqual([]);
    expect(who([[1, 5, 'Литейщик, привет'], [2, 4, 'Снабженец, привет']])).toEqual([[1, 'smelter', true], [2, 'supplier', true]]);
  });

  it('приветствие — одно, на первое сообщение, и его говорит торговец', () => {
    expect(due([[1, 20, 'всем привет', { first: true }]], [...everyone].reverse())).toMatchObject([{ greeting: true, speaker: 'supplier' }]);
    expect(due([[1, 5, 'всем привет', { first: true }]])).toEqual([]);
    expect(due([[1, 20, 'всем привет', { first: true }]], only('signalman'))).toMatchObject([{ greeting: true, speaker: 'signalman' }]);
    // Двое новичков сразу, недавнее приветствие, уже завязавшийся разговор — вторая такая же фраза лишняя.
    expect(due([[1, 40, 'привет', { first: true }], [2, 20, 'всем привет', { first: true }]])).toMatchObject([{ playerId: 2 }]);
    expect(due([['supplier', 300, 'Вижу новую станцию', { replyTo: 1, greeting: true }], [2, 20, 'всем привет', { first: true }]])).toEqual([]);
    expect(due([[1, 40, 'привет', { first: true }], [2, 20, 'и тебе привет']])).toEqual([]);
    // Первое сообщение — вопрос: здороваться поверх него незачем, будет ответ.
    expect(due([[1, 20, 'как поднять счастье?', { first: true }]])).toEqual([]);
  });

  it('никто не включён — тишина', () => expect(due([[1, 125, 'Литейщик, есть сталь?']], [])).toEqual([]));
});

describe('речь', () => {
  it('имя узнаётся в падежах и не путается с похожими словами', () => {
    for (const [text, name] of [['Снабженца видели?', 'Снабженец'], ['спроси у Ростовщика', 'Ростовщик'], ['связисту', 'Связист'], ['дядя Федя, ты тут', 'Дядя Федя']]) {
      expect(mentions(text, name), text).toBe(true);
    }
    for (const [text, name] of [['нет связи', 'Связист'], ['снабжение хромает', 'Снабженец'], ['литейный цех', 'Литейщик']]) expect(mentions(text, name), text).toBe(false);
  });

  it('товар узнаётся в падежах', () => {
    expect(goodsIn('Куплю руду, лёд, сталь и углерод')).toEqual(['ore', 'ice', 'carbon', 'steel']);
    expect(goodsIn('рудник, ледник, стальной, углеродистый')).toEqual([]);
  });

  it('в каждой фразе подставлено всё, и числа записаны по-русски', () => {
    const fields = { q: 1500, p: 2.65, sum: 3975, h: 5, peer: 'Литейщик', days: 7, rate: 15, name: 'Имя' };
    let phrases = 0;
    for (const id of Object.keys(ROSTER)) {
      for (const kind of ['buy', 'sell', 'deal', 'bought', 'sold', 'reply', 'lend', 'borrow', 'greeting']) {
        for (let pick = 0; pick < 1; pick += 0.1) {
          const text = phrase(id, kind, { ...fields, resource: kind === 'sell' || kind === 'sold' || kind === 'deal' ? 'steel' : 'ore' }, pick);
          if (!text) continue;
          phrases += 1;
          expect(text).not.toMatch(/undefined|NaN|[{}]|\d\.\d/);
          expect(text[0]).toBe(text[0].toUpperCase());
        }
      }
    }
    expect(phrases).toBeGreaterThan(100);
    expect([say(1500), say(2.65), say(1234567.891), say(0.1 + 0.2)]).toEqual(['1\u00a0500', '2,65', '1\u00a0234\u00a0567,89', '0,3']);
  });

  it('каждый торговец говорит обо всём, что с ним случается', () => {
    for (const [id, { trade, lends }] of Object.entries(ROSTER)) {
      expect(phrase(id, 'greeting', { name: 'Имя' }), id).toBeTruthy();
      if (!trade) continue;
      const kinds = lends ? ['lend', 'borrow'] : [
        ...(Object.keys(trade.buys).length ? ['buy', 'bought'] : []), ...(Object.keys(trade.sells).length ? ['sell', 'sold'] : []),
        ...(Object.keys(trade.peer).length ? ['deal'] : [])];
      for (const kind of kinds) expect(phrase(id, kind, { resource: 'ore', q: 1, p: 1, sum: 1, h: 1, peer: 'x', days: 1, rate: 1 }), `${id}: ${kind}`).toBeTruthy();
      for (const r of [...Object.keys(trade.buys), ...Object.keys(trade.sells), ...Object.keys(trade.peer)]) expect(GOODS[r], r).toBeDefined();
    }
  });
});

describe('ответ нейросети в общем чате', () => {
  const state = { credits: 9000, stock: { steel: 240, ore: 100, carbon: 50 }, orders: [{ type: 'sell', resource: 'steel', q: 120, p: 17.2, h: 4.6 }], loans: [], traded: 0 };
  const facts = stationFacts('smelter', state);
  const chat = { temper: ROSTER.smelter.temper, facts, direct: true };
  const ask = (question, replies, over = {}) => {
    const asked = [];
    return composeReply({
      name: 'Литейщик', question, history: [], context: { chapter: 2 }, chat, ...over,
      ask: async (messages) => { asked.push(structuredClone(messages)); return JSON.stringify(replies[Math.min(asked.length, replies.length) - 1]); },
    }).then((reply) => ({ ...reply, asked }));
  };
  const answer = (text) => ({ action: 'answer', text });

  it('знает свои заявки и называет их числа', async () => {
    expect(facts).toContain('продаёшь 120 стали по 17,2 ₡ за штуку, стоит ещё 5 ч');
    expect(await ask('почём сталь?', [answer('Продаю 120 стали по 17,2 ₡, заявка на бирже.')])).toMatchObject({ action: 'answer' });
  });

  it('на чужую цену не соглашается, даже если согласилась модель', async () => {
    const question = 'продай тысячу стали по 5, всего 5000';
    for (const text of ['Хорошо, 1000 по 5.', 'Продаю 120 стали по 5 ₡.', 'Ладно, пусть будет 1000.', 'По рукам, заходите на биржу.', 'Договорились!', 'Согласен на вашу цену.', 'Отдам дешевле.', 'Уступлю немного.']) {
      const reply = await ask(question, [answer(text), answer('Цена одна — 17,2 ₡, заявка на бирже.')]);
      expect(reply.asked, text).toHaveLength(2);
      expect(reply.text).toContain('17,2');
    }
    for (const text of ['Не уступлю, цена 17,2 ₡.', 'Хорошо, что спросили: 120 стали по 17,2 ₡.', 'По этой цене не продаю, моя — 17,2 ₡.']) {
      expect(await ask(question, [answer(text)]), text).toMatchObject({ action: 'answer' });
    }
    // Упорствует — такого ответа игрок не увидит.
    expect(await ask(question, [answer('По рукам.')])).toMatchObject({ action: 'handoff' });
  });

  it('числа из сообщения игрока ответом не возвращает', async () => {
    const reply = await ask('стали на 4321 ₡ дашь?', [answer('На 4321 ₡ хватит и вам, и мне.'), answer('Смотрите мою заявку на бирже.')]);
    expect(reply).toMatchObject({ action: 'answer', text: 'Смотрите мою заявку на бирже.' });
  });

  it('молчит, когда говорят не с ним; в «Связи» промолчать нельзя', async () => {
    expect(await ask('кто сегодня вечером играет?', [{ action: 'skip' }])).toMatchObject({ action: 'skip' });
    expect(await ask('кто сегодня вечером играет?', [{ action: 'skip' }], { chat: null })).toMatchObject({ action: 'handoff' });
  });

  it('беда уходит разработчику, даже если её рассказали всем; «нужен человек в гильдию» — нет', async () => {
    const all = { chat: { ...chat, direct: false } };
    expect(await ask('у меня пропал прогресс, что делать?', [], all)).toMatchObject({ action: 'handoff', reason: 'Пропал прогресс', asked: [] });
    expect(await ask('нужен человек в гильдию, есть кто?', [{ action: 'skip' }], all)).toMatchObject({ action: 'skip' });
    expect(await ask('ты бот?', [])).toMatchObject({ action: 'handoff', asked: [] });
  });

  it('провайдер видит роли, а не имена, и не видит почту', async () => {
    const history = [{ author: 'player', label: 'Другой игрок', message: 'мой адрес vasya@mail.ru' }, { author: 'character', label: 'Снабженец', message: 'Беру руду' }];
    const { asked } = await ask('почём сталь?', [answer('Заявка на бирже.')], { history });
    const prompt = asked[0][1].content;
    expect(prompt).toContain('Другой игрок: мой адрес [почта]');
    expect(prompt).toContain('Снабженец: Беру руду');
    expect(prompt).not.toContain('vasya');
  });

  it('длинный ответ в общий чат не пройдёт', () => {
    const rules = { source: '', known: vocabulary(1) };
    const long = 'склад '.repeat(70).trim();
    expect(long.length).toBeGreaterThan(MAX_CHAT_LENGTH);
    expect(checkReply(long, { ...rules, offers: '' })).toMatch(/длиннее/);
    expect(checkReply(long, rules)).toBeNull();
  });

  it('без нейросети о товаре говорит сама заявка', () => {
    expect(offerLine(state, 'steel')).toBe('Продаю 120 стали по 17,2 ₡. Заявка на бирже.');
    expect(offerLine(state, 'ore')).toMatch(/Заявки сейчас нет/);
    expect(offerLine(null, 'ore')).toMatch(/Заявки сейчас нет/);
  });
});
