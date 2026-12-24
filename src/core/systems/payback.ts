/**
 * ОКУПАЕМОСТЬ ЗДАНИЯ — одна формула на всю игру (bigplan 73).
 *
 * «Аналитик» и вкладка «Окупаемость» считали каждый по-своему: цена — следующей копии или первой, рынок —
 * нынешний или базовый, энергия — входит или нет. Про один экстрактор льда они говорили «12 минут» и «4 минуты»,
 * и оба — при полном складе льда, где новый экстрактор не приносит ничего.
 *
 * Правила:
 *  — цена постройки — следующей копии, со всеми множителями, ресурсами и кредитами;
 *  — ресурсы — по базовым ценам рынка: по нынешним совет менялся бы каждую минуту вслед за котировкой;
 *  — единица энергии стоит кредит: по такому курсу её меняют Брокер и «Торговля за энергию» у здания;
 *  — то, чем склад полон, не стоит ничего — ни выпущенное, ни съеденное: лишнего некуда деть, а излишек даром.
 *    В цене постройки оно остаётся ценой: это со склада отдают;
 *  — расход сети (`energyConsumption`) не вычитается: с ним каждый добытчик первой главы был бы «убыточным», хотя
 *    руда нужна заводам, а не рынку. «Окупаемость» показывает его отдельным столбцом.
 */

import type Decimal from 'break_eternity.js';
import { MARKET_BASE_PRICES_BY_RESOURCE } from '../constants/market';
import type { Building, ResourceType } from '../gameTypes';
import { D } from '../math/format';

export type Amounts = Partial<Record<string, Decimal>>;

const ONE = D(1);

function priceOf(resource: string): Decimal | null {
  if (resource === 'energy' || resource === 'credits') return ONE;
  return MARKET_BASE_PRICES_BY_RESOURCE[resource as ResourceType] ?? null;
}

export interface Payback {
  /** Цена постройки, ₡. */
  cost: Decimal;
  /** Выпуск и сырьё, ₡ в секунду. */
  revenue: Decimal;
  input: Decimal;
  profit: Decimal;
  /** null — не окупается. */
  seconds: number | null;
  /** Есть ли у выпуска цена вообще: культура и отходы не продаются. */
  sellable: boolean;
  /** Чем из выпускаемого склад уже полон. */
  fullOutputs: ResourceType[];
}

const NOTHING_FULL: ReadonlySet<string> = new Set();

function worth(amounts: Amounts | undefined, full: ReadonlySet<string> = NOTHING_FULL): Decimal {
  let sum = D(0);
  for (const [resource, amount] of Object.entries(amounts ?? {})) {
    const price = full.has(resource) ? null : priceOf(resource);
    if (price && amount) sum = sum.add(price.mul(amount));
  }
  return sum;
}

/** `cost` — цена следующей копии: ресурсы и `credits`. `full` — чем полон склад (`fullResources`). */
export function buildingPayback(building: Building, cost: Amounts, full: ReadonlySet<string>): Payback {
  const total = worth(cost);
  const revenue = worth(building.production, full);
  const input = worth(building.consumption, full);
  const profit = revenue.sub(input);
  const outputs = Object.entries(building.production ?? {}).flatMap(([resource, amount]) =>
    amount && D(amount).gt(0) && priceOf(resource) ? [resource as ResourceType] : []);
  const seconds = profit.gt(0) && total.gt(0) ? total.div(profit).toNumber() : NaN;
  return {
    cost: total,
    revenue,
    input,
    profit,
    seconds: Number.isFinite(seconds) ? seconds : null,
    sellable: outputs.length > 0,
    fullOutputs: outputs.filter((resource) => full.has(resource)),
  };
}

const isFull = (stock: { amount: Decimal; max: Decimal }): boolean => stock.max.gt(0) && stock.amount.gte(stock.max.mul(0.99));

/**
 * Чем полон склад базы. Энергия — ещё и при балансе в плюсе: накопитель, который разряжается, лишним не бывает
 * (bigplan 71). У ресурса это видно само: убывает — значит, уже не полон.
 */
export function fullResources(
  resources: Partial<Record<string, { amount: Decimal; max: Decimal }>>,
  energyNet: Decimal,
): Set<string> {
  const full = new Set<string>();
  for (const [resource, stock] of Object.entries(resources)) {
    if (stock && isFull(stock) && (resource !== 'energy' || energyNet.gt(0))) full.add(resource);
  }
  return full;
}
