/**
 * Контракты в сторе: карточка показывает ровно то, что начислит сдача, а заказ на позднюю
 * продукцию приходит только владельцу работающего завода (аудит 12.2026, п. 105 и 107).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contractMarketOf, useGameStore } from './gameStore';
import { contractCredits, LATE_GOODS_PRICES } from '../core/systems/contracts';
import { analyzeContract } from '../utils/contractHelpers';
import { D } from '../core/math/format';
import { seededRng } from '../core/math/seededRng';
import type { Contract, GridState, ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
const FACTORY = 'streaming_center_mk1';
const KEY = '0,0';

/** Склад с запасом; `max` поднят, чтобы лимит не срезал груз. */
function stockUp() {
  useGameStore.setState((s) => {
    const resources = { ...s.resources };
    const base: Partial<Record<ResourceType, string>> = {};
    for (const res of Object.keys(resources) as ResourceType[]) {
      resources[res] = { ...resources[res], max: resources[res].max.mul(1e5), amount: D(20_000) };
      base[res] = '20000';
    }
    return { resources, grid: { ...s.grid, buffers: { base } }, currency: { ...s.currency, credits: D(0) } };
  });
}
const patchGrid = (patch: Partial<GridState>) => useGameStore.setState((s) => ({ grid: { ...s.grid, ...patch } }));
const patchStock = (res: ResourceType, amount: number, production: number) =>
  useGameStore.setState((s) => ({
    resources: { ...s.resources, [res]: { ...s.resources[res], amount: D(amount), production: D(production) } },
  }));

/** Выдать `n` заказов по одному, как это делает тик. */
function draw(n: number): Contract[] {
  const out: Contract[] = [];
  for (let i = 0; i < n; i++) {
    useGameStore.setState((s) => ({ market: { ...s.market, contracts: [] } }));
    S().generateContract();
    out.push(...S().market.contracts!);
  }
  return out;
}
const isLate = (c: Contract) => Object.keys(c.requirements).some((res) => res in LATE_GOODS_PRICES);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
  vi.spyOn(Math, 'random').mockImplementation(seededRng(2026));
  S().resetGame();
  stockUp();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('сдача', () => {
  it('начисляет ровно то, что показала карточка: с бонусом, без него и под обвал рынка', () => {
    let withBonus = 0;
    for (let i = 0; i < 40; i++) {
      const [contract] = draw(1);
      stockUp();
      useGameStore.setState((s) => ({
        market: { ...s.market, event: { ...s.market.event, multiplier: i % 3 === 0 ? 0.5 : 1 } },
      }));
      vi.advanceTimersByTime((contract.expiresAt - contract.acceptedAt) * (i % 2 ? 0.7 : 0.2));

      const shown = contractCredits(contract, contractMarketOf(S()), Date.now());
      if (shown.bonus.gt(0)) withBonus++;
      S().completeContract(contract.id);

      expect(S().market.contracts).toHaveLength(0);
      expect(S().currency.credits.toNumber()).toBeCloseTo(shown.reward.add(shown.bonus).toNumber(), 6);
      expect(S().currency.credits.gt(0)).toBe(true);
    }
    expect(withBonus).toBeGreaterThan(5);
  });
});

