/**
 * Род и число в названии процедурной галактики. Прилагательные в списке — женские («галактика»), а половина
 * существительных — нет, и выходило «Древняя Ядро» и «Теневая Глубины» (bigplan 77). Сам список и порядок
 * бросков не тронуты: по тому же зерну галактика получает то же имя, только согласованное. Правится и при
 * показе: в сейвах лежат уже придуманные названия.
 */
type Gender = 'm' | 'n' | 'pl';

/** Существительные не женского рода; «Ширь», «Область», «Зона» и «Завеса» прилагательного не меняют. */
const NOUN_GENDER: Record<string, Gender> = {
  Сектор: 'm', Край: 'm', Рубеж: 'm', Предел: 'm', Венец: 'm', Узел: 'm',
  Скопление: 'n', Владение: 'n', Царство: 'n', Убежище: 'n', Ядро: 'n', Сердце: 'n',
  Пустоши: 'pl', Поля: 'pl', Глубины: 'pl', Высоты: 'pl',
};

/** Ударение на окончании: «Теневой», а не «Теневый». */
const STRESSED_END = new Set(['Теневая', 'Золотая']);

const ENDINGS: Record<'hard' | 'soft', Record<Gender, string>> = {
  hard: { m: 'ый', n: 'ое', pl: 'ые' },
  soft: { m: 'ий', n: 'ее', pl: 'ие' },
};

function decline(adjective: string, gender: Gender): string {
  const stem = adjective.slice(0, -2);
  if (STRESSED_END.has(adjective) && gender === 'm') return `${stem}ой`;
  if (adjective.endsWith('яя') || stem.endsWith('щ')) return stem + ENDINGS.soft[gender];
  // После «к» пишется «и»: «Гигантский», «Гигантские», но «Гигантское».
  if (stem.endsWith('к') && gender !== 'n') return stem + ENDINGS.soft[gender];
  return stem + ENDINGS.hard[gender];
}

export function agreeGalaxyName(name: string): string {
  const [adjective, noun, ...rest] = name.split(' ');
  const gender = noun && NOUN_GENDER[noun];
  if (!gender || rest.length > 0 || !/(ая|яя)$/.test(adjective)) return name;
  return `${decline(adjective, gender)} ${noun}`;
}
