/**
 * ПОИСК ПО ЗНАНИЯМ ПЕРСОНАЖА (docs/CHARACTERS_PLAN.md, раздел 5).
 *
 * Сами знания — ai-knowledge.json: справка, здания, технологии и шаги сценария (`npm run gen:knowledge`).
 * Вся справка в запрос не помещается и стоила бы дороже ответа, поэтому к вопросу берём несколько
 * подходящих кусков. Знания будущих глав не попадают ни в поиск, ни в словарь: их нельзя раскрыть.
 */

import { readFileSync } from 'node:fs';

export const KNOWLEDGE = JSON.parse(readFileSync(new URL('./ai-knowledge.json', import.meta.url), 'utf8'));

const ENDING = /(?:иями|ями|ами|иях|иям|ием|ией|его|ого|ему|ому|ыми|ими|ться|тся|ия|ии|ию|ий|ие|ах|ях|ов|ев|ей|ой|ый|ая|яя|ое|ее|ые|ую|юю|ом|ем|ам|ям|ть|а|я|о|е|ы|и|у|ю|ь|й)$/;
const STOP = new Set(('и в во на с со к ко по за из у о об от до для не ни но а же ли бы то это как что где когда почему зачем какой какая какие '
  + 'мне меня мой моя мои я вы вас ваш он она они его ее их есть быть был была можно нужно надо ещё еще уже или если тут там так все всё очень просто '
  + 'чего чем этого взять получить найти достать нужен нужна нужны подскажите пожалуйста привет здравствуйте добрый день вечер').split(' ').map((w) => w.replace(/ё/g, 'е')));

/** Слово без окончания: «складов», «склады» и «складу» — одно и то же. */
export function stem(word) {
  const cut = word.replace(ENDING, '');
  return cut.length >= 3 ? cut : word;
}

export const words = (text) => (String(text).toLowerCase().replace(/ё/g, 'е').match(/[a-zа-я]+|\d+|[₡⚡🔬👑💎✨]/gu) ?? []);
export const stems = (text) => words(text).filter((w) => !STOP.has(w)).map(stem);

/** Как говорят игроки → как это названо в игре. */
const SYNONYMS = Object.entries({
  железо: 'руда', металл: 'сталь', электричество: 'энергия', ток: 'энергия', свет: 'энергия', деньги: 'кредиты', монеты: 'кредиты',
  бабки: 'кредиты', завод: 'плавильня переработка', шахта: 'майнер добыча', бур: 'майнер', вода: 'лед', хранилище: 'склад', наука: 'исследования',
  изучить: 'исследования', технология: 'исследования', враги: 'волна оборона', атака: 'волна оборона', атакуют: 'волна оборона', защита: 'оборона турель щит',
  пушка: 'турель', башня: 'турель', улучшить: 'уровень улучшение', апгрейд: 'уровень улучшение', прокачать: 'уровень улучшение', удалить: 'снос', сломать: 'снос',
  разрушить: 'снос', снести: 'снос', пустая: 'истощение', кончилась: 'истощение', закончилась: 'истощение', работает: 'производство стоять энергосеть', простаивает: 'производство стоять', продать: 'торговец рынок',
  нуле: 'хватает дефицит', ноль: 'хватает дефицит', минус: 'хватает дефицит', нехватка: 'хватает дефицит', значок: 'символ обозначения', символ: 'обозначения', иконка: 'символ обозначения', комиссия: 'биржа', клан: 'гильдия',
  продавать: 'торговец рынок', купить: 'торговец рынок', сбросить: 'престиж', перезапуск: 'престиж', выйти: 'офлайн', сохранить: 'сохранение', сохраняется: 'сохранение',
}).map(([said, means]) => [stem(said), stems(means)]);
const synonyms = new Map(SYNONYMS);

const index = (chunk) => {
  const count = new Map();
  const add = (list, weight) => { for (const s of list) count.set(s, (count.get(s) ?? 0) + weight); };
  add(stems(chunk.title), 3);
  add(stems(chunk.text), 1);
  const length = [...count.values()].reduce((a, b) => a + b, 0);
  // Как об этом спрашивают игроки: ищем по этим словам, но в ответ они не идут и кусок длиннее не делают.
  add(stems(chunk.asks ?? ''), 2);
  return { ...chunk, count, length };
};
const BASE = KNOWLEDGE.chunks.map(index);

/** Все слова, которые игрок такой главы может увидеть в игре. */
export function vocabulary(prestige, extra = []) {
  const known = new Set();
  for (const chunk of BASE) if (chunk.prestige <= prestige) for (const s of chunk.count.keys()) known.add(s);
  for (const step of Object.values(KNOWLEDGE.steps)) for (const s of stems(`${step.title} ${step.action} ${step.why} ${step.where}`)) known.add(s);
  for (const text of extra) for (const s of stems(text)) known.add(s);
  return known;
}

/**
 * Куски, отвечающие на вопрос, — BM25. `background` — предыдущая реплика игрока: «а сколько он стоит?»
 * без неё ни на что не похоже. `extra` — запомненные ответы разработчика, они важнее справки.
 */
export function searchKnowledge(question, { prestige = 0, background = '', extra = [], maxChars = 7000 } = {}) {
  const query = new Map();
  const want = (list, weight) => { for (const s of list) query.set(s, Math.max(query.get(s) ?? 0, weight)); };
  const expand = (text, weight) => {
    const list = stems(text);
    want(list, weight);
    for (const s of list) want(synonyms.get(s) ?? [], weight * 0.7);
  };
  expand(background, 0.3);
  expand(question, 1);

  const pool = [...BASE.filter((c) => c.prestige <= prestige), ...extra.map((c) => ({ ...index(c), boost: 1.6 }))];
  const average = pool.reduce((sum, c) => sum + c.length, 0) / pool.length;
  const found = [];
  for (const chunk of pool) {
    let score = 0;
    for (const [s, weight] of query) {
      const n = chunk.count.get(s);
      if (!n) continue;
      const containing = pool.reduce((sum, c) => sum + (c.count.has(s) ? 1 : 0), 0);
      const rarity = Math.log(1 + (pool.length - containing + 0.5) / (containing + 0.5));
      score += weight * rarity * ((n * 2.2) / (n + 1.2 * (0.5 + 0.5 * (chunk.length / average))));
    }
    if (score > 0) found.push({ title: chunk.title, text: chunk.text, score: score * (chunk.boost ?? 1) });
  }
  found.sort((a, b) => b.score - a.score);

  const result = [];
  let size = 0;
  for (const chunk of found.slice(0, 9)) {
    if (size + chunk.text.length > maxChars) continue;
    size += chunk.text.length;
    result.push(chunk);
  }
  return result;
}
