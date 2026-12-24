/**
 * «Творческий режим» — песочница: ни QP, ни рейтинга (аудит 12.2026, п. 68, решение владельца).
 *
 * Запрет легко обойти, если закрыть только кнопку: унести склад «Квантовой памятью», сдать главу за
 * копейки, внести выпуск ×10 в сейф общей биржи. Поэтому каждая дорожка проверена отдельно, а рядом —
 * тот же ход на обычной планете: сторож, который срабатывает всегда, не лучше отсутствующего.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { quantumPointsInputOf, useGameStore } from './gameStore';
import { useFinanceStore } from './financeStore';
import { useMarketStore } from './marketStore';
import { holdForVault } from './vaultBridge';
import { quantumPointBreakdown } from '../core/constants/prestige';
import { chapterPrestigeOf } from '../core/constants/chapters';
import { availableScenarioSteps } from '../core/constants/scenario';
import { SANDBOX_MAP_ID, SANDBOX_RULES } from '../core/constants/maps';
import { MEGASTRUCTURES } from '../core/constants/megastructures';
import { D } from '../core/math/format';
import type { GameState } from '../core/gameTypes';
import type { MapId } from '../core/gameTypes.maps';

const S = () => useGameStore.getState();
const SANDBOX = SANDBOX_MAP_ID as MapId;
const PLANET: MapId = 'map_crash_site';
const PRESTIGE_AT_START = S().prestige;
const CHAPTER = 6;

/** Богатый забег шестой главы на заданной планете: престиж здесь стоил бы много QP. */
function richRun(mapId: MapId, over: Partial<GameState> = {}): void {
  useGameStore.setState({ prestige: PRESTIGE_AT_START });
  S().resetGame();
  useGameStore.setState((s) => ({
    maps: { ...s.maps, currentMapId: mapId },
    currency: { ...s.currency, credits: D(1e9), influence: D(1e6), researchPoints: D(1e8) },
    prestige: {
      ...s.prestige,
      prestigeCount: CHAPTER,
      availableQuantumPoints: 40,
      lifetimeQuantumPoints: 90,
      runPeakValuePerSec: D(1e6),
      upgrades: { quantum_resource_retention: 5 },
    },
    grid: { ...s.grid, buffers: { base: { ...s.grid.buffers.base, steel: '400' } } },
    resources: { ...s.resources, steel: { ...s.resources.steel, amount: D(400), max: D(1e6) } },
    ...over,
  }));
}
const passChapters = () =>
  useGameStore.setState((s) => ({ scenario: { ...s.scenario, completedIds: availableScenarioSteps(CHAPTER).map((x) => x.id) } }));

beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0.5));
afterEach(() => vi.restoreAllMocks());

describe('Quantum Points', () => {
  it('за забег в песочнице не начисляются, а за такой же на обычной планете — да', () => {
    richRun(PLANET);
    passChapters();
    expect(quantumPointBreakdown(quantumPointsInputOf(S())).total).toBeGreaterThan(0);
    expect(S().calculatePrestigeGain()).toBeGreaterThan(0);
    richRun(SANDBOX);
    passChapters();
    expect(S().calculatePrestigeGain()).toBe(0);
  });

  it('шаги главы в песочнице не засчитываются: иначе награду за главу выдал бы следующий забег', () => {
    const run = (mapId: MapId) => {
      richRun(mapId);
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
      // Условия читают состояние как есть; у богатого забега часть шагов первой главы уже выполнена.
      useGameStore.setState((s) => ({ stats: { ...s.stats, attacksDefended: 50, enemiesKilled: 500 }, grid: { ...s.grid, tiles: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`${i % 8},${Math.floor(i / 8)}`, 'generator_mk1'])) } }));
      S().tick(0.1);
      return S().scenario.completedIds.length;
    };
    expect(run(PLANET)).toBeGreaterThan(0);
    expect(run(SANDBOX)).toBe(0);
  });
});

