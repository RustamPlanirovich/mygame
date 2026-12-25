/**
 * ПОИСК ПО СПРАВКЕ И МЕСТАМ ИГРЫ (bigplan 73, 77).
 *
 * Спрашивают обычными словами: «почему не копится железо», «в минусе энергия». Искалось совпадение ВСЕХ слов, и такой
 * вопрос заканчивался пустотой, а статья, где три слова мелькнули в тексте, обгоняла ту, что целиком об этом. Теперь
 * каждое слово приносит очки — тем больше, чем заметнее место, где оно нашлось, — и слово, которого нет нигде, ничему
 * не мешает. Формы слова считаются одним словом, одна опечатка прощается.
 *
 * Сначала места («Звук — Настройки ▸»), потом предметы справочника, потом статьи: спрашивают, чтобы сделать, а читать
 * идут, если не получилось.
 *
 * Чистый модуль: компоненты в тестах не поднимаются.
 */
import type { Place } from '../../../core/constants/places';
import { isReference, type HelpEntry } from './helpTypes';

/** Слова вопроса, которые ничего не уточняют: с ними «где взять пластик» нашло бы половину статей. */
const STOP_WORDS = new Set(
  ('где как что это почему зачем когда куда откуда кто чем чего мне меня мой моя мое мои мою нужен нужна нужно нужны ' +
    'надо можно нельзя взять есть еще для при про или если чтобы такое такой такая какой какая какие сколько тут там ' +
    'не нет ни ли бы же до от из на за по во со об делать делает сделать дает дать хватает стало стал все всё очень так ' +
    'уже игра игре игру игры другую другой другие дальше сейчас потом быстро больше вот будет был была было могу хочу').split(' '),
);

const wordsOf = (text: string): string[] => text.toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\p{N}]+/gu) ?? [];

const ENDING =
  /(иями|ями|ами|ого|его|ому|ему|ыми|ими|иях|ях|ах|ов|ев|ей|ой|ый|ий|ая|яя|ое|ее|ые|ие|ия|ию|ии|ую|юю|ам|ям|ом|ем|ть|ся|а|я|о|е|ы|и|у|ю|ь|й)$/;

const VERB_ENDING = /(ить|ать|ять|еть|ает|яет|ают|яют|аю|яю)$/;

/** Слово без окончания: «платформы», «платформе» — «платформ». Короче трёх букв не режем: от «ОИ» ничего не осталось бы. */
export function stem(word: string): string {
  // «Сломалась» и «сломалось»: возвратная частица стоит после окончания.
  const long = word.length > 6;
  const base = long ? word.replace(/с[яь]$/, '') : word;
  // «Улучшить» и «улучшаю» — о том же, что «улучшение». У коротких так не режем: от «память» осталось бы «пам».
  const verb = long ? base.replace(VERB_ENDING, '') : base;
  if (verb !== base && verb.length >= 4) return verb;
  const bare = base.replace(ENDING, '');
  return bare.length >= 3 ? bare : word;
}

/** Отличаются ли слова одной буквой — лишней, пропущенной или другой. */
function oneTypo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const skip = (word: string, by: number) => word.slice(i + by);
  return skip(a, 1) === skip(b, 1) || skip(a, 1) === skip(b, 0) || skip(a, 0) === skip(b, 1);
}

/** Слово запроса. */
interface Term {
  word: string;
  stem: string;
  /** Такого слова нет нигде — значит, могла быть опечатка. Иначе «склад» находил бы «вклад». */
  typo: boolean;
}

/** Та же форма слова: «кредит» — о займе, а «кредиты» — о деньгах вообще. */
const EXACT = 1.1;
const WHOLE = 1;
const PART = 0.6;
/** Окончание, которое ещё не делает слово другим: «платформа» — «платформенный». */
const TAIL = 3;
const LONG = 5;

