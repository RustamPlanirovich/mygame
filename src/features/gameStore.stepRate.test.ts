/**
 * Результат игры не зависит от частоты шага (аудит 12.2026, п. 77).
 *
 * Шагов стало десять в секунду вместо двадцати, и частоту может поменять администратор (от 5 до 20).
 * Всё, что в шаге умножается на `dt`, от этого не меняется; меняется то, что ограничено «за шаг»:
 * запас сырья в клетке до п. 59 держал пять секунд ПЕРВОГО уровня, и при десяти шагах база
 * 120-го уровня не выпускала стали вообще. Поэтому сверяется живая цепочка на высоких множителях.
 *
 * Есть и сцена без батарей: накопитель на 500 меньше выработки одного шага, и пока шаг сначала
 * клал энергию в накопитель, а потом тратил, при десяти шагах база теряла сталь целиком. Держит
 * это сведение «запас + выработка − расход» в энергобалансе (п. 56–57).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { D } from '../core/math/format';
import type { GameState, ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
const START = 1_800_000_000_000;
let now = START;

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const ORE = { miner_mk1: 'ore', carbon_harvester_mk1: 'carbon' } as const;

/** База полосами: станции через одну клетку, между ними добыча, плавильни и батареи. */
function base(level: number, ascension: number, extra: string[] = [], battery = 'battery_mk1'): void {
  now = START;
  S().resetGame();
  const cycle = ['miner_mk1', 'battery_mk1', 'carbon_harvester_mk1', 'miner_mk1', 'steel_smelter_mk1', 'battery_mk1'];
  const tiles: Record<string, string> = {};
  const deposits: Record<string, string> = {};
  const tileLevels: Record<string, number> = {};
  let n = 0;
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 5; x++) {
      const key = `${x},${y}`;
      const id = extra[n] ?? (n % 2 === 0 ? 'solar_panel_mk1' : cycle[((n - 1) / 2) % cycle.length].replace('battery_mk1', battery));
      n++;
      tiles[key] = id;
      tileLevels[key] = level;
      const deposit = ORE[id as keyof typeof ORE];
      if (deposit) deposits[key] = deposit;
    }
  }
  const counts: Record<string, number> = {};
  for (const id of Object.values(tiles)) counts[id] = (counts[id] ?? 0) + 1;
  useGameStore.setState((s) => ({
    grid: { ...s.grid, tiles, deposits: deposits as GameState['grid']['deposits'], depositReserves: {}, tileLevels, tileJobs: {} },
    buildings: s.buildings.map((b) => ({ ...b, count: counts[b.id] ?? 0 })),
    ascension: { ...s.ascension, multipliers: { ...s.ascension.multipliers, globalProduction: ascension } },
    combat: { ...s.combat, nextWaveAt: now + 1e12 },
    market: { ...s.market, nextUpdateAt: now + 1e12 },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
    // Огромные склады: полный склад режет выпуск сам по себе, а меряется здесь не он.
    // Без батарей — обычные: исследование подняло бы и накопитель, а сцена как раз про маленький.
    research: { ...s.research, levels: { ...s.research.levels, storage_caps: battery === 'battery_mk1' ? 5000 : 0 } },
  }));
}

function run(seconds: number, perSecond: number, afterStep: () => void = () => {}): void {
  for (let i = 1; i <= seconds * perSecond; i++) {
    now = START + Math.round((i * 1000) / perSecond);
    S().tick(1 / perSecond);
    afterStep();
  }
}

/**
 * Что накопилось за двадцать секунд на складе и в клетках, плюс вся выработанная энергия.
 * Углерода здесь нет: его плавильни забирают целиком, и остаток — это запас на пару шагов в пути.
 */
function output(perSecond: number): Record<string, number> {
  run(20, perSecond);
  const out: Record<string, number> = { energy: S().meta.lifetimeEnergyProduced.toNumber() };
  for (const r of ['ore', 'steel'] as ResourceType[]) {
    out[r] = Object.values(S().grid.buffers).reduce((sum, cell) => sum.add(cell[r] ?? 0), D(0)).toNumber();
  }
  return out;
}

describe('выпуск одинаков при 20, 10 и 5 шагах в секунду', () => {
  it.each([
    ['уровень 60', 60, 1],
    ['уровень 120', 120, 1],
    ['уровень 10 с вознесением ×10', 10, 10],
    ['уровень 600 без батарей', 600, 1, 'warehouse_mk1'],
    ['уровень 60 с вознесением ×10 без батарей', 60, 10, 'warehouse_mk1'],
  ])('%s', (_name, level, ascension, battery?: string) => {
    const at = (perSecond: number) => {
      base(level, ascension, [], battery);
      return output(perSecond);
    };
    const twenty = at(20);
    expect(twenty.steel).toBeGreaterThan(0);
    for (const perSecond of [10, 5]) {
      const other = at(perSecond);
      for (const key of Object.keys(twenty)) {
        expect(other[key] / twenty[key], `${key} при ${perSecond}/с`).toBeGreaterThan(0.98);
        expect(other[key] / twenty[key], `${key} при ${perSecond}/с`).toBeLessThan(1.02);
      }
    }
  });
});

describe('бой одинаков при 20, 10 и 5 шагах в секунду', () => {
  it('убитых столько же, урон базе тот же', () => {
    const fight = (perSecond: number) => {
      base(1, 1, ['turret_mk1', 'solar_panel_mk1', 'shield_mk1', 'solar_panel_mk1']);
      // Волна полная, без скидки первого забега (bigplan 71): в слабой турель не пропускает никого.
      useGameStore.setState((s) => ({
        combat: { ...s.combat, nextWaveAt: now + 1000 },
        stats: { ...s.stats, attacksDefended: 100 },
      }));
      const kills = S().stats.enemiesKilled;
      let damage = 0;
      run(90, perSecond, () => {
        damage += S().combat.baseDamageTakenPerSecond.toNumber() / perSecond;
      });
      return { kills: S().stats.enemiesKilled - kills, damage };
    };
    const twenty = fight(20);
    expect(twenty.kills).toBeGreaterThan(2);
    expect(twenty.damage).toBeGreaterThan(5);
    for (const perSecond of [10, 5]) {
      const other = fight(perSecond);
      expect(Math.abs(other.kills - twenty.kills), `убито при ${perSecond}/с`).toBeLessThanOrEqual(1);
      expect(other.damage / twenty.damage, `урон при ${perSecond}/с`).toBeGreaterThan(0.95);
      expect(other.damage / twenty.damage, `урон при ${perSecond}/с`).toBeLessThan(1.05);
    }
  });
});
