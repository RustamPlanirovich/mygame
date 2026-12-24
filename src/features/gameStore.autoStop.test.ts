/**
 * Политика «Умное производство» на настоящем каталоге и настоящем тике (аудит 12.2026, п. 156):
 * раньше она глушила 40 перерабатывающих зданий из 47 при обычных ценах.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { getTunedBuildingCatalog } from '../core/constants/buildings';
import { autoStoppedBuildings } from '../core/systems/autoStop';
import { isBuildingDisableable } from '../core/constants/buildingCategories';
import { D } from '../core/math/format';
import type { ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
/** Сталь во всех буферах: со склада завода на базу она уезжает не каждый шаг. */
const steel = () => Object.values(S().grid.buffers).reduce((sum, buf) => sum + D(buf?.steel ?? 0).toNumber(), 0);

beforeEach(() => S().resetGame());

describe('каталог при базовых ценах', () => {
  const processing = getTunedBuildingCatalog().filter(
    (b) => isBuildingDisableable(b.id) && Object.keys(b.consumption ?? {}).length > 0,
  );

  it('ни одно перерабатывающее здание не останавливается, даже если стоит одно', () => {
    expect(processing.length).toBeGreaterThan(40);
    const alone = processing.filter((b) => autoStoppedBuildings([b], S().market.prices, isBuildingDisableable));
    expect(alone.map((b) => b.id)).toEqual([]);
  });
});

describe('тик', () => {
  const setup = (steelPrice: number) =>
    useGameStore.setState((s) => {
      const base: Partial<Record<ResourceType, string>> = { ore: '100', carbon: '100', energy: '400', steel: '0' };
      const resources = { ...s.resources };
      for (const [res, amount] of Object.entries(base)) {
        const type = res as ResourceType;
        resources[type] = { ...resources[type], amount: D(amount!) };
      }
      return {
        resources,
        randomEvents: { ...s.randomEvents, eventsEnabled: false },
        politics: { ...s.politics, activePolicies: ['smart_production' as const] },
        currency: { ...s.currency, influence: D(1e6) },
        combat: { ...s.combat, nextWaveAt: 9e15 },
        market: { ...s.market, prices: { ...s.market.prices, steel: D(steelPrice) } },
        buildings: s.buildings.map((b) => ({
          ...b,
          count: b.id === 'steel_smelter_mk1' ? 1 : b.id === 'generator_mk1' ? 6 : 0,
        })),
        grid: {
          ...s.grid,
          deposits: {},
          tiles: {
            '5,5': 'steel_smelter_mk1',
            '4,5': 'generator_mk1', '6,5': 'generator_mk1', '5,4': 'generator_mk1',
            '5,6': 'generator_mk1', '4,4': 'generator_mk1', '6,4': 'generator_mk1',
          },
          tileLevels: {},
          tileJobs: {},
          buffers: { base },
        },
      };
    });
  const run = (steps: number) => { for (let i = 0; i < steps; i++) S().tick(0.1); };

  it('прибыльная плавильня работает, при обвале стали останавливается', () => {
    setup(15);
    run(100);
    expect(steel()).toBeGreaterThan(0.5);

    setup(0.5);
    run(20);
    expect(steel()).toBe(0);
  });
});
