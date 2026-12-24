/**
 * Что банк даст прямо сейчас — по каждому кредиту и в целом (bigplan 73).
 *
 * «Сейчас банк даст до 4.53K ₡» стояло над двумя серыми карточками: сумма бралась по всем кредитам подряд, даже
 * если остаток меньше их наименьшей суммы, а сама наименьшая сумма не была названа нигде. Предел, причина отказа и
 * строка сверху теперь считаются здесь вместе, поэтому спорить друг с другом не могут.
 */

import type Decimal from 'break_eternity.js';
import type { LoanProduct } from '../core/gameTypes.finance';
import { LOAN_COLLATERAL_PERCENT } from '../core/constants/financeParams';
import { D, formatNumber } from '../core/math/format';
import { maxLoanForProduct } from './loanCalculator';

export interface LoanConditions {
  creditScore: number;
  /** Сколько банк ещё даст по активам и рейтингу — `maxLoanCapacity`. */
  capacity: Decimal;
  /** Непогашенное сейчас. */
  debt: Decimal;
  /** Свободная часть вклада: из неё берётся залог. */
  freeSavings: Decimal;
  /** Почему банк не даст ничего вовсе: дефолт или слишком много кредитов. */
  refusal: string | null;
}

export interface LoanOffer {
  product: LoanProduct;
  min: Decimal;
  max: Decimal;
  /** Почему этот кредит сейчас не взять; null — можно. */
  blocked: string | null;
}

const money = (value: Decimal) => `${formatNumber(value)} ₡`;

export function loanOffer(product: LoanProduct, c: LoanConditions): LoanOffer {
  const min = D(product.minAmount);
  const limit = maxLoanForProduct(product, c.creditScore, c.capacity, c.debt);
  const share = product.requiresCollateral ? LOAN_COLLATERAL_PERCENT.get() / 100 : 0;
  const max = share > 0 ? limit.min(c.freeSavings.max(0).div(share)) : limit;
  const blocked =
    product.minCreditScore > c.creditScore ? `Нужен рейтинг ${product.minCreditScore}`
    : limit.lte(0) ? 'Предел занят долгом'
    : limit.lt(min) ? `Осталось ${money(limit)}, а этот кредит — от ${money(min)}`
    : max.lt(min) ? `Нужен залог от ${money(min.mul(share))} на вкладе, свободно ${money(c.freeSavings.max(0))}`
    : null;
  return { product, min, max, blocked };
}

/** Строка над карточками. Число в ней всегда можно взять хотя бы одним кредитом. */
export function bankOfferText(offers: readonly LoanOffer[], c: LoanConditions): string {
  if (c.refusal) return `Сейчас банк не даст ничего. ${c.refusal}`;
  const best = offers.filter((o) => !o.blocked).reduce<LoanOffer | null>((top, o) => (top && top.max.gte(o.max) ? top : o), null);
  const owed = c.debt.gt(0) ? `вы уже должны ${money(c.debt)}` : '';
  if (best) return `Сейчас банк даст до ${money(best.max)} — «${best.product.name}». Предел общий на все кредиты вместе${owed && `: ${owed}`}.`;
  return owed
    ? `Пока банк не даст: ${owed}, а предел общий на все кредиты вместе. Погасите часть долга.`
    : 'Пока банк не даст ни одного кредита: причина — на карточках ниже.';
}

/** Что не так с введённой суммой; null — годится или поле пустое. */
export function loanAmountProblem(input: string, offer: LoanOffer): string | null {
  // Условия могли измениться, пока кредит выбран: взяли другой, упала касса.
  if (offer.blocked) return `${offer.blocked}.`;
  const amount = D(input || '0');
  if (!input.trim() || amount.eq(0)) return null;
  if (amount.gte(offer.min) && amount.lte(offer.max)) return null;
  return `Этот кредит — от ${money(offer.min)} до ${money(offer.max)}.`;
}
