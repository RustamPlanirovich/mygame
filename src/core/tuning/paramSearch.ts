/**
 * ПОИСК ЧИСЛА В РЕДАКТОРЕ ПО СМЫСЛУ (bigplan 77).
 *
 * Искали фразу целиком и только в подписи: «цена зданий» находила две планеты вместо общей цены, «здания дешевле» и
 * «штраф за разгон» — ничего. Теперь слова ищутся по отдельности, в любом порядке, без окончаний и вместе с пояснением;
 * у главных чисел есть слова-синонимы.
 */
import type { TuningParam } from './tuning';

/** Начала слов, которые значат одно и то же. Первое найденное в строке считается совпадением за любое из них. */
const SYNONYMS: readonly (readonly string[])[] = [
  ['цен', 'стои', 'дешев', 'дорог', 'дорож', 'подорож', 'удешев'],
  ['разгон', 'форсаж'],
  ['штраф', 'потер'],
  ['волн', 'атак', 'нападен'],
  ['офлайн', 'отсутств', 'отлучк'],
  ['склад', 'вместим', 'хранилищ'],
  ['кредит', 'деньг', 'денег', '₡'],
];

const SKIP = new Set(['и', 'в', 'на', 'за', 'с', 'со', 'к', 'по', 'от', 'до', 'для', 'из', 'у', 'о', 'при', 'не', 'как', 'все', 'всех']);
const ENDING = /(?:ость|ости|ами|ями|ого|его|ому|ему|ыми|ими|ее|ов|ев|ей|ий|ый|ой|ая|яя|ое|ие|ые|ия|ию|ии|ам|ям|ах|ях|ом|ем|[аяоеуюыиьй])$/;

const split = (text: string): string[] => text.toLowerCase().replace(/ё/g, 'е').split(/[^\p{L}\p{N}₡%]+/u).filter(Boolean);

/** Начало слова без окончания: «зданий» и «здания» — одно и то же «здан». Короткое не режем: «ток» стало бы «т». */
function stem(word: string): string {
  const cut = word.replace(ENDING, '');
  return cut.length >= 3 ? cut : word;
}

/** Слова запроса; у каждого — все начала, которые за него сойдут. Пусто — искать нечего. */
export function searchWords(query: string): string[][] {
  const words = split(query);
  const meaningful = words.filter((word) => !SKIP.has(word));
  return (meaningful.length > 0 ? meaningful : words).map((word) => {
    const start = stem(word);
    const same = SYNONYMS.find((group) => group.some((prefix) => word.startsWith(prefix)));
    return same ? [start, ...same] : [start];
  });
}

/** Есть ли в тексте каждое слово запроса. */
export function matchesWords(text: string, words: readonly (readonly string[])[]): boolean {
  const have = split(text);
  return words.every((starts) => starts.some((start) => have.some((word) => word.startsWith(start))));
}

/** Найденное: сначала названное ровно этим словом («Цена всех зданий»), затем с ним в подписи, затем — в разделе или пояснении. */
export function searchParams(params: readonly TuningParam[], query: string): TuningParam[] {
  const words = searchWords(query);
  if (words.length === 0) return [];
  // Ключ пишут точно и целиком — его ищем как строку, а не по словам.
  const key = query.trim().toLowerCase();
  const byStart: TuningParam[] = [];
  const byLabel: TuningParam[] = [];
  const byRest: TuningParam[] = [];
  for (const p of params) {
    const text = typeof p.default === 'string' ? p.default : '';
    if (matchesWords(p.label, words)) (words.some((starts) => matchesWords(split(p.label)[0], [starts])) ? byStart : byLabel).push(p);
    else if (p.key.toLowerCase().includes(key) || matchesWords([p.label, p.section, p.group, p.hint, text].join(' '), words)) byRest.push(p);
  }
  return [...byStart, ...byLabel, ...byRest];
}