describe('сдача говорит, что получено (bigplan 77)', () => {
  const notices = () => S().galaxies.notifications;
  const give = (patch: Partial<Contract>, id: string): Contract => ({
    id, title: '', description: '', tier: 'easy', requirements: { ore: D(15_000) },
    rewards: { credits: D(10), researchPoints: D(20), influence: D(5) },
    acceptedAt: Date.now() - 60_000, expiresAt: Date.now() + 10_000, ...patch,
  });

  it('уведомление приходит и без надбавки; двоим груза не хватило — сдан один', () => {
    const before = S().currency;
    useGameStore.setState((s) => ({ market: { ...s.market, contracts: [give({}, 'a'), give({}, 'b')] } }));
    expect(S().completeContract(['a', 'b'])).toBe('Контракт сдан: +10 ₡, +20 ОИ, +5 влияния.');
    expect(notices()[0]).toMatchObject({ title: 'Контракт сдан', message: '+10 ₡, +20 ОИ, +5 влияния', routine: true });
    expect(S().market.contracts!.map((c) => c.id)).toEqual(['b']);
    expect(S().currency.credits.sub(before.credits).toNumber()).toBe(10);
    expect(S().stats.contractsCompleted).toBe(1);

    const quiet = notices().length;
    expect(S().completeContract('b')).toBeNull();
    expect(notices()).toHaveLength(quiet);
  });

  it('исполненный и истёкший ордер тоже дают о себе знать — ссылкой на товар', () => {
    useGameStore.setState((s) => ({ currency: { ...s.currency, credits: D(1e6) } }));
    S().placeTradingOrder('steel', 'sell', D(0.01), D(50));
    S().placeTradingOrder('ore', 'buy', D(0.01), D(50));
    useGameStore.setState((s) => ({
      market: { ...s.market, nextUpdateAt: 0, orders: s.market.orders!.map((o) => (o.type === 'buy' ? { ...o, expiresAt: 1 } : o)) },
    }));
    S().tick(0.05);
    expect(S().market.orders).toHaveLength(0);
    const told = Object.fromEntries(notices().map((n) => [n.title, n]));
    expect(told['Ордер исполнен: продано']).toMatchObject({ link: { to: 'market', tab: 'spot', good: 'steel' } });
    expect(told['Ордер истёк: цена не дошла']).toMatchObject({ link: { to: 'market', tab: 'trading', good: 'ore' } });
  });
});

describe('заказ на продукцию позднего завода', () => {
  const build = (level = 1) => patchGrid({ tiles: { [KEY]: FACTORY }, tileLevels: { [KEY]: level }, tileJobs: {}, tileDisabled: {} });
  beforeEach(() => {
    useGameStore.setState((s) => ({ buildings: s.buildings.map((b) => (b.id === FACTORY ? { ...b, count: 1 } : b)) }));
  });

  it('приходит, когда завод работает, и по силам ему за срок', () => {
    build(2);
    const late = draw(80).filter(isLate);
    expect(late.length).toBeGreaterThan(20);
    for (const c of late) {
      expect(Object.keys(c.requirements)).toEqual(['streaming_service']);
      const seconds = (c.expiresAt - c.acceptedAt) / 1000;
      expect(c.requirements.streaming_service!.toNumber()).toBeLessThanOrEqual(0.01 * 2 * seconds);
    }
  });

  it('карточка считает срок по настоящему приходу, а не пишет «не производится»', () => {
    build();
    const [contract] = draw(80).filter(isLate);
    patchStock('streaming_service', 0, 0.01);
    useGameStore.setState((s) => ({ grid: { ...s.grid, buffers: { base: { ...s.grid.buffers.base, streaming_service: '0' } } } }));
    const analysis = analyzeContract(contract, S());
    expect(analysis.perResource[0].willComplete).toBe(true);
    expect(analysis.suggestion).not.toContain('не производится');
  });

  it.each<[string, () => void]>([
    ['завода нет', () => patchGrid({ tiles: {} })],
    ['завод строится', () => { build(); patchGrid({ tileJobs: { [KEY]: { kind: 'build', buildingId: FACTORY, startedAt: Date.now(), duration: 1e9 } } as GridState['tileJobs'] }); }],
    ['завод выключен', () => { build(); patchGrid({ tileDisabled: { [KEY]: true } }); }],
    ['нет сырья', () => { build(); patchStock('satellite', 0, -0.05); }],
    ['в сети нет тока', () => { build(); useGameStore.setState({ energyEfficiency: 0 }); }],
  ])('не приходит: %s', (_name, prepare) => {
    prepare();
    expect(draw(80).filter(isLate)).toHaveLength(0);
  });
});
