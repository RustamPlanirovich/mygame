/**
 * Каждый бонус планеты меняет число в игре (аудит 12.2026, п. 68).
 *
 * Перебирается сам каталог, а не список, написанный рядом: новый бонус без кода за ним уронит этот
 * файл. Проверяется живой шаг — выпуск в клетке, выработка, очки, списанная цена, — потому что
 * «функция вернула 1,5» ничего не говорит о том, прочитал ли её кто-нибудь.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLoadedSave, calculateCost, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { MAP_DEFINITIONS } from '../core/constants/maps';
import { describeMapBonus } from '../core/systems/mapBonuses';
import { requiredDepositForBuilding } from '../core/systems/deposits';
import { setTuningOverrides } from '../core/tuning/tuning';
import { D } from '../core/math/format';
import type { ResourceType } from '../core/gameTypes';
import type { MapBonus, MapId } from '../core/gameTypes.maps';

const S = () => useGameStore.getState();
const START = 1_800_000_000_000;
let now = START;

const CASES = MAP_DEFINITIONS.flatMap((map) => (map.bonuses ?? []).map((bonus) => ({ map, bonus, text: describeMapBonus(bonus) })));

beforeEach(() => {
  now = START;
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(() => {
  setTuningOverrides({});
  vi.restoreAllMocks();
});

const TARGET = '7,7';

/** База с одним зданием под проверку на заданной планете; поле и запасы у всех планет одинаковые. */
function scene(mapId: MapId, buildingId: string): void {
  S().resetGame();
  const tiles: Record<string, string> = { '6,7': 'generator_mk1', [TARGET]: buildingId };
  const deposit = requiredDepositForBuilding(buildingId);
  const counts: Record<string, number> = {};
  for (const id of Object.values(tiles)) counts[id] = (counts[id] ?? 0) + 1;
  const inputs = S().buildings.find((b) => b.id === buildingId)?.consumption ?? {};
  const base = { ...S().grid.buffers.base, energy: '100000', ore: '0' };
  for (const res of Object.keys(inputs)) if (res !== 'energy') base[res as ResourceType] = '1000';
  useGameStore.setState((s) => ({
    maps: { ...s.maps, currentMapId: mapId },
    grid: {
      ...s.grid,
      tiles,
      tileLevels: { '6,7': 1, [TARGET]: 1 },
      tileJobs: {},
      deposits: (deposit ? { [TARGET]: deposit } : {}) as typeof s.grid.deposits,
      depositReserves: (deposit ? { [TARGET]: { left: '1000000', total: '1000000' } } : {}) as typeof s.grid.depositReserves,
      buffers: { base, [TARGET]: { ...base } },
    },
    // Склад заведомо больше всего, что выпустит сцена.
    research: { ...s.research, levels: { ...s.research.levels, storage_caps: 1e5 } },
    buildings: s.buildings.map((b) => ({ ...b, count: counts[b.id] ?? 0 })),
    combat: { ...s.combat, nextWaveAt: now + 1e12 },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
  }));
}

const step = (n = 1, dt = 0.1) => {
  for (let i = 0; i < n; i++) {
    now += dt * 1000;
    S().tick(dt);
  }
};

/** Сколько ресурса на базе и в клетках вместе. */
const total = (res: ResourceType) =>
  Object.values(S().grid.buffers).reduce((sum, cell) => sum.add(cell?.[res] ?? 0), D(0));

/** Паспортный производитель ресурса; для «всей базы» хватает плавильни. */
const producerOf = (res: ResourceType) => S().buildings.find((b) => b.production?.[res] && !b.production.energy)!.id;

/** Число, которое обещает поменять бонус, на заданной планете. */
function measure(bonus: MapBonus, mapId: MapId): number {
  switch (bonus.type) {
    case 'production': {
      const res = bonus.resource ?? 'steel';
      scene(mapId, producerOf(res));
      const before = total(res);
      step();
      return total(res).sub(before).toNumber();
    }
    case 'energy':
      scene(mapId, 'generator_mk1');
      step();
      return S().energyProduction.toNumber();
    case 'research': {
      scene(mapId, 'research_center_mk1');
      const before = S().currency.researchPoints;
      step();
      return S().currency.researchPoints.sub(before).toNumber();
    }
    case 'building_cost':
      scene(mapId, 'generator_mk1');
      return calculateCost(S().buildings.find((b) => b.id === 'steel_smelter_mk1')!).ore!.toNumber();
  }
}

/** Общая прибавка к скорости базы ускоряет и станции: у «Творческого режима» она стоит рядом с энергией. */
const speedOf = (mapId: string) =>
  MAP_DEFINITIONS.find((m) => m.id === mapId)!.bonuses!.reduce((p, b) => (b.type === 'production' && !b.resource ? p * b.modifier : p), 1);

describe('бонусы планет', () => {
  it('в каталоге есть что проверять', () => {
    expect(CASES.length).toBeGreaterThan(10);
  });

  it.each(CASES)('$map.name: $text', ({ map, bonus }) => {
    const plain = measure(bonus, 'map_crash_site');
    const here = measure(bonus, map.id as MapId);
    expect(plain).toBeGreaterThan(0);
    const expected = bonus.type === 'energy' ? bonus.modifier * speedOf(map.id) : bonus.modifier;
    expect(here / plain).toBeCloseTo(expected, 4);
  });

  it('правка числа в редакторе меняет и действие, и подпись', () => {
    const { map, bonus } = CASES.find((c) => c.bonus.type === 'production' && c.bonus.resource)!;
    const before = measure(bonus, map.id as MapId);
    const factor = bonus.modifier;
    setTuningOverrides({ [`maps.${map.id}.production.${bonus.resource}.modifier`]: 4 });
    expect(measure(bonus, map.id as MapId) / before).toBeCloseTo(4 / factor, 4);
    expect(describeMapBonus(bonus)).toContain('+300%');
  });
});

