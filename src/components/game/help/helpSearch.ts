/**
 * ПОИСК ПО СПРАВКЕ (bigplan 73).
 *
 * Искалась вся фраза целиком, как подстрока: «сменить пароль», «новая игра», «почему стоит завод» не находили ничего,
 * хотя статьи об этом есть. Теперь — по словам и по их основе («платформы» находит «платформа»), сначала совпавшее в
 * заголовке, потом в ключевых словах, потом в тексте. Справочник отвечает раньше статей: спросили про пластик —
 * первой строкой сам пластик.
 *
 * Чистый модуль: компоненты в тестах не поднимаются.
 */
import { isReference, type HelpEntry } from './helpTypes';

/** Слова вопроса, которые ничего не уточняют: с ними «где взять пластик» нашло бы половину статей. */
const STOP_WORDS = new Set(
  ('где как что это почему зачем когда куда откуда кто чем чего мне меня мой моя мое мои мою нужен нужна нужно нужны ' +
    'надо можно нельзя взять есть еще для при про или если чтобы такое такой какой какая какие сколько тут там').split(' '),
);

const STEM = 5;

const wordsOf = (text: string): string[] => text.toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Основа слова: первые пять букв, а у коротких — без гласной на конце («игра», «игры», «игру» — «игр»). Морфология
 * сложнее здесь не нужна: ошибка стоит лишней строки в конце списка.
 */
export function stem(word: string): string {
  if (word.length > STEM) return word.slice(0, STEM);
  const bare = word.replace(/[аеиоуыэюяйь]+$/, '');
  return bare.length >= 3 ? bare : word;
}

/** Слово запроса: основа и как его набрали. */
interface Term {
  stem: string;
  word: string;
}

/** Слова запроса. Если остались одни служебные — ищем по ним: молчать на «QP» хуже, чем ошибиться. */
function queryTerms(query: string): Term[] {
  const words = wordsOf(query);
  const useful = words.filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
  const terms = new Map((useful.length > 0 ? useful : words).map((word) => [stem(word), word]));
  return [...terms].map(([stem, word]) => ({ stem, word }));
}

export const queryStems = (query: string): string[] => queryTerms(query).map((term) => term.stem);

/** Самое длинное окончание короткого слова: «поле» — «полями», «игра» — «играми». */
const ENDING = 3;

/**
 * Короткая основа без гласной на конце подходит чему угодно: «поле» первой строкой отвечало «Полупроводники» (bigplan 77).
 * Длинное слово засчитываем, только если оно начинается с набранного целиком: «щит» — «щитовой».
 */
const matches = (word: string, { stem, word: typed }: Term): boolean =>
  word.startsWith(stem) && (stem.length >= STEM || word.length <= stem.length + ENDING || word.startsWith(typed));

const starts = (words: readonly string[], term: Term): boolean => words.some((word) => matches(word, term));

/** Чем выше место, где слово встретилось, тем вернее статья об этом. */
const TITLE = 100;
const KEYWORD = 30;
const SUMMARY = 10;
const TIERS: { weight: number; text: (entry: HelpEntry) => string }[] = [
  { weight: TITLE, text: (e) => e.title },
  { weight: KEYWORD, text: (e) => e.keywords ?? '' },
  { weight: SUMMARY, text: (e) => e.summary },
  { weight: 1, text: (e) => (isReference(e) ? '' : e.body) },
];

/** Статьи неизменны, а разбирать их текст на слова на каждую букву запроса — работа впустую. */
const entryWords = new WeakMap<HelpEntry, string[][]>();
function tiersOf(entry: HelpEntry): string[][] {
  let tiers = entryWords.get(entry);
  if (!tiers) entryWords.set(entry, (tiers = TIERS.map(({ text }) => wordsOf(text(entry)))));
  return tiers;
}

interface Match {
  entry: HelpEntry;
  /** Встретились все слова запроса. */
  full: boolean;
  /** Все слова — в заголовке или в ключевых: статья именно об этом. */
  exact: boolean;
  /** Хотя бы одно слово — в заголовке или в ключевых. */
  named: boolean;
  score: number;
}

