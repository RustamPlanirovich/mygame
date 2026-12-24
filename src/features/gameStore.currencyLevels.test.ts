/**
 * Уровень и выключатель лабораторий, политцентров и ферм на настоящем тике (аудит 12.2026, п. 54).
 *
 * Что было: ставка умножалась на число клеток. Улучшение брало полную цену и не давало ничего, а
 * выключенная и строящаяся лаборатория печатала очки как работающая.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setTuningOverrides } from '../core/tuning/tuning';
import type { GridState } from '../core/gameTypes';
import { resetTickSchedule, useGameStore } from './gameStore';

const S = () => useGameStore.getState();

/** Солнечная станция с запасом энергии и по одному зданию каждого вида рядом. */
const BUILDINGS = {
  '1,1': 'generator_mk1',
  '1,2': 'research_center_mk1',
  '2,1': 'political_center_mk1',
  '2,2': 'bitcoin_farm_mk1',
};

/** Прирост валют за секунду при заданных уровнях и остановленных клетках. */
function perSecond(patch: Partial<GridState> = {}) {
  S().resetGame();
  resetTickSchedule();
  useGameStore.setState((s) => ({
    grid: {
      ...s.grid,
      tiles: { ...BUILDINGS },
      buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '1e6' } },
      ...patch,
    },
    buildings: s.buildings.map((b) => ({ ...b, count: Object.values(BUILDINGS).filter((id) => id === b.id).length })),
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
    combat: { ...s.combat, nextWaveAt: Date.now() + 1e12, waveEndsAt: 0 },
  }));
  // Первый шаг отдаёт разовые награды (шаги сценария) — меряем следующий.
  S().tick(0.1);
  const before = S().currency;
  S().tick(0.1);
  const after = S().currency;
  return {
    rp: after.researchPoints.sub(before.researchPoints).toNumber() * 10,
    influence: after.influence.sub(before.influence).toNumber() * 10,
    credits: after.credits.sub(before.credits).toNumber() * 10,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
  setTuningOverrides({});
});

afterEach(() => {
  setTuningOverrides({});
  vi.useRealTimers();
});

describe('уровень валютных зданий', () => {
  it('пятый уровень даёт впятеро больше очков, влияния и кредитов', () => {
    const first = perSecond();
    expect(first.rp).toBeGreaterThan(0);
    const fifth = perSecond({ tileLevels: { '1,1': 1, '1,2': 5, '2,1': 5, '2,2': 5 } });
    expect(fifth.rp / first.rp).toBeCloseTo(5, 4);
    expect(fifth.influence / first.influence).toBeCloseTo(5, 4);
    expect(fifth.credits / first.credits).toBeCloseTo(5, 4);
  });

  it('выключенные и строящиеся клетки не печатают ничего', () => {
    const off = perSecond({ tileDisabled: { '1,2': true, '2,1': true, '2,2': true } });
    expect(off).toEqual({ rp: 0, influence: 0, credits: 0 });
    const job = { kind: 'build', buildingId: 'research_center_mk1', startedAt: Date.now(), duration: 60_000 } as const;
    const building = perSecond({ tileJobs: { '1,2': job } });
    expect(building.rp).toBe(0);
    expect(building.credits).toBeGreaterThan(0);
  });
});