describe('жила', () => {
  it.each<MapId>(['map_ice_giant', 'map_creative'])('%s: прибавка планеты жилу не расходует', (mapId) => {
    const spent = (id: MapId) => {
      scene(id, producerOf('ice'));
      const got = total('ice');
      step(10);
      return { drained: 1e6 - Number(S().grid.depositReserves![TARGET].left), got: total('ice').sub(got).toNumber() };
    };
    const plain = spent('map_crash_site');
    const here = spent(mapId);
    expect(here.got).toBeGreaterThan(plain.got * 2);
    expect(here.drained).toBeCloseTo(plain.drained, 6);
  });
});

describe('демон-геолог на богатой планете', () => {
  it('бережёт ту же жилу за ту же энергию, а прибавку планеты не оплачивает', () => {
    const run = (id: MapId, geologist: boolean) => {
      scene(id, producerOf('ice'));
      useGameStore.setState((s) => ({ demons: { ...s.demons, active: { ...s.demons.active, geologist } } }));
      step(10);
      return { drained: 1e6 - Number(S().grid.depositReserves![TARGET].left), energy: total('energy').toNumber() };
    };
    const cost = (id: MapId) => run(id, false).energy - run(id, true).energy;
    expect(run('map_crash_site', true).drained).toBeLessThan(run('map_crash_site', false).drained);
    expect(run('map_ice_giant', true).drained).toBeCloseTo(run('map_crash_site', true).drained, 6);
    expect(cost('map_crash_site')).toBeGreaterThan(0);
    expect(cost('map_ice_giant')).toBeCloseTo(cost('map_crash_site'), 4);
  });
});

describe('цена постройки', () => {
  const finishJobs = () => {
    useGameStore.setState((s) => ({
      grid: { ...s.grid, tileJobs: Object.fromEntries(Object.entries(s.grid.tileJobs ?? {}).map(([k, j]) => [k, { ...j, startedAt: 1 }])) },
    }));
    S().tick(0);
  };
  const discounted = MAP_DEFINITIONS.filter((m) => m.bonuses?.some((b) => b.type === 'building_cost')).map((m) => m.id as MapId);

  it.each(discounted)('%s: круг «построил — снёс» прибыли не даёт', (mapId) => {
    scene(mapId, 'generator_mk1');
    useGameStore.setState((s) => ({ grid: { ...s.grid, buffers: { base: { ...s.grid.buffers.base, ore: '50000', carbon: '50000' } } } }));
    S().tick(0);
    const before = total('ore');
    S().selectBuild('steel_smelter_mk1');
    S().placeSelectedBuildAt({ x: 5, y: 5 });
    finishJobs();
    const paid = before.sub(total('ore')).toNumber();
    expect(paid).toBeGreaterThan(0);
    S().removeBuildingAt({ x: 5, y: 5 });
    const returned = total('ore').sub(before).toNumber() + paid;
    expect(returned / paid).toBeCloseTo(0.75, 6);
  });
});

describe('сейв, сделанный до включения бонусов', () => {
  it.each(MAP_DEFINITIONS.filter((m) => (m.bonuses?.length ?? 0) > 0).map((m) => m.id as MapId))(
    '%s: открывается целиком, бонус действует с первого шага',
    (mapId) => {
      const bonus = MAP_DEFINITIONS.find((m) => m.id === mapId)!.bonuses!.find((b) => b.type !== 'building_cost')!;
      const res = bonus.type === 'production' ? (bonus.resource ?? 'steel') : null;
      const buildingId = res ? producerOf(res) : bonus.type === 'research' ? 'research_center_mk1' : 'generator_mk1';
      scene(mapId, buildingId);
      const save = JSON.parse(JSON.stringify(serializeGame(S())));
      // Прежние модификаторы лежат в старых сейвах: их больше никто не исполняет, и мешать они не должны.
      save.maps.activeMapData = { ...(save.maps.activeMapData ?? {}), mapId, modifiers: ['hostile', 'toxic', 'frozen'], activeEvents: [] };

      S().resetGame();
      applyLoadedSave(save);
      expect(S().maps.currentMapId).toBe(mapId);
      expect(S().grid.tiles).toEqual({ '6,7': 'generator_mk1', [TARGET]: buildingId });
      expect(S().grid.buffers.base?.energy).toBe('100000');

      const before = { stock: res ? total(res) : D(0), rp: S().currency.researchPoints };
      step();
      const got = res
        ? total(res).sub(before.stock).toNumber()
        : bonus.type === 'research'
          ? S().currency.researchPoints.sub(before.rp).toNumber()
          : S().energyProduction.toNumber();
      expect(got / measure(bonus, 'map_crash_site')).toBeCloseTo(
        bonus.type === 'energy' ? bonus.modifier * speedOf(mapId) : bonus.modifier,
        4,
      );
    },
  );
});
