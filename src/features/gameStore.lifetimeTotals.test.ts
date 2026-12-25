/**
 * Счётчики под достижения «Произведите N» и «Непобедимый» (аудит 12.2026, п. 167).
 *
 * Поле «произведено за всё время» было, но его никто не заполнял, и достижения смотрели на запас.
 * «Непобедимый» обещал атаки на платформы, а считал волны базы.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLoadedSave, resetTickSchedule, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { createPlatformEnemy } from '../core/constants/enemies';
import { setTuningOverrides } from '../core/tuning/tuning';
import { D } from '../core/math/format';
import type { ResourceType, SpacePlatform } from '../core/gameTypes';

const S = () => useGameStore.getState();
const produced = (r: ResourceType) => S().stats.lifetimeResourcesProduced[r]?.toNumber() ?? 0;
const steps = (n: number, dt = 0.1) => {
  for (let i = 0; i < n; i += 1) {
    vi.advanceTimersByTime(dt * 1000);
    S().tick(dt);
  }
};

const mine = () =>
  useGameStore.setState((s) => ({
    grid: {
      ...s.grid,
      tiles: { '1,1': 'generator_mk1', '1,2': 'miner_mk1' },
      deposits: { ...s.grid.deposits, '1,2': 'ore' },
      depositReserves: { ...s.grid.depositReserves, '1,2': { left: '1e9', total: '1e9' } as never },
      buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '100', ore: '0' } },
    },
    buildings: s.buildings.map((b) => ({ ...b, count: ['generator_mk1', 'miner_mk1'].includes(b.id) ? 1 : 0 })),
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
    combat: { ...s.combat, nextWaveAt: Date.now() + 1e12, waveEndsAt: 0 },
  }));

const platform = (patch: (p: SpacePlatform) => Partial<SpacePlatform>) => {
  useGameStore.setState((s) => ({
    currency: { ...s.currency, credits: D(1e6), influence: D(1e4) },
    research: { ...s.research, technologies: { ...s.research.technologies, defense_systems: true } },
  }));
  if (S().galaxies.platforms.length === 0) S().createPlatform(S().galaxies.currentGalaxyId, 'Тестовая');
  useGameStore.setState((s) => ({
    galaxies: { ...s.galaxies, platforms: s.galaxies.platforms.map((p) => ({ ...p, ...patch(p) })) },
  }));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
  setTuningOverrides({});
  S().resetGame();
  resetTickSchedule();
});
afterEach(() => {
  vi.useRealTimers();
  S().resetGame();
});

describe('произведено за всё время', () => {
  it('растёт на выпуск шахты и не уменьшается, когда руду потратили', () => {
    mine();
    steps(50);
    const buffers = S().grid.buffers;
    const onHand = D(buffers.base?.ore ?? 0).add(D(buffers['1,2']?.ore ?? 0)).toNumber();
    const total = produced('ore');
    expect(total).toBeGreaterThan(0);
    // Итог отстаёт от добытого не больше чем на секунду.
    expect(total).toBeLessThanOrEqual(onHand + 1e-9);
    expect(total).toBeGreaterThan(onHand * 0.7);

    S().addResource('ore', D(-1e6));
    steps(20);
    expect(produced('ore')).toBeGreaterThan(total);
    expect(produced('energy')).toBe(0);
  });

  it('купленное и выданное не считается', () => {
    useGameStore.setState((s) => ({ currency: { ...s.currency, credits: D(1e6) } }));
    S().buyResource('ore', D(50));
    S().addResource('ore', D(50));
    expect(S().resources.ore.amount.toNumber()).toBeGreaterThanOrEqual(100);
    steps(20);
    expect(produced('ore')).toBe(0);
  });

  it('stats не пересоздаётся на каждом шаге', () => {
    mine();
    steps(20);
    const seen = new Set<unknown>();
    for (let i = 0; i < 20; i += 1) { steps(1); seen.add(S().stats); }
    expect(seen.size).toBeLessThanOrEqual(3);
  });

  it('считает и выпуск платформы', () => {
    platform((p) => ({
      grid: { ...p.grid, tiles: { '0,0': 'solar_panel_mk1', '1,1': 'miner_mk1' }, deposits: { '1,1': 'ore' } },
      combat: { ...p.combat, nextWaveAt: Date.now() + 1e12 },
    }));
    steps(3, 1);
    expect(produced('ore')).toBeCloseTo(S().galaxies.platforms[0].resources.ore.amount.toNumber(), 6);
    expect(produced('ore')).toBeGreaterThan(0);
  });

  it('считает офлайн-добычу — ровно то, что легло на склад', () => {
    mine();
    steps(5);
    const before = S().resources.ore.amount;
    const made = produced('ore');
    S().creditOfflineMining(Date.now() - 600_000);
    const gained = S().resources.ore.amount.sub(before).toNumber();
    expect(gained).toBeGreaterThan(10);
    // Руду в отсутствие никто не тратил: произведено столько же, сколько прибыло.
    expect(produced('ore') - made).toBeCloseTo(gained, 0);
  });

  it('старый сейв начинает с текущего запаса, новый — со своего итога', () => {
    useGameStore.setState((s) => ({
      resources: { ...s.resources, steel: { ...s.resources.steel, amount: D(250) } },
      stats: { ...s.stats, lifetimeResourcesProduced: { ore: D(7) } },
    }));
    const payload = JSON.parse(JSON.stringify(serializeGame(S())));
    applyLoadedSave(payload);
    expect(produced('ore')).toBe(7);
    expect(produced('steel')).toBe(0);

    const old = JSON.parse(JSON.stringify(payload));
    delete old.stats.platformDefenseStreak;
    old.stats.lifetimeResourcesProduced = {};
    applyLoadedSave(old);
    expect(produced('steel')).toBe(250);
    expect(produced('energy')).toBe(0);
  });
});

describe('атаки на платформы подряд', () => {
  const attack = (p: SpacePlatform, hp: number, enemyHp: number): Partial<SpacePlatform> => ({
    hp: D(hp), armor: D(0), shieldHp: D(0),
    grid: { ...p.grid, tiles: { '0,0': 'solar_panel_mk1', '1,1': 'defense_turret_mk1' } },
    combat: {
      ...p.combat, nextWaveAt: Date.now() + 1e12,
      enemies: [{ ...createPlatformEnemy('pirate_raider', 1), hp: D(enemyHp) }],
    },
  });

  it('отбитая атака прибавляет одну, а тишина после неё — ничего', () => {
    platform((p) => attack(p, 1000, 0.001));
    steps(1);
    expect(S().galaxies.platforms[0].combat.enemies).toHaveLength(0);
    expect(S().stats.platformDefenseStreak).toBe(1);
    steps(10);
    expect(S().stats.platformDefenseStreak).toBe(1);
    // Волны базы — другой счётчик.
    expect(S().stats.attacksDefended).toBe(0);
  });

  it('потеря платформы начинает счёт заново', () => {
    useGameStore.setState((s) => ({ stats: { ...s.stats, platformDefenseStreak: 30 } }));
    platform((p) => attack(p, 0.0001, 1e9));
    steps(1);
    expect(S().galaxies.platforms).toHaveLength(0);
    expect(S().stats.platformDefenseStreak).toBe(0);
  });
});
