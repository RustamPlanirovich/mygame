/**
 * ИЗ ФОНДА ЗАБИРАЮТ ДЕНЬГИ, А НЕ ПАИ (bigplan 73).
 *
 * Игрок вкладывал деньги в ₡, а вывести мог только «паи», которых на экране стояло 48.7: сколько это
 * денег, приходилось считать. Здесь сумма превращается в паи; всё, что меньше тысячной доли процента вклада,
 * добирается до «всё» — иначе после «Забрать всё» в портфеле оставался фонд на 0.00 ₡.
 */
import type Decimal from 'break_eternity.js';
import { D } from '../math/format';

const DUST = 1e-5;

export function sharesForAmount(amount: Decimal, shares: Decimal, value: Decimal): Decimal {
  if (amount.lte(0) || shares.lte(0) || value.lte(0)) return D(0);
  const part = amount.div(value);
  return part.gte(1 - DUST) ? shares : shares.mul(part);
}
