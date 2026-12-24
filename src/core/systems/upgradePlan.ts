/**
 * УЛУЧШЕНИЕ КЛЕТКИ: до какого уровня хватит склада, сколько это стоит и сколько ждать.
 *
 * Один расчёт на стор и на кнопку «МАКС» в инспекторе (bigplan 71, Б7): кнопка тратила весь склад на
 * одну работу и ни слова не говорила, какую. Теперь игрок видит то же, что спишет стор.
 */
import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { Building, ResourceType } from '../gameTypes';
import { upgradeDurationSeconds } from './construction';
import type { Price } from './baseStock';
import { upgradePrice } from './baseStock';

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
