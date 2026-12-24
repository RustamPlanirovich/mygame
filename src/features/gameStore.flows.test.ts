/**
 * Перевозки для слоя «Потоки» (аудит 12.2026, п. 198): слой включён — записаны все, выключен —
 * ни одной, и в сейв они не попадают.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { useUiStore } from './uiStore';
import { serializeGame } from './gameSave';
import type { GameState } from '../core/gameTypes';

const S = () => useGameStore.getState();
const START = 1_800_000_000_000;
const MINERS = 300;
let now = START;

beforeEach(() => {
  now = START;
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  S().resetGame();
  const tiles: Record<string, string> = {};
  const deposits: Record<string, string> = {};
  // Через одну: шахта работает рядом с источником энергии.
  for (let i = 0; i < MINERS * 2; i++) {
    const key = `${i % 25},${Math.floor(i / 25)}`;
    tiles[key] = i % 2 === 0 ? 'miner_mk1' : 'solar_panel_mk1';
    if (i % 2 === 0) deposits[key] = 'ore';
  }
  useGameStore.setState((s) => ({
    grid: { ...s.grid, width: 60, height: 60, basePos: { x: 40, y: 40 }, tiles, deposits: deposits as GameState['grid']['deposits'], depositReserves: {}, tileJobs: {} },
    buildings: s.buildings.map((b) => ({ ...b, count: b.id === 'miner_mk1' || b.id === 'solar_panel_mk1' ? MINERS : 0 })),
    combat: { ...s.combat, nextWaveAt: now + 1e12 },
  }));
});
afterEach(() => {
  useUiStore.setState({ showFlows: false });
  vi.restoreAllMocks();
});

/** Сколько клеток отдали руду за `steps` шагов. */
function senders(steps: number): number {
  const seen = new Set<string>();
  for (let i = 0; i < steps; i++) {
    now += 100;
    S().tick(0.1);
    for (const t of S().grid.activeTransports ?? []) if (t.resource === 'ore') seen.add(`${t.from.x},${t.from.y}`);
  }
  return seen.size;
}

it('слой включён: на карте видна каждая шахта, а не первые двести', () => {
  useUiStore.setState({ showFlows: true });
  const ore = Number(S().grid.buffers.base?.ore ?? 0);
  expect(senders(80)).toBe(MINERS);
  expect(Number(S().grid.buffers.base?.ore ?? 0)).toBeGreaterThan(ore);
  expect(serializeGame(S()).grid).not.toHaveProperty('activeTransports');
});

it('слой выключен: ничего не записывается, а руда едет так же', () => {
  expect(senders(80)).toBe(0);
  expect(Number(S().grid.buffers.base?.ore ?? 0)).toBeGreaterThan(0);
});
