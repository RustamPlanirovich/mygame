/**
 * ПРОЦЕНТЫ ПО СБЕРЕГАТЕЛЬНОМУ СЧЁТУ.
 *
 * ЗАЧЕМ ОТДЕЛЬНЫЙ МОДУЛЬ. Раньше расчёт жил прямо в `financeStore.processInterest` и был
 * такой: `savings × (1 + rate)^periods`, где `periods` — ВСЁ настенное время с последнего
 * начисления, а `rate` = 0.02 за пятиминутку. Три беды сразу:
 *
 * 1. Ставка 2% за 5 минут — это ×300 в сутки и `Infinity` годовых (панель так и печатала:
 *    `Math.pow(1.02, 105120)` не влезает в double). Вклад 500 000 ₡, пролежавший 20 суток,
 *    превращался в 2·10⁵⁵ ₡ — больше, чем стоит вся остальная игра.
 * 2. Начисление шло по `Date.now()` без потолка, тогда как офлайн-ДОБЫЧА ограничена
 *    12 часами (`OFFLINE_MAX_SECONDS`). Закрытая вкладка приносила банку больше, чем база.
 * 3. Сложный процент на ВЕСЬ баланс — экспонента, которая обгоняет любое производство:
 *    снятые деньги уходят в игровые кредиты, так что это был генератор бесконечных ₡.
 *
 * ЧТО ТЕПЕРЬ. Проценты — линейный доход с ограниченного тела вклада: капает только на
 * первые `principalCap` кредитов. Вклад остаётся полезным инструментом раннего и среднего
 * этапа (гарантированный доход без риска биржи) и не превращается в замену фабрике.
 * Потолок отсутствия — тот же, что у офлайн-добычи.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';

export interface SavingsInterestInput {
  /** Текущий баланс сберегательного счёта. */
  savings: Decimal;
  /** Ставка за ОДИН период (0.0005 = 0.05% за 5 минут), не годовая. */
  ratePerPeriod: number;
  /** Тело вклада, на которое вообще капают проценты. */
  principalCap: Decimal;
  /** Сколько прошло с последнего начисления, мс. */
  elapsedMs: number;
  /** Длина периода начисления, мс. */
  intervalMs: number;
  /** Потолок зачтённого отсутствия, мс (равен офлайн-потолку добычи). */
  maxElapsedMs: number;
}

export interface SavingsInterestResult {
  /** Проценты к начислению. */
  interest: Decimal;
  /** Сколько периодов оплачено. */
  periods: number;
  /** Сколько периодов срезал потолок отсутствия — для подписи игроку. */
  skippedPeriods: number;
  /**
   * Сколько времени зачтено, мс: на это двигается `lastInterestPaid`. Остаток меньше
   * периода НЕ съедается — раньше `lastInterestPaid = now` выбрасывал его, и при частых
   * вызовах (цикл дёргает начисление раз в 5 секунд) проценты недоплачивались.
   */
  consumedMs: number;
}

/**
 * Чистый расчёт. Ничего не начисляет и не решает, когда его вызывать: `periods === 0`
 * означает «период ещё не закрылся, состояние не трогаем».
 */
export function computeSavingsInterest(input: SavingsInterestInput): SavingsInterestResult {
  const { savings, ratePerPeriod, principalCap, elapsedMs, intervalMs, maxElapsedMs } = input;

  const none: SavingsInterestResult = {
    interest: D(0),
    periods: 0,
    skippedPeriods: 0,
    consumedMs: 0,
  };

  // Защита от мусора в сейве: интервал 0 дал бы Infinity периодов, часы «в будущем» — минус.
  if (!Number.isFinite(elapsedMs) || elapsedMs < intervalMs || intervalMs <= 0) return none;
  if (savings.lte(0) || ratePerPeriod <= 0) {
    // Времени всё равно прошло — вернуть его надо, иначе оно копится и «выстрелит» позже.
    return { ...none, consumedMs: Math.floor(elapsedMs / intervalMs) * intervalMs };
  }

  const elapsedPeriods = Math.floor(elapsedMs / intervalMs);
  const maxPeriods = Math.max(0, Math.floor(maxElapsedMs / intervalMs));
  const periods = Math.min(elapsedPeriods, maxPeriods);
  const skippedPeriods = elapsedPeriods - periods;

  // Проценты только на тело вклада до потолка: дальше доход перестаёт расти.
  const principal = savings.gt(principalCap) ? principalCap : savings;
  const interest = principal.mul(ratePerPeriod).mul(periods);

  return {
    interest,
    periods,
    skippedPeriods,
    // Отброшенное потолком время именно СГОРАЕТ: иначе оно осталось бы долгом банка и
    // выплатилось бы следующими вызовами, то есть потолка бы не было.
    consumedMs: elapsedPeriods * intervalMs,
  };
}
