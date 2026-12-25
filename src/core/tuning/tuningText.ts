/**
 * ЧИСЛО ПАРАМЕТРА ↔ ТЕКСТ В РЕДАКТОРЕ (bigplan 77).
 *
 * Правило одно: что редактор показал, то он обязан прочитать обратно тем же числом. Раньше подпись писала
 * «43,200», а поле читало запятую как дробную: из скопированного значения получалось 43.2, его молча поднимало
 * до минимума — и вместо двенадцати часов параметр становился минутой. Теперь тысячи отбивает пробел, а непонятная
 * запись — это отказ с объяснением, а не другое число.
 */
import { normalizeTuningValue, type TuningParam, type TuningValue } from './tuning';

type NumericParam = Pick<TuningParam, 'kind' | 'min' | 'max' | 'unit'>;

export type TuningReading =
  /** `note` — значение применено, но не ровно то, что набрали: число подвинула граница или округление. */
  | { ok: true; value: TuningValue; note?: string }
  | { ok: false; reason: string };

/** Точная запись: читается обратно тем же числом. Огромное и крошечное — степенью, иначе нули не сосчитать. */
export function tuningNumberText(value: number): string {
  const abs = Math.abs(value);
  if (abs !== 0 && (abs >= 1e12 || abs < 1e-4)) return value.toExponential().replace('e+', 'e');
  const [whole, fraction] = String(value).split('.');
  const spaced = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return fraction ? `${spaced}.${fraction}` : spaced;
}

const withUnit = (text: string, unit?: string): string => (unit ? `${text} ${unit}` : text);

/** «от 60 до 86 400 с». Пусто — параметр не ограничен. */
export function tuningLimitsText(param: NumericParam): string {
  const { min, max, unit } = param;
  if (min !== undefined && max !== undefined) {
    return withUnit(`от ${tuningNumberText(min)} до ${tuningNumberText(max)}`, unit);
  }
  if (min !== undefined) return withUnit(`не меньше ${tuningNumberText(min)}`, unit);
  return max !== undefined ? withUnit(`не больше ${tuningNumberText(max)}`, unit) : '';
}

// ---------------------------------------------------------------------------
// Чтение
// ---------------------------------------------------------------------------

/** Приставки, которыми числа пишет сама игра («20.01M»), и русские слова. «м» сюда не входит: это и минуты. */
const SCALE: Readonly<Record<string, number>> = {
  k: 1e3, 'к': 1e3, 'тыс': 1e3,
  m: 1e6, 'млн': 1e6,
  b: 1e9, 'млрд': 1e9,
  t: 1e12, 'трлн': 1e12,
  qa: 1e15, qi: 1e18,
};

/** Единицы времени в миллисекундах. */
const TIME: Readonly<Record<string, number>> = {
  'мс': 1, ms: 1,
  'с': 1e3, c: 1e3, 'сек': 1e3, s: 1e3,
  'м': 6e4, 'мин': 6e4, min: 6e4,
  'ч': 36e5, 'час': 36e5, 'часа': 36e5, 'часов': 36e5, h: 36e5,
  'д': 864e5, 'дн': 864e5, 'день': 864e5, 'дня': 864e5, 'дней': 864e5, 'сут': 864e5, d: 864e5,
};

const bare = (unit: string): string => unit.toLowerCase().replace(/\.$/, '');

/** 0.1 × 3 000 не должно становиться 300.00000000000006. */
const tidy = (n: number): number => Number(n.toPrecision(15));

/** Прочтения записи без единиц: одно, ни одного или два — «1,500» это и полторы тысячи, и полтора. */
function readPlain(text: string): number[] {
  const body = text.replace(/\s/g, '');
  const asNumber = (s: string): number[] => {
    const n = Number(s);
    return Number.isFinite(n) ? [n] : [];
  };
  // Пробел разделяет только тройки: «12 5» — это два числа, а не 125.
  if (/\s/.test(text) && !/^-?\d{1,3}(\s\d{3})+([.,]\d+)?$/.test(text)) return [];
  if (/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(body)) return asNumber(body);
  // Разделитель тысяч повторён или рядом стоит дробная точка — разночтений нет.
  if (/^-?\d{1,3}(,\d{3}){2,}(\.\d+)?$/.test(body) || /^-?\d{1,3},\d{3}\.\d+$/.test(body)) {
    return asNumber(body.replace(/,/g, ''));
  }
  if (/^-?\d{1,3}(\.\d{3}){2,}(,\d+)?$/.test(body) || /^-?\d{1,3}\.\d{3},\d+$/.test(body)) {
    return asNumber(body.replace(/\./g, '').replace(',', '.'));
  }
  if (/^-?(\d+,\d*|,\d+)(e[+-]?\d+)?$/i.test(body)) {
    const fraction = asNumber(body.replace(',', '.'));
    return /^-?[1-9]\d{0,2},\d{3}$/.test(body) && !/\s/.test(text) ? [...asNumber(body.replace(',', '')), ...fraction] : fraction;
  }
  return [];
}

