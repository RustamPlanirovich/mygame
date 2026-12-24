/** Тексты и сроки сигналов — из тех же чисел, по которым они действуют (аудит 12.2026, п. 61). */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  boostLabel,
  calculateNextSignalTime,
  createBoostFromReward,
  generateSignalReward,
  getSignalRewardDescription,
} from './signalHelpers';
import Decimal from 'break_eternity.js';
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

  it('сигнал приходит раз в 2–5 минут, а не втрое чаще', () => {
    vi.spyOn(Date, 'now').mockReturnValue(0);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(calculateNextSignalTime()).toBe(2 * 60_000);
    vi.spyOn(Math, 'random').mockReturnValue(1);
    expect(calculateNextSignalTime()).toBe(5 * 60_000);
  });
});

describe('описание награды сигнала (bigplan 71)', () => {
  const cache = (kinds: number) =>
    getSignalRewardDescription({
      type: 'resources',
      resources: Object.fromEntries(['ore', 'ice', 'carbon', 'steel', 'copper'].slice(0, kinds).map((r) => [r, new Decimal(5)])),
    });

  it('число склоняется', () => {
    expect([1, 2, 5].map(cache)).toEqual(['1 вид ресурсов', '2 вида ресурсов', '5 видов ресурсов']);
    expect(getSignalRewardDescription({ type: 'instant', researchPoints: new Decimal(1) })).toBe('1 очко исследований');
    expect(getSignalRewardDescription({ type: 'instant', researchPoints: new Decimal(30) })).toBe('30 очков исследований');
  });

  it('крупные числа — как во всей игре, а не по языку браузера', () => {
    expect(getSignalRewardDescription(generateSignalReward('lucky_find', {}))).toBe('4 вида ресурсов, 10.00K ₡');
  });
});
