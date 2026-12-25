/**
 * ПОКУПКА ФОНДА И АКЦИЙ — СРАЗУ, С ДОБОРОМ ИЗ КАССЫ (bigplan 73).
 *
 * Вложения оплачивают со счёта в банке, а деньги у игрока лежат в кассе базы. Поэтому «вложить в фонд» было
 * девятью нажатиями: перевести, вернуться, найти фонд заново. Теперь покупка сама берёт недостающее из кассы.
 *
 * Это два движения денег одним нажатием, и между ними нельзя остановиться. Здесь решается, сколько взять откуда;
 * проводит `financeStore.settlePurchase`: сначала все проверки сделки, потом касса, потом счёт вместе с позицией.
 */
import type Decimal from 'break_eternity.js';
import { D, formatHave, formatNumber, formatPrice } from '../math/format';

export interface TopUpPlan {
  /** Сколько спишется со счёта в банке. */
  fromAccount: Decimal;
  /** Сколько доберём из кассы базы. */
  fromCash: Decimal;
  /** Сколько не хватает даже вместе с кассой; ноль — покупка проходит. */
  shortage: Decimal;
}

/** Сначала счёт, и только недостающее — из кассы: на счёте деньги ради покупок и лежат. */
export function topUpPlan(cost: Decimal, account: Decimal, cash: Decimal): TopUpPlan {
  const fromAccount = cost.min(account).max(0);
  const missing = cost.sub(fromAccount).max(0);
  const fromCash = missing.min(cash).max(0);
  return { fromAccount, fromCash, shortage: missing.sub(fromCash).max(0) };
}

/** Сколько всего можно потратить на вложения одной покупкой. */
export function purchasePower(account: Decimal, cash: Decimal): Decimal {
  return account.max(0).add(cash.max(0));
}

/** Строка под формой: откуда возьмутся деньги. `null` — покупки ещё нет. */
export function topUpText(plan: TopUpPlan): string | null {
  if (plan.fromAccount.lte(0) && plan.fromCash.lte(0)) return null;
  if (plan.fromCash.lte(0)) return `Спишется со счёта в банке: ${formatNumber(plan.fromAccount)} ₡.`;
  if (plan.fromAccount.lte(0)) return `Спишется из кассы базы: ${formatNumber(plan.fromCash)} ₡.`;
  return `Со счёта в банке ${formatNumber(plan.fromAccount)} ₡, из кассы базы доберём ${formatNumber(plan.fromCash)} ₡.`;
}

/** Отказ говорит о деньгах целиком: «на счёте 0» при полной кассе звучало ошибкой игры. */
export function shortageText(cost: Decimal, account: Decimal, cash: Decimal | null): string {
  const have = cash === null ? D(account) : purchasePower(account, cash);
  const where = cash === null ? 'на счёте в банке' : 'на счёте в банке и в кассе базы вместе';
  return `Нужно ${formatPrice(cost)} ₡, а ${where} ${formatHave(have)} ₡.`;
}