const NOT_A_NUMBER = 'Это не число';

/** «2 ч 15 мин», «1:30» → миллисекунды. null — это не время. */
function readDuration(text: string): number | null {
  const clock = /^(?:(\d+):)?(\d{1,3}):(\d{2})$/.exec(text);
  if (clock) return (Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3])) * 1000;
  const part = /(\d+(?:[.,]\d+)?)\s*([a-zа-я]+)\.?\s*/giy;
  let total = 0;
  let end = 0;
  for (let m = part.exec(text); m; m = part.exec(text)) {
    const ms = TIME[m[2].toLowerCase()];
    if (ms === undefined) return null;
    total += Number(m[1].replace(',', '.')) * ms;
    end = part.lastIndex;
  }
  return end > 0 && end === text.length ? total : null;
}

/** Все прочтения набранного в единицах параметра — или почему прочитать нельзя. */
function readNumbers(param: NumericParam, raw: string): number[] | string {
  const text = raw
    .replace(/[\u00a0\u2009\u202f]/g, ' ')
    .replace(/[\u2212\u2013]/g, '-')
    .trim()
    .replace(/^\+/, '')
    .replace(/^[x×х]\s*(?=\d)/i, '');
  if (text === '') return 'Пусто';

  const plain = readPlain(text);
  if (plain.length > 0) return plain;

  const unit = param.unit ? bare(param.unit) : '';
  const own = TIME[unit];
  const split = /^(-?[\d\s.,]*\d(?:e[+-]?\d+)?[.,]?)\s*([^\d\s].*)$/i.exec(text);
  if (split) {
    const numbers = readPlain(split[1].trim());
    const tail = bare(split[2].trim());
    if (numbers.length > 0) {
      if (tail === unit) return numbers;
      if (tail === '%') return unit === '' ? numbers.map((n) => tidy(n / 100)) : `Здесь не проценты, а «${param.unit}»`;
      // «10K ₡»: приставка, а за ней своя единица.
      const scaled = /^([a-zа-я]+)\.?\s*(.*)$/i.exec(tail);
      const scale = scaled && (scaled[2] === '' || scaled[2] === unit) ? SCALE[scaled[1]] : undefined;
      // «10m» у времени — это и минуты: миллион там пишут заглавной.
      if (scale !== undefined && !(own !== undefined && split[2].startsWith('m'))) return numbers.map((n) => tidy(n * scale));
      // Кириллическая «М» — миллион, строчная — ещё и минуты: угадывать нельзя.
      if (split[2].trim() === 'М' && own === undefined) return numbers.map((n) => tidy(n * 1e6));
    }
  }
  const duration = readDuration(text.toLowerCase());
  if (duration !== null) {
    return own === undefined
      ? param.unit ? `Здесь не время, а «${param.unit}»` : 'Здесь не время, а просто число'
      : [tidy(duration / own)];
  }
  if (split && readPlain(split[1].trim()).length > 0) {
    return `Непонятно, что значит «${split[2].trim().slice(0, 20)}»${param.unit ? `: здесь «${param.unit}»` : ''}`;
  }
  return NOT_A_NUMBER;
}

