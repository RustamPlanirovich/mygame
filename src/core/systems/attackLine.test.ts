/** Строка об атаке говорит то же, чем волна кончится (bigplan 73). С настоящим боем сверяет gameStore.waves.test.ts. */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import type { Enemy, GameState } from '../gameTypes';
import { MAP_DEFINITIONS } from '../constants/maps';
import { D } from '../math/format';
import { attackLine, waveOutcome } from './attackLine';

const S = () => useGameStore.getState();
const NOW = 1_800_000_000_000;

/** База с турелями и волна, которая выпускает врагов ещё `left` секунд. */
const attack = (turrets: number, left: number, combat: Partial<GameState['combat']> = {}) =>
  useGameStore.setState((s) => ({
    grid: { ...s.grid, tiles: Object.fromEntries(Array.from({ length: turrets }, (_, i) => [`${i},0`, 'turret_mk1'])) as never },
    resources: { ...s.resources, energy: { ...s.resources.energy, amount: D(1e6) } },
    stats: { ...s.stats, attacksDefended: 50 },
    combat: {
      ...s.combat,
      waveEndsAt: left > 0 ? NOW + left * 1000 : NOW - 1000,
      nextSpawnAt: NOW + 500,
      wave: { power: 1, hullLost: 0, soft: false },
      ...combat,
    },
  }));
const line = () => attackLine(S(), NOW);
const enemy = (distance: number, hp = 15): Enemy =>
  ({ id: `e${distance}`, type: 'scout', hp: D(hp), maxHp: D(hp), distance, speed: 0.1, order: 1, power: 1 });

beforeEach(() => S().resetGame());

describe('строка об атаке', () => {
  it('нет волны и нет врагов — строки нет; на мирной карте тоже', () => {
    attack(1, 0);
    expect(line()).toBeNull();
    attack(1, 12);
    expect(line()).not.toBeNull();
    const peaceful = Object.values(MAP_DEFINITIONS).find((m) => m.modifiers.includes('peaceful'))!;
    useGameStore.setState((s) => ({ maps: { ...s.maps, currentMapId: peaceful.id as never } }));
    expect(line()).toBeNull();
  });

  it('оборона держит — спокойно, не держит — сколько потеряет корпус', () => {
    attack(8, 12);
    expect(line()).toEqual({ text: 'Атака · 12с · держим', tone: 'calm', secondsLeft: 12, holds: true });
    attack(0, 12);
    const bad = line()!;
    expect(bad).toMatchObject({ tone: 'danger', secondsLeft: 12, holds: false });
    expect(bad.text).toMatch(/^Атака · 12с · корпус −\d+$/);
  });

  it('потерянное в этой волне считается: остаток отобьём, а волна всё равно не чистая', () => {
    attack(8, 12, { baseHp: D(60), wave: { power: 1, hullLost: 40, soft: false } });
    expect(line()).toMatchObject({ holds: false, text: 'Атака · 12с · корпус −40' });
  });

  it('спешит за боем: чем меньше осталось врагов, тем меньше впереди потерь', () => {
    attack(0, 20);
    const early = Number(line()!.text.split('−')[1]);
    attack(0, 3);
    const late = Number(line()!.text.split('−')[1]);
    expect(late).toBeLessThan(early);
  });

  it('срок волны вышел, а враги ещё летят — называет их число', () => {
    attack(8, 0, { enemies: [enemy(0.9), enemy(0.8)] });
    expect(line()).toMatchObject({ text: 'Атака · врагов 2 · держим', secondsLeft: 0 });
    attack(0, 0, { enemies: [enemy(0.9), enemy(0.8)] });
    expect(line()!.tone).toBe('danger');
  });

  it('корпус разбит — так и сказано', () => {
    attack(1, 12, { baseHp: D(0), wave: { power: 1, hullLost: 100, soft: false } });
    expect(line()).toMatchObject({ text: 'Атака · 12с · корпус разбит', tone: 'danger' });
  });
});

describe('исход рядом с отсчётом (bigplan 77)', () => {
  const next = (verdict: 'holds' | 'leaks' | 'breaks', hullLost: number) => ({ verdict, outcome: { leaked: 0, total: 5, hullLost } });

  it('держит — спокойно, задет — жёлтым, пробит — красным', () => {
    expect(waveOutcome(next('holds', 0.4), 100)).toEqual({ text: 'держим', tone: 'calm' });
    expect(waveOutcome(next('leaks', 11.2), 100)).toEqual({ text: 'корпус −12', tone: 'warning' });
    expect(waveOutcome(next('breaks', 64), 100)).toEqual({ text: 'корпус −64', tone: 'danger' });
  });

  it('корпус не теряет больше, чем в нём есть', () => {
    expect(waveOutcome(next('breaks', 119), 100).text).toBe('корпус −100');
  });
});
