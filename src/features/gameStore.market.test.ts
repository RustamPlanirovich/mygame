/**
 * Рынок базы и шаг игры на настоящем сторе (аудит 12.2026).
 *
 * Два свойства, ради которых файл заведён:
 *  - купить и продать с прибылью из ничего нельзя ни одним из способов продажи: руками,
 *    автопродажей здания, Брокером, лимитным ордером (п. 27, 32, 58, 130);
 *  - шаг не падает и считает производство по тому, что база выпустила на деле, на любом уровне
 *    здания и при любой длине шага (п. 4, 59, 139, 153, 154, 157).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { getBasePos } from '../core/systems/baseGrid';
import { MARKET_EVENTS } from '../core/systems/baseMarket';
import { baseBrokerMeter, brokerSales } from '../core/systems/broker';
import { D } from '../core/math/format';
import { POLICIES } from '../core/constants/policies';
import { upgradeCost } from '../core/constants/progression';
import { seededRng } from '../core/math/seededRng';
import type { DemonId, PolicyId, ResourceType, TechnologyId, TradingOrder, UpgradeId } from '../core/gameTypes';

const S = () => useGameStore.getState();
const set = useGameStore.setState;
const FAR = 9e15;

const base = (r: ResourceType) => D(S().grid.buffers.base?.[r] ?? 0);
const credits = () => S().currency.credits;
const setBase = (patch: Partial<Record<ResourceType, number | string>>) =>
  set((s) => {
    const values = Object.fromEntries(Object.entries(patch).map(([r, v]) => [r, String(v)]));
    const resources = { ...s.resources };
    for (const [r, v] of Object.entries(values)) {
      resources[r as ResourceType] = { ...resources[r as ResourceType], amount: D(v) };
    }
    return { resources, grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ...values } } } };
  });
const setLevels = (patch: Partial<Record<UpgradeId, number>>) =>
  set((s) => ({ research: { ...s.research, levels: { ...s.research.levels, ...patch } } }));
const setPolicies = (activePolicies: PolicyId[]) => set((s) => ({ politics: { ...s.politics, activePolicies } }));
const setEvent = (multiplier: number) =>
  set((s) => ({ market: { ...s.market, event: { ...s.market.event, multiplier } } }));

/** Готовые здания без очереди стройки. Координаты — смещения от базы. */
function place(tiles: Array<[number, number, string]>, level = 1): string[] {
  const b = getBasePos(S().grid);
  const keys = tiles.map(([dx, dy]) => `${b.x + dx},${b.y + dy}`);
  set((s) => {
    const nextTiles = { ...s.grid.tiles };
    const tileLevels = { ...(s.grid.tileLevels ?? {}) };
    const deposits = { ...(s.grid.deposits ?? {}) };
    tiles.forEach(([, , id], i) => {
      nextTiles[keys[i]] = id;
      tileLevels[keys[i]] = level;
      delete deposits[keys[i]];
    });
    const counts = Object.values(nextTiles);
    return {
      grid: { ...s.grid, tiles: nextTiles, tileLevels, deposits, tileJobs: {} },
      buildings: s.buildings.map((x) => ({ ...x, count: counts.filter((id) => id === x.id).length })),
    };
  });
  return keys;
}
const step = (n: number, dt = 0.05, each?: () => void) => {
  for (let i = 0; i < n; i++) {
    each?.();
    vi.advanceTimersByTime(dt * 1000);
    S().tick(dt);
  }
};
const enableDemon = (id: DemonId) =>
  set((s) => ({ demons: { ...s.demons, active: { ...s.demons.active, [id]: true } } }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-23T12:00:00Z'));
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  S().resetGame();
  // Рынок, волны и события стоят: меняется только то, что проверяет тест. Пик и артефакты
  // resetGame не трогает — без сброса здесь они переезжали бы из соседнего теста.
  set((s) => ({
    prestige: { ...s.prestige, runPeakValuePerSec: D(0) },
    artifacts: { ...s.artifacts, discovered: [], equipped: [] },
    market: { ...s.market, nextUpdateAt: FAR },
    combat: { ...s.combat, nextWaveAt: FAR },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('купить и продать из ничего нельзя', () => {
  it('ручной круг убыточен при случайных политиках, «Марже» и событии рынка', () => {
    const rnd = seededRng(7);
    const ids = Object.keys(POLICIES) as PolicyId[];
    for (let i = 0; i < 200; i++) {
      setPolicies(ids.filter(() => rnd() < 0.2));
      setLevels({ trade_margin: Math.floor(rnd() * 11) });
      setEvent(MARKET_EVENTS[Math.floor(rnd() * MARKET_EVENTS.length)].multiplier);
      setBase({ steel: 0 });
      set((s) => ({ currency: { ...s.currency, credits: D(1000) } }));

      S().buyResource('steel', 5);
      expect(base('steel').gt(0)).toBe(true);
      S().sellResource('steel', 1000);
      expect(credits().lt(1000), S().politics.activePolicies.join('+')).toBe(true);
    }
  });

  it.each([
    ['без бонусов', [], 0, 1],
    ['кризис', [], 0, 0.5],
    ['«Маржа» 10', [], 10, 1],
    ['всё сразу', ['free_market', 'export_economy'], 10, 0.5],
  ] as Array<[string, PolicyId[], number, number]>)(
    'купил руками — продал автопродажей и Брокером: %s',
    (_name, policies, margin, event) => {
      const keys = place([[1, 0, 'generator_mk1'], [1, 1, 'steel_smelter_mk1'], [2, 1, 'steel_smelter_mk1'], [2, 0, 'steel_smelter_mk1']]);
      setPolicies(policies);
      setLevels({ trade_margin: margin });
      setEvent(event);
      enableDemon('smart_broker');
      set((s) => ({ currency: { ...s.currency, credits: D(1e5) } }));
      setBase({ ore: 0, carbon: 0, energy: 1000 });
      step(1);
      for (const key of keys.slice(1)) {
        S().updateAutoSell(key, { enabled: true, resource: 'steel', threshold: 50, keepAmount: '0' });
      }
      const cap = S().resources.steel.max;
      setBase({ steel: cap.toString() });
      // Стартовый запас стали стоит денег — считаем его выручкой, а не прибылью круга.
      const start = credits();

      let spent = D(0);
      let bought = D(0);
      for (let second = 0; second < 60; second++) {
        const before = credits();
        const had = base('steel');
        S().buyResource('steel', cap);
        spent = spent.add(before.sub(credits()));
        bought = bought.add(base('steel').sub(had));
        step(20, 0.05, () => setBase({ energy: 1000 }));
      }
      const sold = cap.add(bought).sub(base('steel'));
      const earned = credits().sub(start).add(spent);
      expect(sold.gt(50)).toBe(true);
      // Средняя цена продажи строго ниже средней цены покупки.
      expect(earned.div(sold).lt(spent.div(bought))).toBe(true);
    },
  );
});

describe('чем торгует «Торговля» (bigplan 73)', () => {
  const openTech = (...ids: TechnologyId[]) =>
    set((s) => ({
      prestige: { ...s.prestige, prestigeCount: 5 },
      research: { ...s.research, technologies: { ...s.research.technologies, ...Object.fromEntries(ids.map((id) => [id, true])) } },
    }));

  it('бензин со склада продаётся руками по цене рынка, даже если его производство закрыто', () => {
    setBase({ gasoline: 300 });
    const before = credits();
    S().sellResource('gasoline', 100);
    expect(base('gasoline').toNumber()).toBe(200);
    const quote = S().market.prices.gasoline.mul(S().market.event.multiplier);
    expect(credits().sub(before).toNumber()).toBeCloseTo(quote.toNumber() * 100, 6);
  });

  it('пластик покупается только после своей технологии — и руками, и ордером, и докупкой здания', () => {
    set((s) => ({ currency: { ...s.currency, credits: D(1e5) } }));
    const attempt = () => {
      setBase({ plastic: 0 });
      set((s) => ({ market: { ...s.market, orders: [] } }));
      S().buyResource('plastic', 10);
      S().placeTradingOrder('plastic', 'buy', D(5), D(10));
      S().setTileMarketPolicy('1,1', 'plastic', { import: true });
      return {
        bought: base('plastic').toNumber(),
        orders: S().market.orders!.length,
        policy: Boolean(S().grid.marketPolicy?.['1,1']?.plastic?.import),
      };
    };
    const before = credits();
    expect(attempt()).toEqual({ bought: 0, orders: 0, policy: false });
    expect(credits().eq(before)).toBe(true);

    openTech('advanced_processing');
    expect(attempt()).toEqual({ bought: 10, orders: 1, policy: true });
  });

  it('выключить докупку закрытого ресурса можно всегда', () => {
    set((s) => ({ grid: { ...s.grid, marketPolicy: { '1,1': { plastic: { import: true } } } } }));
    S().setTileMarketPolicy('1,1', 'plastic', { import: false });
    expect(S().grid.marketPolicy?.['1,1']?.plastic?.import).toBe(false);
  });

  it('круг на изделиях убыточен: «купил — продал» по одной котировке теряет треть', () => {
    openTech('advanced_processing');
    set((s) => ({ currency: { ...s.currency, credits: D(1000) } }));
    setBase({ plastic: 0 });
    S().buyResource('plastic', 10);
    const spent = D(1000).sub(credits());
    S().sellResource('plastic', 10);
    expect(D(1000).sub(credits()).div(spent).toNumber()).toBeCloseTo(1 - 1 / 1.495, 6);
  });
});

describe('лимитные ордера в шаге', () => {
  const order = (patch: Partial<TradingOrder>): TradingOrder => ({
    id: Math.random().toString(),
    resource: 'steel',
    type: 'sell',
    targetPrice: D(1),
    amount: D(2),
    collateral: D(2),
    placedAt: 0,
    expiresAt: FAR,
    ...patch,
  });

  it('выручка и залог доходят до игрока, автопродажа в шаг обновления рынка не удваивается', () => {
    const [, smelter] = place([[1, 0, 'generator_mk1'], [1, 1, 'steel_smelter_mk1']]);
    S().updateAutoSell(smelter, { enabled: true, resource: 'steel', threshold: 1, keepAmount: '0' });
    setBase({ steel: 200, energy: 300 });
    const orders = [
      order({ id: 'sell' }),
      order({ id: 'expired', type: 'buy', targetPrice: D(10), collateral: D(26), expiresAt: 1 }),
    ];
    set((s) => ({ market: { ...s.market, orders, nextUpdateAt: 0 } }));

    const pricesBefore = S().market.prices.steel;
    const event = S().market.event.multiplier;
    const before = credits();
    step(1);

    const quote = S().market.prices.steel.mul(S().market.event.multiplier);
    const autoSold = pricesBefore.mul(event).mul(0.6); // 12 единиц/с × 0,05 с
    expect(S().market.orders).toHaveLength(0);
    expect(credits().sub(before).toNumber()).toBeCloseTo(26 + quote.toNumber() * 2 + autoSold.toNumber(), 6);
  });

  it('товар с ордера не считается добычей: ставка, а с ней и офлайн-доход, не прыгает (п. 139)', () => {
    setBase({ steel: 0 });
    set((s) => ({
      market: {
        ...s.market,
        nextUpdateAt: 0,
        orders: [order({ type: 'buy', targetPrice: D(1e6), amount: D(100), collateral: D(1e9) })],
      },
    }));
    step(1);
    expect(base('steel').toNumber()).toBe(100);
    expect(S().resources.steel.production.toNumber()).toBe(0);
  });

  it('ордер на покупку замораживает цену покупки, отмена возвращает её целиком', () => {
    set((s) => ({ currency: { ...s.currency, credits: D(1000) } }));
    setLevels({ trade_margin: 10 });
    S().placeTradingOrder('steel', 'buy', D(10), D(3));
    expect(credits().toNumber()).toBeCloseTo(1000 - 10 * 3 * 1.5 * 1.3, 9);
    S().cancelTradingOrder(S().market.orders![0].id);
    expect(credits().toNumber()).toBeCloseTo(1000, 9);
  });

  // Возврат клали поверх лимита, и ближайший шаг его срезал: товар пропадал молча (bigplan 71, А4).
  it.each(['отмена', 'истечение'])('%s продажи при полном складе: излишек продан, игроку сказано', (how) => {
    const cap = S().resources.steel.max;
    setBase({ steel: cap.toString() });
    S().placeTradingOrder('steel', 'sell', D(1e6), D(10));
    setBase({ steel: cap.sub(4).toString() });
    set((s) => ({ currency: { ...s.currency, credits: D(1000) }, galaxies: { ...s.galaxies, notifications: [] } }));
    if (how === 'отмена') S().cancelTradingOrder(S().market.orders![0].id);
    else {
      set((s) => ({ market: { ...s.market, nextUpdateAt: 0, orders: s.market.orders!.map((o) => ({ ...o, expiresAt: 1 })) } }));
      step(1);
    }
    expect(S().market.orders).toHaveLength(0);
    expect(base('steel').toNumber()).toBe(cap.toNumber());
    expect(credits().gt(1000)).toBe(true);
    expect(S().galaxies.notifications.map((n) => n.message).join()).toContain('Сталь: 6.00 не поместилось');
  });
});

describe('шаг игры', () => {
  it('Снабженец не роняет шаг на здании без торговой политики (п. 4)', () => {
    place([[1, 0, 'generator_mk1'], [1, 1, 'steel_smelter_mk1']]);
    enableDemon('supplier');
    setBase({ ore: 0, carbon: 0, energy: 400 });
    expect(() => step(20)).not.toThrow();
    // Сырья на складе нет — демон докупил его за энергию, и плавильня работает.
    expect(S().grid.buffers[Object.keys(S().grid.tiles)[1]]?.steel).toBeDefined();
  });

  it('автопродажа разгружает полный склад и снова пускает завод (п. 58)', () => {
    const [, smelter] = place([[1, 0, 'generator_mk1'], [1, 1, 'steel_smelter_mk1']]);
    S().updateAutoSell(smelter, { enabled: true, resource: 'steel', threshold: 80, keepAmount: '0' });
    const cap = S().resources.steel.max;
    setBase({ steel: cap.toString(), ore: 500, carbon: 500, energy: 400 });
    const before = credits();
    step(40);
    expect(base('steel').lt(cap)).toBe(true);
    expect(credits().gt(before)).toBe(true);
  });

  it('«Пропускная» ускоряет автопродажу на обещанные 25% за уровень (п. 157)', () => {
    const soldIn2s = (level: number) => {
      const [, smelter] = place([[1, 0, 'generator_mk1'], [1, 1, 'steel_smelter_mk1']]);
      S().updateAutoSell(smelter, { enabled: true, resource: 'steel', threshold: 1, keepAmount: '0' });
      setLevels({ logistics_bandwidth: level });
      setBase({ steel: 300, ore: 0, carbon: 0, energy: 400 });
      step(40);
      return 300 - base('steel').toNumber();
    };
    expect(soldIn2s(0)).toBeCloseTo(24, 6);
    expect(soldIn2s(4)).toBeCloseTo(48, 6);
  });

  it('«Auto-Sort» не трогает руду, лёд и углерод на полном складе (п. 157)', () => {
    set((s) => ({ productionMatrix: { levels: { ...s.productionMatrix.levels, auto_sort: 10 } } }));
    step(1);
    const caps = (['ore', 'ice', 'carbon'] as const).map((r) => [r, S().resources[r].max.toString()] as const);
    setBase(Object.fromEntries(caps));
    step(5);
    for (const [r, cap] of caps) expect(base(r).toString()).toBe(cap);
  });

  it('покупки не срезают накопитель, увеличенный артефактом (п. 62; только энергия — п. 166)', () => {
    set((s) => ({
      artifacts: {
        ...s.artifacts,
        discovered: [
          {
            id: 'a1',
            name: 'Семя Реактора',
            rarity: 'legendary',
            effects: [{ stat: 'energyCapacity', value: 100, isPercentage: true }],
            level: 0,
            maxLevel: 10,
            source: 'galaxy',
            discoveredAt: 0,
            slotsRequired: 1,
          },
        ],
        equipped: ['a1'],
      },
    }));
    step(1);
    const cap = S().resources.energy.max;
    expect(cap.toNumber()).toBe(1000);
    setBase({ steel: 300, energy: cap.toString() });
    const price = upgradeCost('logistics_bandwidth', 0).energy ?? D(0);
    S().buyUpgrade('logistics_bandwidth');
    expect(S().research.levels.logistics_bandwidth).toBe(1);
    expect(S().resources.energy.max.toString()).toBe(cap.toString());
    expect(base('energy').toString()).toBe(cap.sub(price).toString());
    S().startExpedition();
    expect(S().expedition.active).toBe(true);
    expect(S().resources.energy.max.toString()).toBe(cap.toString());
    expect(base('energy').toString()).toBe(cap.sub(price).sub(180).toString());
  });
});

describe('выпуск на любом уровне и шаге (п. 59)', () => {
  /** Сталь за 10 с у одной плавильни; склады огромные, энергия бесплатная. */
  const steelIn10s = (level: number, dt: number) => {
    S().resetGame();
    set((s) => ({
      market: { ...s.market, nextUpdateAt: FAR },
      combat: { ...s.combat, nextWaveAt: FAR },
      randomEvents: { ...s.randomEvents, eventsEnabled: false },
    }));
    setLevels({ storage_caps: 1000 });
    place([[1, 0, 'generator_mk1'], [1, 1, 'steel_smelter_mk1']], level);
    step(1, dt);
    const total = () => Object.values(S().grid.buffers).reduce((sum, b) => sum.add(b?.steel ?? 0), D(0));
    const start = total();
    step(Math.round(10 / dt), dt, () => setBase({ energy: 40_000, ore: 50_000, carbon: 50_000 }));
    return total().sub(start).toNumber();
  };

  it('выпуск растёт вместе с уровнем без скрытого потолка', () => {
    const one = steelIn10s(1, 0.05);
    for (const level of [10, 50, 100, 200]) {
      expect(steelIn10s(level, 0.05) / (one * level), `уровень ${level}`).toBeCloseTo(1, 3);
    }
  });

  it('шаг 0,05 и 0,1 с дают одинаковый выпуск', () => {
    for (const level of [1, 50, 200]) {
      expect(steelIn10s(level, 0.1) / steelIn10s(level, 0.05), `уровень ${level}`).toBeCloseTo(1, 3);
    }
  });
});

describe('пик производства — по фактическому выпуску (п. 153, 154)', () => {
  const peak = () => S().prestige.runPeakValuePerSec.toNumber();
  const feed = () => setBase({ energy: 400, ore: 500, carbon: 500, steel: 0 });

  it('завод без сырья и завод вне энергосети пика не дают', () => {
    place([[1, 0, 'generator_mk1'], [1, 1, 'steel_smelter_mk1'], [8, 8, 'steel_smelter_mk1']]);
    step(200, 0.05, () => setBase({ energy: 400, ore: 0, carbon: 0 }));
    expect(peak()).toBe(0);
  });

  it('настройка здания не выбрасывает его из пика', () => {
    const run = (configure: (key: string) => void) => {
      S().resetGame();
      set((s) => ({ combat: { ...s.combat, nextWaveAt: FAR }, prestige: { ...s.prestige, runPeakValuePerSec: D(0) } }));
      const [, smelter] = place([[1, 0, 'generator_mk1'], [1, 1, 'steel_smelter_mk1']]);
      configure(smelter);
      step(1200, 0.05, feed);
      return peak();
    };
    const plain = run(() => {});
    expect(plain).toBeGreaterThan(3);
    expect(run((key) => S().setBuildingMode(key, 'normal'))).toBeCloseTo(plain, 6);
  });

  it('пик прошлой партии не достаётся новой', () => {
    place([[1, 0, 'generator_mk1'], [1, 1, 'steel_smelter_mk1']]);
    step(400, 0.05, feed);
    expect(peak()).toBeGreaterThan(0);

    S().resetGame();
    set((s) => ({ prestige: { ...s.prestige, runPeakValuePerSec: D(0) } }));
    step(1);
    expect(peak()).toBe(0);
  });
});

describe('выручка Брокера на карточке «Рынка» (bigplan 73)', () => {
  it('показано столько, сколько пришло: сначала ⚡ до полного накопителя, потом ₡', () => {
    enableDemon('smart_broker');
    setBase({ energy: 0 });
    const cap = S().resources.steel.max;
    setBase({ steel: cap.toString() });
    set((s) => ({ currency: { ...s.currency, credits: D(0) } }));
    step(100, 0.2, () => setBase({ steel: cap.toString(), energy: base('energy').max(10).toString() }));

    const sales = brokerSales(baseBrokerMeter);
    expect(sales.energy.gt(0)).toBe(true);
    expect(sales.credits.gt(0)).toBe(true);
    expect(credits().toNumber()).toBeCloseTo(sales.credits.toNumber(), 6);
    expect(sales.minutes).toBe(1);
  });

  it('новая партия начинает счёт заново', () => {
    enableDemon('smart_broker');
    setBase({ energy: 1000, steel: S().resources.steel.max.toString() });
    step(5, 0.2);
    expect(brokerSales(baseBrokerMeter).credits.gt(0)).toBe(true);
    S().resetGame();
    expect(brokerSales(baseBrokerMeter).credits.toNumber()).toBe(0);
  });
});
