import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Building } from '../core/gameTypes';
import { ANALYTICS_CONFIG } from '../core/gameTypes.analytics';
import { D } from '../core/math/format';

// Хранилище берут при создании стора — подмена обязана стоять раньше импорта.
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const { migrateAnalytics, useAnalyticsStore } = await import('./analyticsStore');

type CollectState = Parameters<ReturnType<typeof useAnalyticsStore.getState>['collect']>[0];

const STEP = ANALYTICS_CONFIG.COLLECTION_INTERVAL_MS;
const MINER = { id: 'miner_mk1', name: 'Шахта', production: { ore: D(2) }, count: 1 } as unknown as Building;

/** Одна шахта на своей жиле; `level` растёт — растёт и мощность. */
const field = (level: number, credits: number, energyEfficiency = 1): CollectState =>
  ({
    grid: { tiles: { '1,1': 'miner_mk1' }, tileLevels: { '1,1': level }, deposits: { '1,1': 'ore' } },
    buildings: [MINER],
    resources: {},
    prestige: { prestigeCount: 0 },
    scenario: { completedIds: [], unlockedAll: true },
    energyProduction: D(0), energyConsumption: D(0), energyDemonRent: D(0), energyOther: D(0),
    energyFlow: { tiles: {} },
    energyEfficiency,
    currency: { credits: D(credits) },
  }) as unknown as CollectState;

const collect = (...args: Parameters<ReturnType<typeof useAnalyticsStore.getState>['collect']>) =>
  useAnalyticsStore.getState().collect(...args);
const ore = () => useAnalyticsStore.getState().productionHistory.ore?.map((p) => Number(p.value));
const credits = () => useAnalyticsStore.getState().creditsHistory.map((p) => Number(p.value));

describe('история аналитики (аудит 12.2026, п. 168)', () => {
  beforeEach(() => useAnalyticsStore.setState({ slotId: null, productionHistory: {}, creditsHistory: [], lastCollected: 0 }));

  it('точка — раз в пять минут, с уровнем здания и долей энергии', () => {
    collect(field(1, 100), 1, STEP * 10);
    collect(field(3, 150), 1, STEP * 10 + 1000); // рано
    collect(field(3, 200, 0.5), 1, STEP * 11);
    expect(ore()).toEqual([2, 3]);
    expect(credits()).toEqual([100, 200]);
  });

  it('другой слот — история с нуля, без ожидания', () => {
    collect(field(1, 100), 1, STEP * 10);
    collect(field(2, 7), 2, STEP * 10 + 1000);
    expect(ore()).toEqual([4]);
    expect(credits()).toEqual([7]);
  });

  it('снесли последнюю шахту — на графике ноль, а не обрыв', () => {
    collect(field(1, 1), 1, STEP * 10);
    const empty = field(1, 1);
    collect({ ...empty, grid: { ...empty.grid, tiles: {} } }, 1, STEP * 11);
    expect(ore()).toEqual([2, 0]);
  });

  it('старые точки другой формулы не переносятся, выбор игрока остаётся', () => {
    const next = migrateAnalytics({
      productionHistory: { ore: { data: [{ timestamp: 1, value: '5' }] } },
      selectedResources: ['ore'],
      chartSettings: { timeRange: '6h' },
    });
    expect(next).toMatchObject({ productionHistory: {}, selectedResources: ['ore'], timeRange: '6h' });
    expect(migrateAnalytics({ chartSettings: { timeRange: '30d' } }).timeRange).toBe('24h');
    expect(migrateAnalytics(null).creditsHistory).toEqual([]);
  });
});
