/** Волны самого первого забега (bigplan 71): ждут дольше и растут, а со второй главы — прежние. */
import { describe, expect, it } from 'vitest';
import {
  FIRST_RUN_SOFT_WAVES,
  FIRST_WAVE_DELAY_SECONDS,
  SPAWN_INTERVAL_SECONDS,
  firstWaveDelaySeconds,
  isFirstRun,
  spawnIntervalSeconds,
} from './combatParams';

const run = (prestigeCount: number, ascensionCount = 0, day: string | null = null) => ({
  prestige: { prestigeCount },
  ascension: { ascensionCount },
  daily: { day },
});

describe('первый забег', () => {
  it('ни перезапуска, ни вознесения; карта дня — не он', () => {
    expect(isFirstRun(run(0))).toBe(true);
    expect(isFirstRun(run(1))).toBe(false);
    expect(isFirstRun(run(0, 1))).toBe(false);
    expect(isFirstRun(run(0, 0, '2026-12-24'))).toBe(false);
  });

  it('волны растут с каждой отбитой и доходят до обычной', () => {
    const full = SPAWN_INTERVAL_SECONDS.get();
    const intervals = [0, 1, 2, 3, 4].map((defended) => spawnIntervalSeconds(true, defended));
    expect(intervals.slice(0, 3)).toEqual([full * 4, full * 2, full / 0.75]);
    expect(intervals.slice(FIRST_RUN_SOFT_WAVES.get())).toEqual([full, full]);
  });

  it('дальше — ни отсрочки, ни скидки', () => {
    expect(firstWaveDelaySeconds(false)).toBe(FIRST_WAVE_DELAY_SECONDS.get());
    expect(firstWaveDelaySeconds(true)).toBeGreaterThan(FIRST_WAVE_DELAY_SECONDS.get());
    expect(spawnIntervalSeconds(false, 0)).toBe(SPAWN_INTERVAL_SECONDS.get());
  });
});