/** Лучшие первыми. Сортировка устойчивая: при равном счёте остаётся порядок оглавления. */
function matchEntries(entries: readonly HelpEntry[], stems: readonly Term[]): Match[] {
  return entries
    .map((entry) => {
      const tiers = tiersOf(entry);
      const best = stems.map((s) => TIERS[tiers.findIndex((words) => starts(words, s))]?.weight ?? 0);
      return {
        entry,
        full: best.every((n) => n > 0),
        exact: best.every((n) => n >= KEYWORD),
        named: best.some((n) => n >= KEYWORD),
        score: best.reduce((sum, n) => sum + n, 0),
      };
    })
    .sort((a, b) => b.score - a.score);
}

/** Здание или ресурс, как их ищут: по названию. */
export interface CatalogItem {
  kind: 'resources' | 'buildings';
  id: string;
  name: string;
}

/** Больше строк справочника отодвинули бы статьи за край экрана; остальное — в самом справочнике. */
const CATALOG_LIMIT = 5;

/**
 * Строки справочников: в названии есть весь запрос («завод») или весь ответ («где продать пластик» — «Пластик»).
 * Одного общего слова мало: на «почему стоит завод» пришли бы все заводы сразу.
 */
function matchCatalog(items: readonly CatalogItem[], stems: readonly Term[]): CatalogItem[] {
  return items
    .map((item) => {
      // «v1» и «Mk.II» в названии — не слово, которое игрок обязан набрать.
      const name = wordsOf(item.name).filter((word) => word.length >= 3);
      const covered = name.length > 0 && name.every((word) => stems.some((s) => matches(word, s)));
      return { item, covered, fits: covered || stems.every((s) => starts(name, s)) };
    })
    .filter((row) => row.fits)
    .sort((a, b) => Number(b.covered) - Number(a.covered))
    .slice(0, CATALOG_LIMIT)
    .map((row) => row.item);
}

export interface HelpSearchInput {
  query: string;
  entries: readonly HelpEntry[];
  catalog: readonly CatalogItem[];
  /** `selectChapterPrestige`: статьи о будущих главах не показываются — как и сами системы. */
  prestige: number;
}

export interface HelpSearchResult {
  catalog: CatalogItem[];
  entries: HelpEntry[];
  /**
   * Статья ровно об этом, но из будущей главы. Без неё «топливо платформы» в третьей главе отвечало «ничего не нашлось»,
   * и игрок искал бы в игре то, чего в ней пока нет.
   */
  later: HelpEntry | null;
}

export function searchHelp({ query, entries, catalog, prestige }: HelpSearchInput): HelpSearchResult {
  const stems = queryTerms(query);
  if (stems.length === 0) return { catalog: [], entries: [], later: null };

  const isOpen = (entry: HelpEntry) => prestige >= (entry.prestigeRequired ?? 0);
  const ranked = matchEntries(entries.filter(isOpen), stems);
  const found = ranked.some((m) => m.exact);
  // Статья ровно об этом нашлась — те, где слова лишь мелькнули в тексте, только удлиняют список.
  const full = ranked.filter((m) => m.full && (!found || m.score >= SUMMARY));
  const later = found
    ? undefined
    : matchEntries(entries.filter((entry) => !isOpen(entry)), stems).find((m) => m.exact);

  return {
    catalog: matchCatalog(catalog, stems),
    // Всех слов нет нигде — берём статьи, где хоть одно в заголовке или в ключевых: слово из текста совпадает с чем угодно.
    entries: (full.length > 0 ? full : ranked.filter((m) => m.named)).map((m) => m.entry),
    later: later?.entry ?? null,
  };
}

/** Черновик вопроса в «Связь»: начатое письмо не затирается, а повторное нажатие не дописывает то же самое. */
export function questionDraft(draft: string, query: string): string {
  const question = query.trim();
  if (!question || draft.includes(question)) return draft;
  return draft.trim() ? `${draft.trimEnd()}\n${question}` : question;
}
