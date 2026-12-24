/**
 * Сумма в поле ввода: текст ↔ Decimal (bigplan 73).
 *
 * Формы денег читали поле каждая по-своему: где-то «1 000,5» превращалось в ноль, а «Всё» оставляло на счёте
 * сотую долю кредита, потому что в поле помещаются два знака после точки, а на счёте их двенадцать.
 */
import type Decimal from 'break_eternity.js';
import { D } from './format';

/** Что набрал игрок. Не число, пусто, минус — ноль: форма скажет «укажите сумму». */
export function amountFromText(text: string): Decimal {
  const clean = text.replace(/\s/g, '').replace(',', '.');
  return /^\d+(\.\d*)?(e\+?\d+)?$/i.test(clean) ? D(clean) : D(0);
}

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
