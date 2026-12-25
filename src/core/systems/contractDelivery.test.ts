/** Сдача контрактов: одному грузу — один контракт, а текст называет ровно то, что начислено (bigplan 77). */
import { describe, expect, it } from 'vitest';
import type { Contract, ResourceType } from '../gameTypes';
import { D } from '../math/format';
import { deliverContracts, deliveryText } from './contractDelivery';
import { cargoSellValue } from './contracts';
import { tradeTerms } from './marketPrice';

const NOW = 1_000_000;
const market = {
  prices: { ore: D(2), steel: D(15) },
  eventMultiplier: 1,
  terms: tradeTerms({ policyTradePrice: 1, sellCredits: 1, tradeMargin: 1.5 }),
};
const contract = (id: string, requirements: Contract['requirements'], patch: Partial<Contract> = {}): Contract => ({
  id,
  title: '',
  description: '',
  tier: 'easy',
  requirements,
  rewards: { credits: D(100), researchPoints: D(20), influence: D(5) },
  speedBonus: { credits: D(50), researchPoints: D(10), influence: D(2.5) },
  acceptedAt: NOW - 60_000,
  expiresAt: NOW + 10_000,
  ...patch,
});
const fresh = { acceptedAt: NOW - 1000, expiresAt: NOW + 60_000 };
const deliver = (contracts: Contract[], have: Partial<Record<ResourceType, number>>) =>
  deliverContracts({ contracts, haveOf: (r) => D(have[r] ?? 0), market, now: NOW });

describe('сдача контрактов', () => {
  it('груза хватает не всем: сдаётся, на что хватило, и склад не уходит в минус', () => {
    const out = deliver([contract('a', { ore: D(300) }), contract('b', { ore: D(300), steel: D(5) }), contract('c', { ore: D(100) })], { ore: 450, steel: 5 });
    expect(out.done.map((c) => c.id)).toEqual(['a', 'c']);
    expect(out.cargo.ore!.toNumber()).toBe(400);
    expect(out.cargo.steel).toBeUndefined();
    expect(out.credits.toNumber()).toBe(200);
  });

  it('сообщает и без надбавки, и с нею — одной суммой', () => {
    const cargo = { ore: D(300) };
    expect(deliveryText(deliver([contract('a', cargo)], { ore: 300 }))).toEqual({ title: 'Контракт сдан', message: '+100 ₡, +20 ОИ, +5 влияния' });
    expect(deliveryText(deliver([contract('a', cargo, fresh)], { ore: 300 }))).toEqual({
      title: 'Контракт сдан',
      message: '+150 ₡, +30 ОИ, +7.50 влияния — с надбавкой за скорость',
    });
    expect(deliveryText(deliver([contract('a', cargo, fresh), contract('b', cargo)], { ore: 600 }))).toEqual({
      title: 'Сдано 2 контракта',
      message: '+250 ₡, +50 ОИ, +12.5 влияния — с надбавкой за скорость',
    });
  });

  it('что дала бы «Торговля» за тот же груз — по цене продажи игрока', () => {
    expect(cargoSellValue(contract('a', { ore: D(100), steel: D(10) }), market)!.toNumber()).toBeCloseTo((200 + 150) * 1.5, 9);
    expect(cargoSellValue(contract('a', { streaming_service: D(3) }), market)).toBeNull();
  });
});