/** Набранное → число параметра. Вне границ значение прижимается к ним, но с пояснением. */
export function readTuningNumber(param: NumericParam, text: string): TuningReading {
  const read = readNumbers(param, text);
  if (typeof read === 'string') return { ok: false, reason: read };
  const { min = -Infinity, max = Infinity } = param;
  const fits = (n: number): boolean => n >= min && n <= max && (param.kind !== 'int' || Number.isInteger(n));
  const possible = read.length > 1 ? read.filter(fits) : read;
  if (possible.length !== 1) {
    // Прижимать нечего: неизвестно, какое из двух чисел человек имел в виду.
    const [thousands, fraction] = read;
    return { ok: false, reason: `Запятая непонятна: ${thousands} или ${fraction}? Напишите без неё` };
  }
  const typed = possible[0];
  const value = normalizeTuningValue(param, typed);
  if (typeof value !== 'number') return { ok: false, reason: NOT_A_NUMBER };
  if (value === typed) return { ok: true, value };
  const limits = typed < min || typed > max ? `Можно ${tuningLimitsText(param)}` : 'Можно только целое';
  return { ok: true, value, note: `${limits}, поставлено ${tuningNumberText(value)}` };
}

/** Набранное в поле → значение параметра любого вида. */
export function readTuningText(param: NumericParam, text: string): TuningReading {
  if (param.kind === 'number' || param.kind === 'int') return readTuningNumber(param, text);
  const value = normalizeTuningValue(param, text);
  if (value !== null) return { ok: true, value };
  return { ok: false, reason: param.kind === 'color' ? 'Цвет пишут так: #1a2b3c' : 'Пусто' };
}

// ---------------------------------------------------------------------------
// Ползунок
// ---------------------------------------------------------------------------

export interface TuningSlider {
  /** Положения — целые шаги от значения по умолчанию: ноль всегда попадает ровно в него. */
  from: number;
  to: number;
  at: number;
  valueAt: (position: number) => number;
}

/** Во сколько раз шкала длиннее значения по умолчанию. */
const SLIDER_SPAN = 4;
const SLIDER_MAX_STEPS = 1000;
/** Во столько шагов обязано укладываться само значение по умолчанию. */
const SLIDER_DEFAULT_STEPS = 20;

/** Самый крупный круглый шаг (1, 2, 5 × 10ⁿ) не больше `limit`; `of` должно делиться на него, если это возможно. */
function roundStep(limit: number, of: number, minStep: number): number {
  const power = Math.floor(Math.log10(limit));
  let first = 0;
  for (let p = power; p >= power - 3; p--) {
    for (const digit of [5, 2, 1]) {
      const step = tidy(digit * 10 ** p);
      if (step > limit || step < minStep) continue;
      if (first === 0) first = step;
      const times = of / step;
      if (Math.abs(times - Math.round(times)) < 1e-6) return step;
    }
  }
  return first || Math.max(minStep, limit);
}

/**
 * Шкала ползунка — от нуля до четырёх значений по умолчанию в пределах границ. Раньше концом шкалы была граница
 * параметра: при 0.15 и пределе 1000 одна точка экрана весила больше самого значения, и поставить нужное было нельзя.
 * Точное или далёкое число вводят в поле.
 */
export function tuningSlider(param: Pick<TuningParam, 'kind' | 'min' | 'max' | 'default'>, value: number): TuningSlider | null {
  const def = typeof param.default === 'number' ? param.default : 0;
  const size = Math.abs(def) || Math.min(Math.abs(param.max ?? 10), 10) / SLIDER_SPAN;
  if (!(size > 0) || !Number.isFinite(size)) return null;
  // Действующее значение обязано помещаться: иначе ползунок показывал бы не то, что в игре.
  const reach = size * SLIDER_SPAN;
  const below = def < 0 || (param.min ?? 0) < 0;
  const above = def >= 0 || (param.max ?? 0) > 0;
  const lo = Math.min(Math.max(param.min ?? -Infinity, below ? -reach : 0), def, value);
  const hi = Math.max(Math.min(param.max ?? Infinity, above ? reach : 0), def, value);
  if (!(hi > lo)) return null;
  const minStep = param.kind === 'int' ? 1 : 0;
  const step = Math.max(roundStep(size / SLIDER_DEFAULT_STEPS, def, minStep), minStep);
  const stretch = Math.max(1, Math.ceil((hi - lo) / step / SLIDER_MAX_STEPS));
  const unit = step * stretch;
  return {
    from: Math.floor(tidy((lo - def) / unit)),
    to: Math.ceil(tidy((hi - def) / unit)),
    at: Math.round((value - def) / unit),
    valueAt: (position) => {
      const next = position === 0 ? def : tidy(def + position * unit);
      return Number(normalizeTuningValue(param, Math.min(hi, Math.max(lo, next))));
    },
  };
}
