/**
 * Сумма в поле ввода: текст ↔ Decimal (bigplan 73).
 *
 * Формы денег читали поле каждая по-своему: где-то «1 000,5» превращалось в ноль, а «Всё» оставляло на счёте
 * сотую долю кредита, потому что в поле помещаются два знака после точки, а на счёте их двенадцать.
 */
import type Decimal from 'break_eternity.js';
import { D } from './format';

/** Сокращения самой игры и привычные русские: она везде пишет «101.82K», а поле его не понимало (bigplan 77). */
const SUFFIX: Record<string, number> = {
  k: 1e3, к: 1e3, т: 1e3, тыс: 1e3,
  m: 1e6, м: 1e6, млн: 1e6,
  b: 1e9, млрд: 1e9,
  t: 1e12, трлн: 1e12,
};

function readAmount(text: string): Decimal | null {
  const clean = text.replace(/\s/g, '').replace(',', '.').replace(/₡$/, '').toLowerCase();
  const [, number, suffix] = /^(\d+(?:\.\d*)?(?:e\+?\d+)?)([a-zа-я]+)?\.?$/.exec(clean) ?? [];
  if (!number || (suffix && !(suffix in SUFFIX))) return null;
  return suffix ? D(number).mul(SUFFIX[suffix]) : D(number);
}

/** Что набрал игрок. Не число, пусто, минус — ноль: почему, скажет `amountProblem`. */
export const amountFromText = (text: string): Decimal => readAmount(text) ?? D(0);

/** Почему из поля не вышло суммы; null — вышла. «Укажите сумму» на набранное «12 кг» читалось как «поле пустое». */
export function amountProblem(text: string, empty = 'Укажите сумму.'): string | null {
  if (text.trim() === '') return empty;
  const amount = readAmount(text);
  if (!amount) return `Не понимаю „${text.trim().slice(0, 20)}“: введите число, например 101820 или 101.82K.`;
  return amount.gt(0) ? null : empty;
}

/** Сколько не хватает — вверх до копейки: доложив названное, игрок не должен упереться в неё ещё раз. */
export const shortBy = (need: Decimal, have: Decimal): Decimal => need.sub(have).max(0).mul(100).ceil().div(100);

/** Сумма для поля: не больше двух знаков и всегда ВНИЗ, чтобы кнопка «Всё» не просила лишнего. */
export function amountToText(value: Decimal): string {
  if (value.lte(0)) return '';
  if (value.gte(1e15)) return value.toString();
  return value.mul(100).floor().div(100).toFixed(2).replace(/\.?0+$/, '') || '0';
}

/** Игрок попросил почти всё — значит, всё: копейка, не поместившаяся в поле, не остаётся на счёте. */
export function snapToAll(amount: Decimal, max: Decimal): Decimal {
  return amount.lt(max) && max.sub(amount).lt(0.01) ? max : amount;
}