describe('выход из песочницы', () => {
  it('открыт без QP и без ворот главы; престижем не считается', () => {
    richRun(SANDBOX);
    expect(S().scenario.completedIds).toEqual([]);
    const before = S().prestige;
    S().performPrestige(PLANET);

    expect(S().maps.currentMapId).toBe(PLANET);
    expect(S().grid.tiles).toEqual({});
    expect(S().prestige.prestigeCount).toBe(before.prestigeCount);
    expect(S().prestige.availableQuantumPoints).toBe(40);
    expect(S().prestige.lifetimeQuantumPoints).toBe(90);
    expect(S().prestige.paidChapters).toEqual(before.paidChapters);
    expect(S().prestige.stats).toEqual(before.stats);
    expect(S().prestige.upgrades).toEqual(before.upgrades);
    expect(S().prestige.runPeakValuePerSec?.toNumber()).toBe(0);
    // Сразу после выхода награды тоже нет: стартовые запасы — не прогресс.
    expect(S().calculatePrestigeGain()).toBe(0);
    expect(chapterPrestigeOf(S())).toBe(CHAPTER);
  });

  it('можно и перезапустить саму песочницу', () => {
    richRun(SANDBOX);
    useGameStore.setState((s) => ({ grid: { ...s.grid, tiles: { '1,1': 'generator_mk1' } } }));
    S().performPrestige(SANDBOX);
    expect(S().maps.currentMapId).toBe(SANDBOX);
    expect(S().grid.tiles).toEqual({});
    expect(S().prestige.prestigeCount).toBe(CHAPTER);
  });

  it('на обычной планете без прогресса и без главы престиж по-прежнему закрыт', () => {
    richRun(PLANET);
    S().performPrestige(PLANET);
    expect(S().prestige.prestigeCount).toBe(CHAPTER);
    expect(S().currency.credits.toNumber()).toBe(1e9);
  });

  it('«Квантовая память» склад песочницы не уносит, а склад обычного забега — уносит', () => {
    const steelAfter = (mapId: MapId) => {
      richRun(mapId);
      passChapters();
      const fresh = 400;
      expect(S().resources.steel.amount.toNumber()).toBe(fresh);
      S().performPrestige(PLANET);
      return D(S().grid.buffers.base?.steel ?? 0).toNumber();
    };
    richRun(PLANET, { resources: { ...S().resources, steel: { ...S().resources.steel, amount: D(0) } } });
    passChapters();
    S().performPrestige(PLANET);
    const start = D(S().grid.buffers.base?.steel ?? 0).toNumber();
    expect(steelAfter(PLANET)).toBeGreaterThan(start);
    expect(steelAfter(SANDBOX)).toBe(start);
  });
});

describe('банк и вознесение', () => {
  /** Всё, что нужно для вознесения: престижи, QP и построенные мегаструктуры. */
  const readyToAscend = (mapId: MapId) => {
    richRun(mapId);
    useGameStore.setState((s) => ({
      prestige: { ...s.prestige, prestigeCount: 50, lifetimeQuantumPoints: 1e9 },
      megastructures: {
        ...s.megastructures,
        built: Object.fromEntries(Object.keys(MEGASTRUCTURES).map((id) => [id, { level: 1, builtAt: 1, active: true }])) as never,
      },
    }));
  };

  it('вознестись из песочницы нельзя, с обычной планеты — можно', () => {
    readyToAscend(SANDBOX);
    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(0);
    readyToAscend(PLANET);
    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(1);
  });

  it('деньги песочницы через банк в обычный забег не уходят', () => {
    richRun(SANDBOX);
    useFinanceStore.setState((f) => ({ bank: { ...f.bank, savingsBalance: '777' } }));
    S().performPrestige(PLANET);
    expect(S().maps.currentMapId).toBe(PLANET);
    expect(Number(useFinanceStore.getState().bank.savingsBalance)).toBe(0);
  });
});

