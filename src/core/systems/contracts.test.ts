/**
 * Контракты не печатают кредиты и платят не копейки (аудит 12.2026, п. 105 и 107).
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  CONTRACT_TIERS,
  LATE_GOODS_PRICES,
  contractCredits,
  createContract,
  lateGoodsOutput,
  speedBonusText,
  type ContractInput,
  type MarketView,
} from './contracts';
import { buyUnitPrice, marketQuote, tradeTerms } from './marketPrice';
import { MARKET_BASE_PRICES_BY_RESOURCE } from '../constants/market';
import { D, formatNumber } from '../math/format';
import { seededRng } from '../math/seededRng';
import { setTuningOverrides } from '../tuning/tuning';
import type { Building, Contract, ResourceType } from '../gameTypes';

afterEach(() => setTuningOverrides({}));

const prices = (factor = 1) =>
  Object.fromEntries(
    ['ore', 'ice', 'carbon', 'steel'].map((res) => [res, MARKET_BASE_PRICES_BY_RESOURCE[res as 'ore']!.mul(factor)]),
  );
const input = (patch: Partial<ContractInput> = {}): ContractInput => ({
  now: 1_000_000,
  prices: prices(),
  lateOutput: {},
  capOf: () => 1e9,
  ...patch,
});
const market = (patch: Partial<MarketView> = {}): MarketView => ({
  prices: prices(),
  eventMultiplier: 1,
  terms: tradeTerms({ policyTradePrice: 1, sellCredits: 1, tradeMargin: 1 }),
  ...patch,
});
/** Цена груза считается здесь заново, а не берётся у проверяемого модуля. */
const buyCargo = (contract: Contract, m: MarketView) =>
  Object.entries(contract.requirements).reduce(
    (sum, [res, amount]) => sum + buyUnitPrice(marketQuote(m.prices[res]!, m.eventMultiplier), m.terms, res as ResourceType).mul(amount).toNumber(),
    0,
  );
const total = (contract: Contract, m: MarketView, now: number) => {
  const pay = contractCredits(contract, m, now);
  return pay.reward.add(pay.bonus).toNumber();
};

describe('купил груз на рынке базы — сдал', () => {
  it('всегда в минус: любые сроки, политики, события, сдвиг цен и настройки редактора', () => {
    const rnd = seededRng(105);
    const pick = <T,>(list: T[]): T => list[Math.floor(rnd() * list.length)];
    let bonuses = 0;
    let capped = 0;
    for (let i = 0; i < 4000; i++) {
      setTuningOverrides(
        i % 4 === 0
          ? { 'contracts.credit_share': 0.86, 'contracts.speed_bonus_share': pick([0.5, 2, 10]), 'contracts.payout_cap': 0.99 }
          : {},
      );
      const contract = createContract(input({ random: rnd }));
      const now = contract.acceptedAt + rnd() * (contract.expiresAt - contract.acceptedAt);
      const m = market({
        // Обвал до трети цены: с наценкой покупки в 30 % (bigplan 72) потолок выплаты достаётся только при таком.
        prices: prices(0.3 + rnd() * 1.2),
        eventMultiplier: pick([0.5, 0.7, 1, 1.2, 1.5, 1.8]),
        terms: tradeTerms({ policyTradePrice: pick([1, 1.1, 1.25]), sellCredits: pick([1, 1.2, 1.5]), tradeMargin: 1 + rnd() * 2 }),
      });
      const cost = buyCargo(contract, m);
      const paid = total(contract, m, now);
      if (contractCredits(contract, m, now).bonus.gt(0)) bonuses++;
      if (paid < contract.rewards.credits!.toNumber() - 1e-6) capped++;
      expect(paid, `шаг ${i}`).toBeLessThan(cost);
    }
    // Сторож что-то проверяет, только если встречались и бонус, и потолок.
    expect(bonuses).toBeGreaterThan(500);
    expect(capped).toBeGreaterThan(50);
  });

  it('заказ из старого сейва с наградой числом не платит больше цены груза', () => {
    const old: Contract = {
      id: 'old', title: '', description: '', tier: 'easy', acceptedAt: 0, expiresAt: 180_000,
      requirements: { ore: D(25) },
      rewards: { credits: D(100), researchPoints: D(5) },
      speedBonus: { credits: D(50) },
    };
    expect(total(old, market(), 1000)).toBeLessThan(buyCargo(old, market()));
    expect(total(old, market(), 1000)).toBeGreaterThan(0);
  });
});

describe('награда', () => {
  it('в спокойном рынке — 65 % цены груза, с бонусом почти вся цена, но не больше неё', () => {
    const rnd = seededRng(7);
    for (let i = 0; i < 200; i++) {
      const contract = createContract(input({ random: rnd }));
      const cargo = Object.entries(contract.requirements).reduce(
        (sum, [res, amount]) => sum + prices()[res].mul(amount).toNumber(), 0,
      );
      const half = (contract.expiresAt - contract.acceptedAt) / 2;
      expect(total(contract, market(), contract.acceptedAt + half) / cargo).toBeCloseTo(0.65, 6);
      const fast = total(contract, market(), contract.acceptedAt + half - 1) / cargo;
      expect(fast).toBeCloseTo(0.975, 6);
      // Общая биржа продаёт почти по котировке: больше единицы — и груз выгодно купить там.
      expect(fast).toBeLessThan(1);
    }
  });
});

