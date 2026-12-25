/**
 * Мощность в «Цепочках» и «Узких местах» — та же, с которой работает шаг игры (аудит 12.2026, п. 168).
 *
 * Сверяется с фактом: сколько ресурса прибыло и убыло за шаг. Паспорт здесь не годится — граф как
 * раз и врал тем, что считал по паспорту и не видел ни дальности от базы, ни планеты, ни престижа.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { D } from '../core/math/format';
import { liveProductionGraph } from '../core/systems/liveProduction';
import { baseOutputMeter } from '../core/systems/outputMeter';
import { baseOutputValue } from '../core/systems/outputValue';
import { starvedText } from '../core/systems/productionGraph';
import { productionHold } from '../core/systems/productionHold';
import { productionValuePerSec } from '../core/systems/runPeak';
import { detectBottlenecks } from '../utils/bottleneckDetector';
import type { ResourceType } from '../core/gameTypes';
import type { MapId } from '../core/gameTypes.maps';

const S = () => useGameStore.getState();
let now = 1_800_000_000_000;

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(() => vi.restoreAllMocks());

const NEAR = { smelter: '7,7', power: '6,7' };
const FAR = { smelter: '0,0', power: '1,0' };

function scene(place: typeof NEAR, mapId: MapId = 'map_crash_site', ore = '100000'): void {
  S().resetGame();
  const tiles = { [place.power]: 'generator_mk1', [place.smelter]: 'steel_smelter_mk1' };
  const base = { ...S().grid.buffers.base, energy: '100000', ore, carbon: '100000', coal: '100000', steel: '0' };
  useGameStore.setState((s) => ({
    maps: { ...s.maps, currentMapId: mapId },
    grid: {
      ...s.grid,
      width: 30,
      height: 30,
      basePos: { x: 8, y: 8 },
      tiles,
      tileLevels: { [place.power]: 1, [place.smelter]: 1 },
      tileJobs: {},
      deposits: {},
      depositReserves: {},
      buffers: { base },
    },
    research: { ...s.research, levels: { ...s.research.levels, storage_caps: 1e5 } },
    buildings: s.buildings.map((b) => ({ ...b, count: Object.values(tiles).includes(b.id) ? 1 : 0 })),
    combat: { ...s.combat, nextWaveAt: now + 1e12 },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
  }));
}

const step = (n: number) => {
  for (let i = 0; i < n; i++) {
    now += 100;
    S().tick(0.1);
  }
};
const total = (res: ResourceType) =>
  Object.values(S().grid.buffers).reduce((sum, cell) => sum.add(cell?.[res] ?? 0), D(0)).toNumber();
const node = (res: ResourceType) => liveProductionGraph(S()).get(res)!;

/** Факт за секунду после разгона. */
function fact() {
  step(5);
  const before = { steel: total('steel'), ore: total('ore') };
  step(10);
  return { made: total('steel') - before.steel, eaten: before.ore - total('ore') };
}