/** Насколько слово текста — то, о котором спросили. */
function likeness(term: Term, word: string): number {
  if (term.word === word) return EXACT;
  const other = stem(word);
  if (term.stem === other) return WHOLE;
  if (term.stem.length >= LONG - 1 && other.startsWith(term.stem) && other.length <= term.stem.length + TAIL) return WHOLE;
  if (other.length >= LONG && term.stem.startsWith(other) && term.stem.length <= other.length + TAIL) return WHOLE;
  // Ещё набирают («плас») или слово короткое, а в названии оно длиннее («щит» — «Щитовой Генератор»).
  if (term.word.length >= 3 && word.startsWith(term.word)) return PART;
  if (term.typo && term.stem.length >= LONG && other.length >= LONG && oneTypo(term.stem, other)) return PART;
  return 0;
}

const best = (term: Term, words: readonly string[]): number =>
  words.reduce((most, word) => (most === EXACT ? most : Math.max(most, likeness(term, word))), 0);

/** Чем заметнее место, где слово встретилось, тем вернее, что это об этом. */
const TITLE = 100;
const KEYWORD = 60;
const SUMMARY = 20;
const BODY = 3;

type Tiers = readonly { weight: number; words: readonly string[] }[];

/** Тексты неизменны, а разбирать их на слова на каждую букву запроса — работа впустую. */
const memo = new WeakMap<object, Tiers>();
function tiersOf<T extends object>(item: T, texts: (item: T) => [number, string][]): Tiers {
  let tiers = memo.get(item);
  if (!tiers) memo.set(item, (tiers = texts(item).map(([weight, text]) => ({ weight, words: wordsOf(text) }))));
  return tiers;
}

const entryTiers = (entry: HelpEntry): Tiers =>
  tiersOf(entry, (e) => [
    [TITLE, e.title],
    [KEYWORD, e.keywords ?? ''],
    [SUMMARY, e.summary],
    [BODY, isReference(e) ? '' : e.body],
  ]);

const placeTiers = (place: Place): Tiers =>
  tiersOf(place, (p) => [
    [TITLE, p.title],
    [KEYWORD, p.asks],
    [SUMMARY, p.path],
  ]);

/** Очки каждого слова запроса. */
const scoresOf = (tiers: Tiers, terms: readonly Term[]): number[] =>
  terms.map((term) => tiers.reduce((most, { weight, words }) => (most >= weight * EXACT ? most : Math.max(most, weight * best(term, words))), 0));

const sum = (scores: readonly number[]): number => scores.reduce((a, b) => a + b, 0);

/** Лучшие первыми. Сортировка устойчивая: при равном счёте остаётся порядок оглавления. */
function rank<T>(items: readonly T[], tiers: (item: T) => Tiers, terms: readonly Term[]) {
  return items
    .map((item) => {
      const scores = scoresOf(tiers(item), terms);
      return { item, scores, score: sum(scores) };
    })
    .sort((a, b) => b.score - a.score);
}

/** Предмет справочника, как его ищут: по названию и по словам игрока («железо» — «Руда»). */
export interface CatalogItem {
  kind: 'resources' | 'buildings' | 'technologies';
  id: string;
  name: string;
  asks?: string;
}

/** Больше строк отодвинули бы статьи за край экрана телефона. */
const PLACE_LIMIT = 3;
const CATALOG_LIMIT = 4;
const ENTRY_LIMIT = 8;

/** «v1» и «Mk.II» в названии — не слово, которое игрок обязан набрать. */
const nameWords = (item: CatalogItem): string[] => wordsOf(item.name).filter((word) => word.length >= 3);

/**
 * Предметы справочника: в названии есть весь запрос («завод») или весь ответ («где продать пластик» — «Пластик»).
 * Одного общего слова мало: на «почему стоит завод» пришли бы все заводы сразу.
 */
function matchCatalog(items: readonly CatalogItem[], terms: readonly Term[]): CatalogItem[] {
  return items
    .map((item) => {
      const name = nameWords(item);
      const asked = wordsOf(item.asks ?? '');
      const covered =
        (name.length > 0 && name.every((word) => terms.some((term) => likeness(term, word) >= WHOLE))) ||
        terms.some((term) => best(term, asked) >= WHOLE);
      const fits = covered || terms.every((term) => best(term, name) > 0);
      return { item, rank: covered ? 0 : fits ? 1 : 2 };
    })
    .filter((row) => row.rank < 2)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, CATALOG_LIMIT)
    .map((row) => row.item);
}

