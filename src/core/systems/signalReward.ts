/**
 * ЧТО ПРИНОСИТ СИГНАЛ: награда считается от обычного выпуска базы (bigplan 77).
 *
 * Бралась скорость, с которой сейчас растёт склад, — а у полного склада она ноль. Полные склады для idle-базы норма,
 * поэтому «Тайник» обещал пять видов ресурсов и приносил по 0.04 штуки. Полный склад считаем так, будто место есть:
 * это тот же расчёт, по которому шапка пишет «теряется N ₡/с» (productionHold.ts).
 */
import type Decimal from 'break_eternity.js';
import { MARKET_BASE_PRICES_BY_RESOURCE } from '../constants/market';
import type { ResourceType } from '../gameTypes';
import { D } from '../math/format';
import { fieldPower, fieldProduction, type LiveProductionState } from './liveProduction';
import { activityPlan, solveActivity, stockLimits } from './productionActivity';
import { isStorageFull } from './storageAlarm';

/** Сколько ресурса прибавлялось бы в секунду, будь на складах место: выпуск минус расход. `gross` — без вычета расхода. */
function freeOutput(state: LiveProductionState): Record<'now' | 'free' | 'gross', Map<ResourceType, number>> {
  const plan = activityPlan(fieldProduction(state));
  const { full, empty } = stockLimits(plan, (r) => state.resources[r]);
  const { efficiency, powerOf } = fieldPower(state);
  const run = (limits: readonly boolean[]) => {
    const { made, eaten } = solveActivity(plan, { full: limits, empty, power: powerOf(efficiency) });
    const rates = (of: (i: number) => number) => new Map(plan.resources.map((r, i) => [r, Math.max(0, of(i))]));
    return { net: rates((i) => made[i] - eaten[i]), gross: rates((i) => made[i]) };
  };
  const roomy = run(full.map(() => false));
  return { now: run(full).net, free: roomy.net, gross: roomy.gross };
}

/**
 * Сколько база выпускает в секунду, без вычета того, что съедают её же заводы (bigplan 80): по нему растут подарки
 * событий. Прирост склада для этого не годится — у базы, которая всю руду переплавляет, он ноль.
 */
export function grossOutput(state: LiveProductionState, boosted: number): Partial<Record<ResourceType, number>> {
  return Object.fromEntries([...freeOutput(state).gross].map(([r, rate]) => [r, rate / boosted]));
}

/**
 * Обычный выпуск базы в секунду. Буст «×7» длится полминуты, а «Тайник» под ним выдал бы пять минут семикратного:
 * два нажатия подряд стоили бы получаса игры, — поэтому действующий буст вычитается.
 */
export function ordinaryOutput(state: LiveProductionState, boosted: number): Partial<Record<ResourceType, Decimal>> {
  const { free } = freeOutput(state);
  const rates: Partial<Record<ResourceType, Decimal>> = {};
  for (const [id, stock] of Object.entries(state.resources)) {
    const resource = id as ResourceType;
    // Место есть — верим складу: он знает и то, чего поле не видит (караваны, автопродажу).
    const rate = resource !== 'energy' && isStorageFull(stock) ? D(free.get(resource) ?? 0) : stock.production;
    rates[resource] = rate.div(boosted);
  }
  return rates;
}

/** Меньше этой доли выпуска доходит до складов — множить почти нечего. */
const HELD_SHARE = 0.1;

/** Склады забиты так, что буст производства ничего заметного не прибавит. */
export function boostIsWasted(state: LiveProductionState): boolean {
  const { now, free } = freeOutput(state);
  const worth = (rates: Map<ResourceType, number>) =>
    [...rates].reduce((sum, [r, rate]) => sum + rate * (MARKET_BASE_PRICES_BY_RESOURCE[r]?.toNumber() ?? 0), 0);
  const whole = worth(free);
  return whole > 0 && worth(now) < whole * HELD_SHARE;
}
