/** Тексты и сроки сигналов — из тех же чисел, по которым они действуют (аудит 12.2026, п. 61). */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SIGNAL_CONFIG,
  boostLabel,
  calculateNextSignalTime,
  createBoostFromReward,
  generateSignalReward,
  getSignalRewardDescription,
  signalIntervalRange,
} from './signalHelpers';
import type { ActiveSignal, SignalType } from '../core/gameTypes';

afterEach(() => vi.restoreAllMocks());

const signal = (type: SignalType, reward = generateSignalReward(type, {})): ActiveSignal =>
  ({ id: 's', type, position: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 0, duration: 0, reward, claimed: false }) as ActiveSignal;

describe('бусты сигналов', () => {
  it('у каждого буста есть действие, и подпись его называет', () => {
    for (const type of ['production_boost', 'time_warp', 'energy_surge'] as const) {
      const boost = createBoostFromReward(signal(type))!;
      expect(boost.multiplier !== 1 || boost.energyCost !== undefined, type).toBe(true);
      expect(boostLabel(boost)).not.toMatch(/×1$|^Буст$/);
    }
    expect(boostLabel(createBoostFromReward(signal('production_boost'))!)).toBe('Производство ×7');
    expect(boostLabel(createBoostFromReward(signal('energy_surge'))!)).toBe('Здания не тратят энергию');
    expect(getSignalRewardDescription(generateSignalReward('production_boost', {}))).toContain('×7 на 30с');
    expect(getSignalRewardDescription(generateSignalReward('energy_surge', {}))).toContain('не тратят энергию');
  });

  it('«скачок» из старого сейва, где про энергию не записано, тоже действует', () => {
    const old = signal('energy_surge', { type: 'boost', productionMultiplier: 1, boostDuration: 60_000 });
    expect(createBoostFromReward(old)!.energyCost).toBe(0);
  });

  it('обещанный интервал — тот, с которым сигнал приходит на самом деле', () => {
    vi.spyOn(Date, 'now').mockReturnValue(0);
    const { min, max } = signalIntervalRange(3.5);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(calculateNextSignalTime(3.5)).toBeCloseTo(min, 6);
    vi.spyOn(Math, 'random').mockReturnValue(1);
    expect(calculateNextSignalTime(3.5)).toBeCloseTo(max, 6);
    expect(signalIntervalRange(1)).toEqual({ min: SIGNAL_CONFIG.BASE_FREQUENCY_MIN, max: SIGNAL_CONFIG.BASE_FREQUENCY_MAX });
  });
});
