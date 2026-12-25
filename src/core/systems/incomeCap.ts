/**
 * ПРЕДЕЛ ДОХОДА ВКЛАДА И ВЛОЖЕНИЙ — словами для формы (bigplan 77).
 *
 * «Внести 20.00M ₡ — принесёт +6.00K ₡/ч» обещало столько же, сколько один миллион: предел стоял в свёрнутой сноске.
 * Теперь он виден до взноса, а лишнее названо по имени. Сами числа считает `incomeRoom` в financeStore — теми же
 * функциями, что начисление.
 */
import type Decimal from 'break_eternity.js';
import { D, formatNumber } from '../math/format';

export interface IncomeRoom {
  /** Доход приносит только сумма до этого предела. */
  cap: Decimal;
  /** Сколько под ним уже занято своими деньгами, без долга. */
  used: Decimal;
}

export const roomLeft = ({ cap, used }: IncomeRoom): Decimal => cap.sub(used).max(0);

/** «занято 200.14K ₡» · «предел занят» · «пока свободен». */
export function usedText(room: IncomeRoom): string {
  if (roomLeft(room).lte(0)) return 'предел занят';
  return room.used.gt(0) ? `занято ${formatNumber(room.used)} ₡` : 'пока не занято';
}

/**
 * Что из этой суммы не принесёт дохода; null — работать будет вся.
 *
 * @param extraPerHour сколько сумма прибавит на деле: место под пределом бывает, а доход забирает долг
 */
export function idleMoneyText(amount: Decimal, extraPerHour: Decimal, room: IncomeRoom): string | null {
  const left = roomLeft(room);
  if (left.lte(0)) return `Дохода не прибавит: предел ${formatNumber(room.cap)} ₡ уже занят.`;
  if (extraPerHour.lte(0)) return 'Сейчас дохода не прибавит.';
  if (amount.lte(left)) return null;
  return `Доход принесут только ${formatNumber(left)} ₡, остальные ${formatNumber(amount.sub(left))} ₡ просто полежат.`;
}

/** Сумма для кнопки «До предела»; null — кнопка не нужна: денег не хватает и до него или место кончилось. */
export function upToCap(room: IncomeRoom, available: Decimal, min: Decimal = D(0)): Decimal | null {
  const left = roomLeft(room);
  return left.gt(min) && available.gt(left) ? left : null;
}