describe('мощность в панелях против факта', () => {
  const passport = () => Number(S().buildings.find((b) => b.id === 'steel_smelter_mk1')!.production!.steel);

  it.each([
    ['завод далеко от базы', FAR, 'map_crash_site', (x: number) => x < 0.9],
    ['«Творческий режим» ×10', NEAR, 'map_creative', (x: number) => x > 9],
  ] as const)('%s', (_name, place, mapId, differsFromPassport) => {
    scene(place, mapId);
    const real = fact();
    // Иначе сверка ничего не доказывает: по паспорту вышло бы то же самое.
    expect(differsFromPassport(real.made / passport())).toBe(true);
    expect(node('steel').production.toNumber() / real.made).toBeCloseTo(1, 2);
    expect(node('ore').consumption.toNumber() / real.eaten).toBeCloseTo(1, 2);
  });

  it('завод стоит без сырья — выпуск ноль и причина названа, а мощность всё равно известна', () => {
    scene(FAR);
    fact();
    const working = node('steel').production.toNumber();
    scene(FAR, 'map_crash_site', '0');
    expect(fact().made).toBe(0);
    // «Цепочки» обещали стоящему заводу полный выпуск (bigplan 73).
    expect(node('steel').production.toNumber()).toBe(0);
    expect(starvedText(node('steel'))).toContain('простаивает: нет');
    expect(node('steel').capacity.toNumber()).toBeCloseTo(working, 6);
  });

  it('полный склад: шапка обещает ровно столько, сколько приходит, когда его освободили (bigplan 73)', () => {
    scene(NEAR);
    const store = (steel: string) => useGameStore.setState((s) => ({
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, steel, ore: '50000', carbon: '50000', coal: '50000' } } },
    }));
    /** То самое число из шапки. */
    const shown = () => baseOutputValue.value.toNumber();
    // Вместимость складов считает шаг: до первого она ещё начальная.
    step(2);
    store(S().resources.steel.max.toString());
    step(300);
    const hold = productionHold(S())!;
    expect(hold).toMatchObject({ kind: 'storage', resources: ['steel'] });
    const stuck = shown();
    store('0');
    // Накопленное в буфере завода уходит на склад сразу — ждём, пока всплеск сойдёт.
    step(300);
    expect(shown() - stuck).toBeGreaterThan(0);
    expect((shown() - stuck) / hold.lossPerSec).toBeCloseTo(1, 2);
    expect(productionHold(S())).toBeNull();
  });

  it('Брокер продаёт сталь со склада — выпуск в шапке от этого не падает (bigplan 77)', () => {
    const run = (broker: boolean) => {
      scene(NEAR);
      // Полный склад, половина его идёт на продажу: без Брокера завод стоял бы, поэтому без него склад пустой.
      useGameStore.setState((s) => ({ demons: { ...s.demons, active: { ...s.demons.active, smart_broker: broker } } }));
      step(2);
      const steel = broker ? S().resources.steel.max.mul(0.95).toString() : '0';
      useGameStore.setState((s) => ({ grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, steel } } } }));
      step(200);
      const stock = Object.fromEntries(Object.entries(S().resources).map(([r, v]) => [r, v.production]));
      return { shown: baseOutputValue.value.toNumber(), byStock: productionValuePerSec(stock, 1).toNumber() };
    };
    const off = run(false);
    const on = run(true);
    expect(off.shown).toBeGreaterThan(0);
    expect(on.shown / off.shown).toBeCloseTo(1, 2);
    // Прежнее число — по складу: с Брокером оно и падало.
    expect(on.byStock / off.byStock).toBeLessThan(0.5);
  });

  it('далёкий поставщик не покрывает расход, хотя по паспорту покрывает', () => {
    scene(FAR);
    // Потребитель ест ровно паспортный выпуск плавильни.
    const eater = { ...S().buildings[0], id: 'test_eater', name: 'Едок', count: 1, production: {}, consumption: { steel: D(passport()) } };
    useGameStore.setState((s) => ({
      buildings: [...s.buildings, eater as unknown as (typeof s.buildings)[number]],
      grid: { ...s.grid, tiles: { ...s.grid.tiles, '0,1': 'test_eater' } },
    }));
    step(20);
    expect(detectBottlenecks(liveProductionGraph(S())).map((b) => b.resource)).toContain('steel');
  });

  it('наука в шапке — та, что начислена, вместе с бонусом планеты', () => {
    const perSecond = (mapId: MapId) => {
      scene(NEAR, mapId);
      useGameStore.setState((s) => ({
        grid: { ...s.grid, tiles: { ...s.grid.tiles, [NEAR.smelter]: 'research_center_mk1' } },
        buildings: s.buildings.map((b) => ({ ...b, count: ['generator_mk1', 'research_center_mk1'].includes(b.id) ? 1 : 0 })),
      }));
      step(5);
      const before = S().currency.researchPoints;
      step(10);
      return S().currency.researchPoints.sub(before).toNumber();
    };
    for (const mapId of ['map_crash_site', 'map_creative'] as const) {
      const real = perSecond(mapId);
      expect(real).toBeGreaterThan(0);
      expect(baseOutputMeter.research / real).toBeCloseTo(1, 2);
    }
  });

  it('«Архивариус» продаёт излишек энергии — его очки в шапке тоже есть (bigplan 73)', () => {
    scene(NEAR);
    step(1);
    const full = () => useGameStore.setState((s) => ({
      demons: { ...s.demons, active: { ...s.demons.active, archivist: true } },
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: S().resources.energy.max.toString() } } },
    }));
    full();
    step(5);
    const before = S().currency.researchPoints;
    step(10);
    const real = S().currency.researchPoints.sub(before).toNumber();
    expect(real).toBeGreaterThan(0);
    expect(baseOutputMeter.research / real).toBeCloseTo(1, 2);
  });

  it('числа не меняются — граф не пересчитывается; новая партия начинает с чистого листа', () => {
    scene(FAR);
    step(20);
    const version = baseOutputMeter.version;
    const kept = node('steel');
    step(30);
    expect(baseOutputMeter.version).toBe(version);
    expect(node('steel').producers).toBe(kept.producers);
    S().resetGame();
    expect(baseOutputMeter.gains.size).toBe(0);
  });
});