describe('надбавка за скорость словами (bigplan 73)', () => {
  it('называет всё, что прибавится: кредиты, очки исследований и влияние, — и молчит после половины срока', () => {
    const contract = createContract(input({ random: seededRng(7) }));
    const half = (contract.expiresAt - contract.acceptedAt) / 2;
    const { bonus } = contractCredits(contract, market(), contract.acceptedAt);
    const text = speedBonusText(contract, bonus, contract.acceptedAt);
    expect(text).toBe(
      `+${formatNumber(bonus)} ₡, +${formatNumber(contract.speedBonus!.researchPoints!)} очков исследований, ` +
      `+${formatNumber(contract.speedBonus!.influence!)} влияния`,
    );
    expect(speedBonusText(contract, D(0), contract.acceptedAt + half)).toBeNull();
    // Кредиты упёрлись в потолок — остальное всё равно прибавится.
    expect(speedBonusText(contract, D(0), contract.acceptedAt)).toMatch(/^\+[^₡]+ очков исследований, /);
  });
});

describe('груз по складу (bigplan 71)', () => {
  const roomy = (seed: number) => createContract(input({ random: seededRng(seed) }));
  const cramped = (seed: number, cap = 500) => createContract(input({ random: seededRng(seed), capOf: () => cap }));
  const seeds = Array.from({ length: 200 }, (_, i) => i + 1);

  it('обычный заказ просит не больше 80 % вместимости, и пустых заказов нет', () => {
    let cut = 0;
    for (const seed of seeds) {
      const [small, big] = [cramped(seed), roomy(seed)];
      const amounts = Object.values(small.requirements).map(Number);
      expect(amounts.length).toBeGreaterThan(0);
      for (const amount of amounts) {
        expect(amount).toBeGreaterThan(0);
        expect(amount).toBeLessThanOrEqual(400);
      }
      if (Object.values(big.requirements).some((amount) => amount.gt(400))) cut++;
    }
    expect(cut).toBeGreaterThan(50);
  });

  it('урезан груз — урезаны и очки с влиянием: иначе склад новичка превращал бы эпический заказ в подарок', () => {
    for (const seed of seeds) {
      const [small, big] = [cramped(seed), roomy(seed)];
      const sum = (c: Contract) => Object.values(c.requirements).reduce((total, amount) => total + Number(amount), 0);
      const share = sum(small) / sum(big);
      const got = Number(small.rewards.influence);
      expect(got).toBeLessThanOrEqual(Math.max(1, Math.ceil(Number(big.rewards.influence) * share)));
      expect(got).toBeGreaterThanOrEqual(1);
    }
  });

  it('просторный склад и неизвестная вместимость ничего не меняют', () => {
    for (const seed of seeds.slice(0, 40)) {
      expect(cramped(seed, 0).requirements).toEqual(roomy(seed).requirements);
      expect(cramped(seed, 1e7).rewards).toEqual(roomy(seed).rewards);
    }
  });
});

const maker = (patch: Partial<Building> = {}): Building => ({
  id: 'streaming_center_mk1', name: '', description: '', count: 1, costFactor: 1.2, baseCost: {},
  production: { streaming_service: D(0.01) },
  consumption: { computer: D(0.2) },
  ...patch,
} as Building);
const grid = (patch: Partial<Parameters<typeof lateGoodsOutput>[0]> = {}) => ({
  tiles: { '1,1': 'streaming_center_mk1' },
  tileLevels: { '1,1': 3 },
  idle: {},
  efficiency: 1,
  isSupplied: () => true,
  ...patch,
});

describe('заказ на продукцию поздних заводов (п. 107)', () => {
  it('считается по работающим заводам: уровень, энергия, сырьё', () => {
    expect(lateGoodsOutput(grid(), [maker()]).streaming_service).toBeCloseTo(0.03, 9);
    expect(lateGoodsOutput(grid({ efficiency: 0.5 }), [maker()]).streaming_service).toBeCloseTo(0.015, 9);
    expect(lateGoodsOutput(grid({ idle: { '1,1': true } }), [maker()])).toEqual({});
    expect(lateGoodsOutput(grid({ isSupplied: (res) => res !== 'computer' }), [maker()])).toEqual({});
    expect(lateGoodsOutput(grid({ tiles: {} }), [maker()])).toEqual({});
  });

  it('без завода поздних товаров не просят, с заводом — просят, и не больше выпуска за срок', () => {
    const rnd = seededRng(107);
    const isLate = (c: Contract) => Object.keys(c.requirements).some((res) => res in LATE_GOODS_PRICES);
    for (let i = 0; i < 300; i++) expect(isLate(createContract(input({ random: rnd })))).toBe(false);

    const rates = { streaming_service: 0.01, architecture: 0.02, dyson_component: 0.002 };
    let late = 0;
    for (let i = 0; i < 600; i++) {
      const contract = createContract(input({ random: rnd, lateOutput: rates, capOf: () => 5 }));
      if (!isLate(contract)) continue;
      late++;
      for (const [res, amount] of Object.entries(contract.requirements)) {
        const made = rates[res as keyof typeof rates] * CONTRACT_TIERS[contract.tier].durationSeconds;
        expect(amount.toNumber()).toBeLessThanOrEqual(Math.min(5, made * 0.8) + 1e-9);
        expect(amount.toNumber()).toBeGreaterThan(0);
      }
      expect(contract.rewards.credits!.gt(0)).toBe(true);
    }
    expect(late).toBeGreaterThan(200);
    expect(late).toBeLessThan(400);
  });

  it('завод, который за срок не сделает и сотой доли единицы, заказа не получает', () => {
    const contract = createContract(input({ random: seededRng(1), lateOutput: { dyson_component: 1e-6 } }));
    expect(contract.requirements.dyson_component).toBeUndefined();
    expect(Object.keys(contract.requirements).length).toBeGreaterThan(0);
  });
});
