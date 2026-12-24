/**
 * УЛУЧШЕНИЕ КЛЕТКИ: до какого уровня хватит склада, сколько это стоит и сколько ждать.
 *
 * Один расчёт на стор и на кнопку «МАКС» в инспекторе (bigplan 71, Б7): кнопка тратила весь склад на
 * одну работу и ни слова не говорила, какую. Теперь игрок видит то же, что спишет стор.
 */
import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { Building, GameState, ResourceType } from '../gameTypes';
import { upgradeDurationSeconds } from './construction';
import type { Price } from './baseStock';
import { upgradePrice } from './baseStock';
import { productionValuePerSec } from './runPeak';

export const MAX_BUILDING_LEVEL = 500;
/** Потолок времени «МАКС»: на 400 уровней работа встала бы на часы. */
export const MAX_TOTAL_UPGRADE_SECONDS = 300;

export interface UpgradePlan {
  /** Уровень, до которого дойдёт работа. */
  level: number;
  /** Цена всех уровней вместе. */
  price: Price;
  seconds: number;
}

/**
 * Не больше `maxSteps` уровней и пока хватает запаса; null — не хватает и на один.
 * `held` — запас базы, `credits` — ₡ в кассе.
 */
export function planUpgrade(
  building: Building,
  from: number,
  held: (resource: ResourceType) => Decimal,
  credits: Decimal,
  maxSteps: number,
): UpgradePlan | null {
  let price: Price = {};
  let level = from;
  let seconds = 0;
  while (level < MAX_BUILDING_LEVEL && level - from < maxSteps) {
    const next: Price = { ...price };
    for (const [res, amount] of Object.entries(upgradePrice(building, level)) as Array<[keyof Price, Decimal]>) {
      next[res] = (next[res] ?? D(0)).add(amount);
    }
    const affordable = (Object.entries(next) as Array<[keyof Price, Decimal]>).every(([res, amount]) =>
      amount.lte(res === 'credits' ? credits : held(res)),
    );
    if (!affordable) break;
    price = next;
    // Время каждого уровня складывается: «МАКС» — длинная работа, а не мгновенный прыжок.
    seconds += upgradeDurationSeconds(building, level);
    level++;
  }
  if (level === from) return null;
  return { level, price, seconds: maxSteps === 1 ? seconds : Math.min(seconds, MAX_TOTAL_UPGRADE_SECONDS) };
}

/**
 * Клетка, которую дешевле всего довести до уровня `level`: куда ведёт цель «улучшите любое здание до
 * третьего уровня» (bigplan 73). Сначала те, на чей ближайший уровень хватает запаса, — иначе ссылка
 * приводила бы к недоступной кнопке рядом с доступной. null — улучшать нечего.
 */
export function cheapestUpgradeTile(
  state: Pick<GameState, 'grid' | 'buildings' | 'resources' | 'currency'>,
  level: number,
): string | null {
  const byId = new Map(state.buildings.map((b) => [b.id, b]));
  const held = (res: ResourceType) => state.resources[res]?.amount ?? D(0);
  // Клеток тысячи, а видов здания и уровней — десятки: цену считаем один раз на вид и уровень.
  const known = new Map<string, { value: Decimal; payable: boolean }>();
  let best: { key: string; value: Decimal; payable: boolean } | null = null;
  for (const [key, id] of Object.entries(state.grid.tiles)) {
    const building = byId.get(id);
    const from = state.grid.tileLevels?.[key] ?? 1;
    if (!building || from >= level || state.grid.tileJobs?.[key]) continue;
    const name = `${id}:${from}`;
    let price = known.get(name);
    if (!price) {
      let value = D(0);
      for (let step = from; step < level; step++) {
        const next = upgradePrice(building, step);
        value = value.add(next.credits ?? 0).add(productionValuePerSec(next, 1));
      }
      price = { value, payable: planUpgrade(building, from, held, state.currency.credits, 1) !== null };
      known.set(name, price);
    }
    const better =
      !best || (price.payable !== best.payable ? price.payable : price.value.lt(best.value));
    if (better) best = { key, ...price };
  }
  return best?.key ?? null;
}