describe('сейф общей биржи', () => {
  const transfer = vi.fn(async () => ({ ok: true, message: '' }));
  beforeEach(() => {
    transfer.mockClear();
    useMarketStore.setState({ runVaultTransfer: transfer as never });
  });

  it('взнос из песочницы закрыт с объяснением, с обычной планеты — открыт', async () => {
    richRun(SANDBOX);
    const refused = await useMarketStore.getState().depositToVault('steel', '10');
    expect(refused.ok).toBe(false);
    expect(refused.message).toMatch(/Творческ/);
    expect(transfer).not.toHaveBeenCalled();

    richRun(PLANET);
    expect((await useMarketStore.getState().depositToVault('steel', '10')).ok).toBe(true);
    expect(transfer).toHaveBeenCalledTimes(1);
  });

  it('и вторым замком: ресурс не откладывается, склад не тронут', () => {
    const op = { id: 'x', kind: 'deposit' as const, resource: 'steel' as const, amount: '10' };
    richRun(SANDBOX);
    expect(holdForVault(op)).toBeNull();
    expect(S().grid.buffers.base?.steel).toBe('400');
    richRun(PLANET);
    expect(holdForVault(op)).toBe('400');
  });

  it('вывод из сейфа в песочницу не тронут', async () => {
    richRun(SANDBOX);
    expect(holdForVault({ id: 'y', kind: 'withdraw', resource: 'steel', amount: '10' })).toBe('400');
    expect((await useMarketStore.getState().withdrawFromVault('steel', '10')).ok).toBe(true);
    expect(transfer).toHaveBeenCalledTimes(1);
  });
});

describe('достижения (bigplan 73)', () => {
  it('в песочнице не открываются и награды не дают, на обычной планете — дают', () => {
    const unlock = (mapId: MapId) => {
      richRun(mapId);
      const before = S().currency.researchPoints.add(S().currency.credits).add(S().currency.influence);
      S().unlockAchievements(['first_steps', 'industrial_powerhouse']);
      const after = S().currency.researchPoints.add(S().currency.credits).add(S().currency.influence);
      return { open: Object.keys(S().achievements.unlocked).length, paid: after.sub(before).toNumber() };
    };
    expect(unlock(SANDBOX)).toEqual({ open: 0, paid: 0 });
    const planet = unlock(PLANET);
    expect(planet.open).toBe(2);
    expect(planet.paid).toBeGreaterThan(0);
  });

  it('пожизненные счётчики стоят: иначе достижения пришли бы в первую секунду после выхода', () => {
    const grow = (mapId: MapId) => {
      richRun(mapId);
      const before = S().stats;
      let now = Date.now();
      vi.spyOn(Date, 'now').mockImplementation(() => now);
      useGameStore.setState((s) => ({
        grid: {
          ...s.grid,
          tiles: { '1,1': 'generator_mk1', '1,2': 'miner_mk1' },
          deposits: { ...s.grid.deposits, '1,2': 'ore' },
          depositReserves: { ...s.grid.depositReserves, '1,2': { left: '1e9', total: '1e9' } as never },
          buffers: { base: { ...s.grid.buffers.base, energy: '100', ore: '0' } },
        },
        buildings: s.buildings.map((b) => ({ ...b, count: ['generator_mk1', 'miner_mk1'].includes(b.id) ? 1 : 0 })),
        randomEvents: { ...s.randomEvents, eventsEnabled: false },
        combat: { ...s.combat, nextWaveAt: now + 1e12 },
      }));
      for (let i = 0; i < 50; i++) {
        now += 100;
        S().tick(0.1);
      }
      return { same: S().stats === before, ore: S().stats.lifetimeResourcesProduced.ore?.toNumber() ?? 0 };
    };
    expect(grow(SANDBOX)).toEqual({ same: true, ore: 0 });
    expect(grow(PLANET).ore).toBeGreaterThan(0);
  });

  it('правила песочницы говорят об этом', () => {
    expect(SANDBOX_RULES).toContain('достижения');
    expect(SANDBOX_RULES).toContain('процедурную галактику');
  });
});
