/**
 * Повторяемые исследования настоящими действиями и настоящим шагом (bigplan 72): взнос уходит со склада,
 * уровень поднимается сам, престиж взносы не трогает, вознесение сжигает, песочница не принимает.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLoadedSave, resetTickSchedule, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { D } from '../core/math/format';
import { MEGASTRUCTURES } from '../core/constants/megastructures';
import { SANDBOX_MAP_ID } from '../core/constants/maps';
import { REPEATABLE_RESEARCHES } from '../core/constants/repeatableResearch';
import { SCENARIO } from '../core/constants/scenario';
import { repeatableLines, repeatablePrice } from '../core/systems/repeatableFunding';
import { setTuningOverrides } from '../core/tuning/tuning';
import type { RepeatableResearchId, ResourceType } from '../core/gameTypes';
import type { MapId } from '../core/gameTypes.maps';

const S = () => useGameStore.getState();
const NOW = new Date('2026-12-24T12:00:00Z').getTime();
const IDS = Object.keys(REPEATABLE_RESEARCHES) as RepeatableResearchId[];
const stock = (r: ResourceType) => D(S().grid.buffers.base?.[r] ?? 0).toNumber();
const level = (id: RepeatableResearchId) => S().repeatableResearch.researches[id] ?? 0;
const give = (goods: Partial<Record<ResourceType, number>>, room = 1e9) =>
  useGameStore.setState((s) => {
    const base = { ...s.grid.buffers.base };
    const resources = { ...s.resources };
    for (const [r, amount] of Object.entries(goods) as Array<[ResourceType, number]>) {
      base[r] = String(amount);
      resources[r] = { ...resources[r], amount: D(amount), max: D(room) };
    }
    return { resources, grid: { ...s.grid, buffers: { ...s.grid.buffers, base } } };
  });
const wallet = (credits: number, availableQuantumPoints = 0) =>
  useGameStore.setState((s) => ({
    currency: { ...s.currency, credits: D(credits) },
    prestige: { ...s.prestige, availableQuantumPoints, lifetimeQuantumPoints: availableQuantumPoints },
  }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  S().resetGame();
  resetTickSchedule();
  useGameStore.setState((s) => ({
    ascension: { ...s.ascension, ascensionCount: 1, unlocks: { ...s.ascension.unlocks, infiniteResearch: true } },
    combat: { ...s.combat, nextWaveAt: NOW + 1e12, waveEndsAt: 0 },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
  }));
});
afterEach(() => {
  setTuningOverrides({});
  S().resetGame();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('взнос', () => {
  it('уходит со склада, а не с его зеркала, и переживает шаг и загрузку', () => {
    give({ ore: 900, copper: 50 });
    S().fundRepeatableResearch('matter_compression', { ore: D(600), copper: D(1e9), semiconductors: D(10) });
    expect([stock('ore'), stock('copper')]).toEqual([300, 0]);
    applyLoadedSave(JSON.parse(JSON.stringify(serializeGame(S()))));
    S().tick(0.05);
    expect(stock('ore')).toBeCloseTo(300, 6);
    expect(repeatableLines(S().repeatableResearch, 'matter_compression').map((l) => l.paid.toNumber())).toEqual([600, 50, 0]);
    expect(level('matter_compression')).toBe(0);
  });

  it('каждое исследование набирается порциями меньше цены, и списано ровно столько, сколько стоит', () => {
    for (const id of IDS) {
      const price = repeatablePrice(id, 0);
      let visits = 0;
      const spent: Record<string, number> = {};
      while (level(id) === 0) {
        if (++visits > 50) throw new Error(`${id}: взносы не сходятся`);
        const goods = Object.fromEntries(Object.entries(price).map(([k, a]) => [k, Math.ceil(a.toNumber() / 7)]));
        const { credits = 0, quantumPoints = 0, ...resources } = goods as Record<string, number>;
        give(resources as Partial<Record<ResourceType, number>>);
        wallet(credits, quantumPoints);
        S().fundRepeatableResearch(id, price);
        for (const k of Object.keys(goods)) {
          const left = k === 'credits' ? S().currency.credits.toNumber()
            : k === 'quantumPoints' ? S().prestige.availableQuantumPoints : stock(k as ResourceType);
          spent[k] = (spent[k] ?? 0) + goods[k] - left;
        }
      }
      expect(visits, id).toBeGreaterThan(5);
      for (const [k, a] of Object.entries(price)) expect(spent[k], `${id}.${k}`).toBeCloseTo(a.toNumber(), 3);
      expect(S().repeatableResearch.funds[id]).toBeUndefined();
    }
    expect(S().galaxies.notifications.filter((n) => n.title.includes('Исследование завершено'))).toHaveLength(IDS.length);
  });

  it('потраченные Quantum Points остаются в заработанных: порог вознесения не отодвигается', () => {
    wallet(0, 500);
    S().fundRepeatableResearch('quantum_computing', { quantumPoints: D(1e9) });
    expect(level('quantum_computing')).toBe(1);
    expect(S().prestige.availableQuantumPoints).toBe(300);
    expect(S().prestige.lifetimeQuantumPoints).toBe(500);
  });

  it('несколько уровней одним нажатием: списано ровно столько, сколько стоили бы по одному (bigplan 77)', () => {
    wallet(1e9, 5_000);
    for (let i = 0; i < 4; i++) S().fundRepeatableResearch('automation_efficiency', { credits: D(1e9) });
    const byOne = 1e9 - S().currency.credits.toNumber();
    useGameStore.setState((s) => ({ repeatableResearch: { ...s.repeatableResearch, researches: {} } }));
    wallet(1e9, 5_000);
    S().raiseRepeatableResearch('automation_efficiency', 4);
    expect(level('automation_efficiency')).toBe(4);
    expect(1e9 - S().currency.credits.toNumber()).toBe(byOne);
    S().raiseRepeatableResearch('quantum_computing', Infinity);
    expect(level('quantum_computing')).toBeGreaterThan(1);
    expect(S().prestige.availableQuantumPoints).toBeGreaterThanOrEqual(0);
  });

  it('до вознесения и в песочнице не принимается', () => {
    wallet(1e9);
    useGameStore.setState((s) => ({ maps: { ...s.maps, currentMapId: SANDBOX_MAP_ID as MapId } }));
    S().fundRepeatableResearch('automation_efficiency', { credits: D(1e9) });
    useGameStore.setState((s) => ({
      maps: { ...s.maps, currentMapId: 'map_crash_site' as MapId },
      ascension: { ...s.ascension, unlocks: { ...s.ascension.unlocks, infiniteResearch: false } },
    }));
    S().fundRepeatableResearch('automation_efficiency', { credits: D(1e9) });
    S().raiseRepeatableResearch('automation_efficiency', 10);
    expect(level('automation_efficiency')).toBe(0);
    expect(S().currency.credits.toNumber()).toBe(1e9);
  });
});

describe('перезапуск', () => {
  const partly = () => {
    give({ ore: 5_000 });
    wallet(1e7, 10);
    S().fundRepeatableResearch('automation_efficiency', { credits: D(200_000) });
    S().fundRepeatableResearch('matter_compression', { ore: D(5_000) });
  };

  it('престиж оставляет и уровни, и взносы', () => {
    partly();
    useGameStore.setState((s) => ({
      currency: { ...s.currency, credits: D(1e12) },
      scenario: { ...s.scenario, completedIds: SCENARIO.map((step) => step.id) },
      prestige: { ...s.prestige, prestigeCount: 3 },
    }));
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(4);
    expect(stock('ore')).toBeLessThan(5_000);
    expect(level('automation_efficiency')).toBe(1);
    expect(S().repeatableResearch.funds.matter_compression!.ore!.toNumber()).toBe(5_000);
  });

  it('вознесение сжигает то и другое: взнос на двадцатый уровень не покупает первые пятнадцать', () => {
    partly();
    useGameStore.setState((s) => ({
      prestige: { ...s.prestige, prestigeCount: 6, lifetimeQuantumPoints: 1e6 },
      megastructures: {
        ...s.megastructures,
        built: Object.fromEntries(Object.keys(MEGASTRUCTURES).map((id) => [id, { completedAt: NOW, buildProgress: 100, active: true }])),
      },
    }));
    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(2);
    expect(S().repeatableResearch.researches).toEqual({});
    expect(S().repeatableResearch.funds).toEqual({});
  });
});

describe('эффекты, которых не было', () => {
  it('«Эффективность Автоматизации» расширяет линию автопродажи', () => {
    const soldIn2s = (researched: number) => {
      const key = '1,1';
      useGameStore.setState((s) => ({
        grid: { ...s.grid, tiles: { '1,0': 'generator_mk1', [key]: 'steel_smelter_mk1' }, tileLevels: { '1,0': 1, [key]: 1 } },
        buildings: s.buildings.map((b) => ({ ...b, count: b.id === 'steel_smelter_mk1' || b.id === 'generator_mk1' ? 1 : 0 })),
        repeatableResearch: { ...s.repeatableResearch, researches: { automation_efficiency: researched } },
      }));
      S().updateAutoSell(key, { enabled: true, resource: 'steel', threshold: 1, keepAmount: '0' });
      give({ steel: 300, ore: 0, carbon: 0, energy: 400 }, 1_000);
      for (let i = 0; i < 40; i++) S().tick(0.05);
      return 300 - stock('steel');
    };
    const plain = soldIn2s(0);
    expect(plain).toBeGreaterThan(0);
    expect(soldIn2s(25)).toBeCloseTo(plain * 1.5, 6);
  });
});
