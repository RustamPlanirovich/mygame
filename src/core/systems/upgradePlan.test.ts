import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import type { Building } from '../gameTypes';
import { MAX_BUILDING_LEVEL, MAX_TOTAL_UPGRADE_SECONDS, planUpgrade } from './upgradePlan';
import { upgradeDurationSeconds } from './construction';
import { upgradePrice } from './baseStock';

const smelter = { id: 'x', baseCost: { ore: D(100) }, creditCost: D(10), count: 1 } as unknown as Building;
const have = (ore: number) => () => D(ore);

describe('до какого уровня хватит склада (bigplan 71, Б7)', () => {
  const one = upgradePrice(smelter, 1).ore!.toNumber();
  const two = one + upgradePrice(smelter, 2).ore!.toNumber();

  it('останавливается там, где кончается ресурс, и цена — сумма всех уровней', () => {
    const plan = planUpgrade(smelter, 1, have(two + 1), D(1e6), 500)!;
    expect(plan.level).toBe(3);
    expect(plan.price.ore!.toNumber()).toBeCloseTo(two, 6);
    expect(plan.seconds).toBeCloseTo(upgradeDurationSeconds(smelter, 1) + upgradeDurationSeconds(smelter, 2), 6);
  });

  it('кредиты держат так же, как ресурс', () => {
    expect(planUpgrade(smelter, 1, have(1e9), upgradePrice(smelter, 1).credits!, 500)!.level).toBe(2);
    expect(planUpgrade(smelter, 1, have(1e9), D(1), 500)).toBeNull();
  });

  it('один шаг — ровно один уровень; выше потолка не идёт; срок «МАКС» ограничен', () => {
    expect(planUpgrade(smelter, 1, have(1e9), D(1e9), 1)!.level).toBe(2);
    expect(planUpgrade(smelter, MAX_BUILDING_LEVEL, have(1e30), D(1e30), 1)).toBeNull();
    const all = planUpgrade(smelter, 1, () => D('1e60'), D('1e60'), MAX_BUILDING_LEVEL)!;
    expect(all.level).toBe(MAX_BUILDING_LEVEL);
    expect(all.seconds).toBe(MAX_TOTAL_UPGRADE_SECONDS);
  });
});
