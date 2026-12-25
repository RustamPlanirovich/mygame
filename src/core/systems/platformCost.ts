/**
 * ЦЕНА ПЛАТФОРМЫ И ЕЁ РЕМОНТА (bigplan 71, А8 и Б31).
 *
 * Числа стояли прямо в сторе и второй раз — в панели: кнопка обещала одну сумму, списывалась своя, а
 * ремонт вовсе показывал только ставку за единицу. Теперь панель, вопрос перед оплатой и списание
 * читают одно и то же.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import { balanceNumber } from '../tuning/balance';

export const PLATFORM_CREDIT_COST = balanceNumber({
  key: 'platform.credit_cost',
  group: 'Платформы',
  section: 'Цена',
  label: 'Постройка платформы, кредиты',
  unit: '₡',
  default: 50_000,
  min: 0,
  max: 1e12,
  step: 1000,
});
export const PLATFORM_INFLUENCE_COST = balanceNumber({
  key: 'platform.influence_cost',
  group: 'Платформы',
  section: 'Цена',
  label: 'Постройка платформы, влияние',
  default: 1000,
  min: 0,
  max: 1e9,
  step: 100,
});

/** С чем платформа появляется: отсюда берут и постройка, и прогноз «сколько турелей понадобится». */
export const NEW_PLATFORM_HULL = { hp: 1000, armor: 200 } as const;

const repairRate = (part: string, label: string, value: number) =>
  balanceNumber({
    key: `platform.repair_${part}`,
    group: 'Платформы',
    section: 'Цена',
    label: `Ремонт: ${label}`,
    unit: '₡ за единицу',
    default: value,
    min: 0,
    max: 1e6,
    step: 1,
  });
const REPAIR_RATE = {
  hull: repairRate('hull', 'корпус', 10),
  armor: repairRate('armor', 'броня', 5),
  shield: repairRate('shield', 'щит', 3),
};

export type PlatformRepairPart = keyof typeof REPAIR_RATE;
export type PlatformRepairType = PlatformRepairPart | 'all';

/** Прочность платформы: числа или строки из старого сейва тоже годятся. */
export interface PlatformDurability {
  hp: Decimal;
  maxHp: Decimal;
  armor: Decimal;
  maxArmor: Decimal;
  shieldHp: Decimal;
  shieldMaxHp: Decimal;
}

/** Во что обойдётся довести до полного корпус, броню, щит или всё сразу. */
export function platformRepairCost(platform: PlatformDurability, type: PlatformRepairType): Decimal {
  const missing: Record<PlatformRepairPart, Decimal> = {
    hull: D(platform.maxHp).sub(D(platform.hp)),
    armor: D(platform.maxArmor).sub(D(platform.armor)),
    shield: D(platform.shieldMaxHp).sub(D(platform.shieldHp)),
  };
  let total = D(0);
  for (const part of Object.keys(missing) as PlatformRepairPart[]) {
    if (type !== 'all' && type !== part) continue;
    total = total.add(missing[part].max(D(0)).mul(REPAIR_RATE[part].get()));
  }
  return total;
}

export interface RepairOffer {
  type: PlatformRepairType;
  cost: Decimal;
}

/**
 * Что предложить на карточке: одна «Починить» за всё, а части — только когда повреждена не одна. Раньше
 * «Корпус» и «Всё» стояли рядом с одной и той же ценой (bigplan 73). `null` — чинить нечего.
 */
export function repairOffers(platform: PlatformDurability): { all: RepairOffer; parts: RepairOffer[] } | null {
  const parts = (Object.keys(REPAIR_RATE) as PlatformRepairPart[])
    .map((type) => ({ type, cost: platformRepairCost(platform, type) }))
    .filter(({ cost }) => cost.gt(0));
  if (parts.length === 0) return null;
  return { all: { type: 'all', cost: platformRepairCost(platform, 'all') }, parts: parts.length > 1 ? parts : [] };
}

export type PlatformUpgradeType = 'defense' | 'mining' | 'storage';

const UPGRADE_BASE_COST: Record<PlatformUpgradeType, number> = { defense: 10_000, mining: 15_000, storage: 8000 };

/** Цена следующего уровня. Формула стояла и в сторе, и в панели: разойдись они — кнопка обещала бы не ту сумму. */
export const platformUpgradeCost = (type: PlatformUpgradeType, level: number): number =>
  Math.floor(UPGRADE_BASE_COST[type] * 1.5 ** level);
