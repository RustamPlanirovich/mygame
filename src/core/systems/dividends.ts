/**
 * ДИВИДЕНДЫ ПО АКЦИЯМ: сколько выплатить и когда.
 *
 * ЗАЧЕМ ОТДЕЛЬНЫЙ МОДУЛЬ. Расчёт жил в financeStore.processDividends, и аудит 12.2026 (п. 40)
 * нашёл в нём две беды, которые прикрывали друг друга:
 *
 * 1. Таймер обнулялся при каждой загрузке игры. Выплата раз в 7 дней, поэтому у того, кто
 *    заходит хотя бы раз в неделю, она не наступала НИКОГДА.
 * 2. Ставка бумаги (0.5–6%) подписана как «годовая», а платится целиком каждую неделю. Одна
 *    починка таймера дала бы ×4.6 в год на любой сумме.
 *
 * ЧТО ТЕПЕРЬ. Ставка честно называется недельной, а приносит доход только портфель до
 * `principalCap` — тот же приём, что у вклада (savingsInterest.ts).
 */
import type Decimal from 'break_eternity.js';
import { D } from '../math/format';

/**
 * Потолок недельной ставки. Зеркало DIV_YIELD_CAP сервера (server/market-sim/engine.js); нужен и
 * здесь, потому что прогноз дивидендов может прийти от внешнего ИИ, а он не обязан знать меру.
 */
export const DIVIDEND_YIELD_CAP = 0.06;

export interface DividendPosition {
  stockId: string;
  /** Стоимость позиции по текущей цене. */
  value: Decimal;
  /** Ставка за неделю, доля. */
  weeklyYield: number;
}

export interface DividendResult {
  total: Decimal;
  byStock: Map<string, Decimal>;
}

/** Ставка, пригодная к выплате: мусор и отрицательное — ноль, сверх потолка — потолок. */
export function clampDividendYield(raw: unknown): number {
  return typeof raw === 'number' && raw > 0 ? Math.min(raw, DIVIDEND_YIELD_CAP) : 0;
}

/** Одна недельная выплата. Потолок срезает все бумаги пропорционально, а не «кто первый в списке». */
export function computeDividends(positions: readonly DividendPosition[], principalCap: Decimal): DividendResult {
  const paying = positions
    .map((p) => ({ ...p, weeklyYield: clampDividendYield(p.weeklyYield) }))
    .filter((p) => p.weeklyYield > 0 && p.value.gt(0));
  const principal = paying.reduce((sum, p) => sum.add(p.value), D(0));
  const share = principal.gt(principalCap) ? principalCap.div(principal) : D(1);

  const byStock = new Map<string, Decimal>();
  let total = D(0);
  for (const p of paying) {
    const amount = p.value.mul(share).mul(p.weeklyYield);
    byStock.set(p.stockId, amount);
    total = total.add(amount);
  }
  return { total, byStock };
}

/**
 * Пора ли платить. `nextLastPayout` — новое значение таймера, null — период ещё не закрылся.
 *
 * За долгое отсутствие платится ОДНА неделя, остальные сгорают: иначе заброшенная на год база
 * встречала бы игрока 52 выплатами. Остаток неполной недели не съедается.
 */
export function dividendTimer(lastPayout: number, now: number, intervalMs: number): { due: boolean; nextLastPayout: number | null } {
  const elapsed = now - lastPayout;
  // Часы игрока ушли назад: таймер «из будущего» молчал бы годами.
  if (elapsed < 0) return { due: false, nextLastPayout: now };
  if (elapsed < intervalMs) return { due: false, nextLastPayout: null };
  return { due: true, nextLastPayout: now - (elapsed % intervalMs) };
}
