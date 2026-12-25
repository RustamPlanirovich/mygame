/**
 * ФОРМА ВЫДАЧИ В АДМИНКЕ (bigplan 77): набранное количество → строка для сервера, ответ сервера → слова.
 *
 * «10 000» форма отправляла как есть и получала «Некорректное значение для credits: ожидается десятичная строка», а минус
 * под кнопкой «Выдать» молча забирал. Читает число тот же разбор, что и редактор игры: у администратора одно правило записи.
 */
import { D, formatNumber } from '../math/format';
import { readTuningNumber, tuningNumberText } from '../tuning/tuningText';

export type GrantReading = { ok: true; value: string } | { ok: false; reason: string };

/** «10 000», «10K», «1e500» → строка числа. Знак не читается: забирают отдельным переключателем. */
export function readGrantAmount(raw: string): GrantReading {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (/^[-−–]/.test(text)) return { ok: false, reason: 'Минус не нужен: чтобы убрать, выберите «Забрать»' };
  if (text.endsWith('%')) return { ok: false, reason: 'Нужно количество, а не доля' };
  // Величины игры в обычное число не влезают: степень уходит на сервер как есть.
  const exponent = text.replace(/[\s+]/g, '');
  if (/^\d+(\.\d+)?e\d{1,9}$/i.test(exponent)) return D(exponent).gt(0) ? { ok: true, value: exponent } : ZERO;
  const read = readTuningNumber({ kind: 'number' }, text);
  if (!read.ok) return read;
  return Number(read.value) > 0 ? { ok: true, value: String(read.value).replace('e+', 'e') } : ZERO;
}
const ZERO: GrantReading = { ok: false, reason: 'Ноль ничего не изменит' };

const CURRENCY_NAMES: Record<string, string> = {
  credits: 'Кредиты',
  researchPoints: 'Очки исследований',
  influence: 'Влияние',
};

/** «currency.credits» → «Кредиты», «resources.steel» → «Сталь». */
export function grantFieldName(field: string, resourceName: (id: string) => string): string {
  const [scope, key] = [field.slice(0, field.indexOf('.')), field.slice(field.indexOf('.') + 1)];
  return scope === 'currency' ? CURRENCY_NAMES[key] ?? key : resourceName(key);
}

/** Что было и что стало. Округлённые одинаково разные числа пишем целиком: «20.01M → 20.01M» ничего не говорит. */
const change = (before: string, after: string): string => {
  const [from, to] = [formatNumber(D(before)), formatNumber(D(after))];
  const exact = (value: string) => tuningNumberText(Number(D(value).toNumber().toPrecision(15)));
  return from === to ? `${exact(before)} → ${exact(after)}` : `${from} → ${to}`;
};

export interface GrantChange {
  before: string;
  after: string;
  delta: string;
}

/** «Кредиты: 20.00M → 20.01M. Сталь: склад полон, не добавлено.» */
export function describeApplied(
  result: { applied?: Record<string, GrantChange>; clamped?: readonly string[]; skipped?: readonly { field: string }[] },
  resourceName: (id: string) => string,
): string {
  const lines = Object.entries(result.applied ?? {}).map(([field, { before, after, delta }]) => {
    const name = grantFieldName(field, resourceName);
    const full = result.clamped?.includes(field.slice('resources.'.length)) ?? false;
    if (D(before).eq(D(after))) {
      if (full) return `${name}: склад полон, не добавлено.`;
      return D(delta).lt(0) ? `${name}: забирать нечего, уже ноль.` : `${name}: без изменений.`;
    }
    const less = full ? ', остальное не поместилось на склад' : D(delta).lt(0) && D(after).eq(0) && D(before).lt(D(delta).abs()) ? ', больше не было' : '';
    return `${name}: ${change(before, after)}${less}.`;
  });
  const missed = (result.skipped ?? []).map(({ field }) => `${grantFieldName(field, resourceName)}: в этой партии такого нет, не изменено.`);
  return [...lines, ...missed].join(' ');
}