export interface HelpSearchInput {
  query: string;
  entries: readonly HelpEntry[];
  catalog: readonly CatalogItem[];
  /** Места, куда сейчас можно попасть (`openPlaces`). */
  places: readonly Place[];
  /** `selectChapterPrestige`: статьи о будущих главах не показываются — как и сами системы. */
  prestige: number;
}

export interface HelpSearchResult {
  places: Place[];
  catalog: CatalogItem[];
  entries: HelpEntry[];
  /**
   * Статья ровно об этом, но из будущей главы. Без неё «топливо платформы» в третьей главе отвечало «ничего не нашлось»,
   * и игрок искал бы в игре то, чего в ней пока нет.
   */
  later: HelpEntry | null;
}

/** «Сколько стоит здание» — о цене, а «почему стоит здание» — о простое: слово одно, вопросы разные. */
const PRICE_QUESTION = /сколько\s+(?:это\s+)?сто[а-я]+/i;

/** Слова запроса. Если остались одни служебные — ищем по ним: молчать хуже, чем ошибиться. */
function termsOf(query: string, known: readonly (readonly string[])[]): Term[] {
  const words = [...new Set(wordsOf(query.replace(PRICE_QUESTION, 'цена')))];
  const useful = words.filter((word) => word.length >= 2 && !STOP_WORDS.has(word));
  return (useful.length > 0 ? useful : words).map((word) => {
    const term: Term = { word, stem: stem(word), typo: false };
    return { ...term, typo: !known.some((list) => best(term, list) > 0) };
  });
}

export function searchHelp({ query, entries, catalog, places, prestige }: HelpSearchInput): HelpSearchResult {
  const known = [
    // Текст статьи — не название: опечатка, случайно совпавшая со словом из него, ничего не находит.
    ...entries.flatMap((entry) => entryTiers(entry).filter((tier) => tier.weight > BODY).map((tier) => tier.words)),
    ...places.flatMap((place) => placeTiers(place).map((tier) => tier.words)),
    ...catalog.map((item) => [...nameWords(item), ...wordsOf(item.asks ?? '')]),
  ];
  const terms = termsOf(query, known);
  if (terms.length === 0) return { places: [], catalog: [], entries: [], later: null };

  const isOpen = (entry: HelpEntry) => prestige >= (entry.prestigeRequired ?? 0);
  const ranked = rank(entries.filter(isOpen), entryTiers, terms);
  const top = ranked[0]?.score ?? 0;
  // Слова, лишь мелькнувшие в тексте, удлиняют список и ничего не отвечают.
  const about = ranked.filter((m) => m.score >= SUMMARY * PART && m.score >= top * 0.4);
  // Ровно об этом статьи нет — подойдёт и та, где в тексте есть всё, о чём спросили.
  const found = about.length > 0 ? about.slice(0, ENTRY_LIMIT) : ranked.filter((m) => m.scores.every((score) => score > 0)).slice(0, PLACE_LIMIT);

  // Место называют прямо: одного случайного слова из длинного вопроса мало.
  const near = rank(places, placeTiers, terms);
  const nearest = near[0]?.score ?? 0;
  const atPlace = near
    .filter((m) => m.score >= (KEYWORD * PART * Math.max(2, terms.length)) / 2 && m.score >= nearest * 0.7)
    .slice(0, PLACE_LIMIT);

  const names = (m: { scores: number[] }) => m.scores.every((score) => score >= KEYWORD * PART);
  const later = ranked.some(names) || atPlace.some(names)
    ? undefined
    : rank(entries.filter((entry) => !isOpen(entry)), entryTiers, terms).find(names);

  return {
    places: atPlace.map((m) => m.item),
    catalog: matchCatalog(catalog, terms),
    entries: found.map((m) => m.item),
    later: later?.item ?? null,
  };
}

/** Черновик вопроса в «Связь»: начатое письмо не затирается, а повторное нажатие не дописывает то же самое. */
export function questionDraft(draft: string, query: string): string {
  const question = query.trim();
  if (!question || draft.includes(question)) return draft;
  return draft.trim() ? `${draft.trimEnd()}\n${question}` : question;
}
