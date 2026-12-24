import { describe, expect, it } from 'vitest';
import type { ContractResourceAnalysis, ResourceType } from '../gameTypes';
import { D } from '../math/format';
import { byContractStage, contractStage, contractTopUp, topUpVerdict, type TopUpView } from './contractOrder';

const row = (resource: ResourceType, needed: number, current: number): ContractResourceAnalysis => ({
  resource, needed: D(needed), current: D(current), remaining: D(needed).sub(current).max(0),
  production: D(0), etaSeconds: 0, willComplete: false, isBottleneck: false,
});
const view = (credits: number, prices: Partial<Record<ResourceType, number>>, cap = 1000): TopUpView => ({
  credits: D(credits),
  capacityOf: () => D(cap),
  buyPriceOf: (r) => (prices[r] === undefined ? null : D(prices[r]!)),
});

describe('«Докупить» у контракта (bigplan 73)', () => {
  it('считает недостающее вверх до целого и называет цену', () => {
    const { offers, total, complete } = contractTopUp([row('ore', 500, 79.4), row('steel', 20, 20)], view(5000, { ore: 2, steel: 9 }));
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ resource: 'ore', refusal: null });
    expect(offers[0].amount.toNumber()).toBe(421);
    expect(total.toNumber()).toBe(842);
    expect(complete).toBe(true);
  });

  it('купленного хватает и у самого края склада', () => {
    const { offers } = contractTopUp([row('ore', 999.5, 10)], view(5000, { ore: 1 }, 999.7));
    expect(offers[0].amount.toNumber()).toBeCloseTo(989.7, 9);
    expect(offers[0].amount.add(10).gte(999.5)).toBe(true);
  });

  it('нет денег, нет места, рынок не продаёт — каждый раз своя причина, и «всё сразу» не обещано', () => {
    expect(contractTopUp([row('ore', 100, 0)], view(150, { ore: 2 })).offers[0].refusal).toMatch(/^Не хватает 50/);
    expect(contractTopUp([row('ore', 2000, 0)], view(1e6, { ore: 2 })).offers[0].refusal).toMatch(/Склад вмещает/);
    expect(contractTopUp([row('titanium' as ResourceType, 5, 0)], view(1e6, {}))).toMatchObject({ offers: [], complete: false });
    // По отдельности по карману, вместе — нет.
    const both = contractTopUp([row('ore', 100, 0), row('ice', 100, 0)], view(150, { ore: 1, ice: 1 }));
    expect(both.offers.map((o) => o.refusal)).toEqual([null, null]);
    expect(both.complete).toBe(false);
  });
});

describe('порядок контрактов (bigplan 73)', () => {
  const none = { offers: [], total: D(0), complete: false };
  it('не успеть, но можно докупить — в середине, а не в конце', () => {
    expect(contractStage({ overallStatus: 'ready' }, none)).toBe('ready');
    expect(contractStage({ overallStatus: 'at_risk' }, none)).toBe('possible');
    expect(contractStage({ overallStatus: 'will_fail' }, none)).toBe('late');
    expect(contractStage({ overallStatus: 'no_room' }, none)).toBe('late');
    expect(contractStage({ overallStatus: 'will_fail' }, { ...none, complete: true })).toBe('possible');
  });

  it('готовые первыми, внутри — чей срок ближе', () => {
    const list = [
      { id: 'c', stage: 'late' as const, expiresAt: 1 },
      { id: 'b', stage: 'possible' as const, expiresAt: 9 },
      { id: 'a2', stage: 'ready' as const, expiresAt: 8 },
      { id: 'a1', stage: 'ready' as const, expiresAt: 5 },
    ];
    expect(list.sort(byContractStage).map((c) => c.id)).toEqual(['a1', 'a2', 'b', 'c']);
  });

  it('говорит, когда докупать невыгодно', () => {
    expect(topUpVerdict(D(300), D(120))).toMatch(/на 180 ₡ дороже/);
    expect(topUpVerdict(D(20), D(120))).toMatch(/останется 100 ₡/);
    expect(topUpVerdict(D(0), D(120))).toBeNull();
  });
});
