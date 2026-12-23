/**
 * КАПИТАЛ АВТОТРЕЙДЕРА: что он заработал, что потерял и что отложил на вклад.
 *
 * Аудит 12.2026, п. 133: прибылью считалось любое изменение расчётного счёта между циклами.
 * Купил бумагу — «убыток» на всю сумму покупки, игрок пополнил счёт — «прибыль», и его же деньги
 * уезжали на сберегательный. Прибыль и убыток бывают только у ЗАКРЫТОЙ сделки, поэтому всё здесь
 * считается от результата продажи, а баланс счёта в расчёте не участвует.
 */
import type Decimal from 'break_eternity.js';
import { D } from '../math/format';

export interface TraderCapital {
  /** Сколько трейдеру позволено держать в сделках. */
  tradingCapital: string;
  /** Заработанное, но ещё не переведённое на вклад. */
  frozenProfit: string;
  /** Потерянное с начала цикла. */
  accumulatedLoss: string;
  /** Прибыль минус убытки по всем закрытым сделкам. */
  totalProfitLoss: string;
  /** Переведено на вклад за всё время. */
  totalSavedToSavings: string;
}

/** Доля прибыли, на которую растёт торговый капитал; остальное замораживается. */
const PROFIT_TO_CAPITAL = 0.1;
/** Заработок уходит на вклад, когда достигнет стольких торговых капиталов. */
const UNFREEZE_MULTIPLIER = 3;

/** Учесть результат закрытой сделки. */
export function recordClosedTrade<T extends TraderCapital>(stats: T, profit: Decimal): T {
  const totalProfitLoss = D(stats.totalProfitLoss).add(profit).toString();
  if (profit.lte(0)) {
    return { ...stats, totalProfitLoss, accumulatedLoss: D(stats.accumulatedLoss).add(profit.abs()).toString() };
  }
  const toCapital = profit.mul(PROFIT_TO_CAPITAL);
  return {
    ...stats,
    totalProfitLoss,
    tradingCapital: D(stats.tradingCapital).add(toCapital).toString(),
    frozenProfit: D(stats.frozenProfit).add(profit.sub(toCapital)).toString(),
  };
}

/**
 * Пора ли переводить заработок на вклад; null — рано. Потерянное сначала возвращается в торговый
 * капитал, на вклад идёт остаток. Применять `next`, только если перевод `toSavings` прошёл.
 */
export function planUnfreeze<T extends TraderCapital>(stats: T): { toSavings: Decimal; next: T } | null {
  const frozen = D(stats.frozenProfit);
  const capital = D(stats.tradingCapital);
  if (frozen.lte(0) || frozen.lt(capital.mul(UNFREEZE_MULTIPLIER))) return null;

  const loss = D(stats.accumulatedLoss);
  const toSavings = frozen.sub(loss).max(0);
  return {
    toSavings,
    next: {
      ...stats,
      tradingCapital: capital.add(loss.min(frozen)).toString(),
      frozenProfit: '0',
      accumulatedLoss: '0',
      totalSavedToSavings: D(stats.totalSavedToSavings).add(toSavings).toString(),
    },
  };
}
