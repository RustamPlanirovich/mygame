/** Тексты и сроки сигналов — из тех же чисел, по которым они действуют (аудит 12.2026, п. 61). */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  boostLabel,
  calculateNextSignalTime,
  createBoostFromReward,
  generateSignalReward,
  getSignalRewardDescription,
  spawnSignal,
} from './signalHelpers';
import Decimal from 'break_eternity.js';
import type { ActiveSignal, SignalType } from '../core/gameTypes';
import { setTuningOverrides } from '../core/tuning/tuning';

afterEach(() => vi.restoreAllMocks());

const signal = (type: SignalType, reward = generateSignalReward(type, {}, 7)): ActiveSignal =>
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
    expect(getSignalRewardDescription(generateSignalReward('production_boost', {}, 7))).toContain('×7 на 30с');
    expect(getSignalRewardDescription(generateSignalReward('energy_surge', {}, 7))).toContain('не тратят энергию');
  });

  it('«скачок» из старого сейва, где про энергию не записано, тоже действует', () => {
    const old = signal('energy_surge', { type: 'boost', productionMultiplier: 1, boostDuration: 60_000 });
    expect(createBoostFromReward(old)!.energyCost).toBe(0);
  });

  it('сигнал ждёт полминуты и успевает уйти до следующего (bigplan 78)', () => {
    const signal = spawnSignal({}, 1);
    expect(signal.expiresAt - signal.spawnedAt).toBe(30_000);
    expect(calculateNextSignalTime() - Date.now()).toBeGreaterThan(signal.duration);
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

  it('ресурсы названы, а цена всего — в кредитах', () => {
    // «5 видов ресурсов» не говорило ни что это, ни стоит ли нажимать (bigplan 77).
    expect(cache(1)).toMatch(/^Руда 5 · всего ≈\s\d+\s₡$/);
    expect(cache(2)).toMatch(/^(?=.*Руда 5)(?=.*Лёд 5)[^и]* · всего ≈\s\d+\s₡$/);
    expect(cache(5)).toMatch(/ и ещё 3 · всего ≈\s\d+\s₡$/);
  });

  it('число склоняется', () => {
    expect(getSignalRewardDescription({ type: 'instant', researchPoints: new Decimal(1) })).toBe('1 очко исследований');
    expect(getSignalRewardDescription({ type: 'instant', researchPoints: new Decimal(30) })).toBe('30 очков исследований');
  });

  it('числа — с разрядами и без сотых: «2.04K» читали как две монеты', () => {
    const text = getSignalRewardDescription(generateSignalReward('lucky_find', {}, 7));
    expect(text).toContain(`5\u00a0000`);
    expect(text).not.toMatch(/\.\d|K/);
  });
});

describe('награды по главам (bigplan 72)', () => {
  const perChapter = (type: SignalType, pick: (r: ReturnType<typeof generateSignalReward>) => Decimal | undefined) =>
    [1, 2, 3, 4, 5, 6, 7, 8].map((chapter) => pick(generateSignalReward(type, {}, chapter))?.toNumber());

  it('комета растёт от главы к главе и после последней не меняется', () => {
    expect(perChapter('golden_comet', (r) => r.credits)).toEqual([2040, 8163, 18367, 32653, 51020, 73469, 100_000, 100_000]);
    expect(perChapter('golden_comet', (r) => r.researchPoints)).toEqual([2, 8, 18, 32, 51, 73, 100, 100]);
    expect(perChapter('golden_comet', (r) => r.darkMatter)).toEqual([0, 0, 1, 3, 5, 7, 10, 10]);
  });

  it('«Удачная находка» — той же долей: частый сигнал не дороже редкой кометы', () => {
    const find = perChapter('lucky_find', (r) => r.credits);
    expect(find).toEqual([204, 816, 1836, 3265, 5102, 7346, 10_000, 10_000]);
    expect(perChapter('lucky_find', (r) => r.resources?.ore)?.[0]).toBe(102);
    const comet = perChapter('golden_comet', (r) => r.credits);
    for (const [i, credits] of find.entries()) expect(credits!).toBeLessThan(comet[i]!);
  });

  it('нуля тёмной материи на плашке нет', () => {
    expect(getSignalRewardDescription(generateSignalReward('golden_comet', {}, 1))).toBe('2\u00a0040 ₡, 2 очка исследований');
    expect(getSignalRewardDescription(generateSignalReward('golden_comet', {}, 7))).toContain('10 тёмной материи');
  });

  it('база и рост — в редакторе', () => {
    setTuningOverrides({ 'signals.comet_credits': 49_000, 'signals.chapter_power': 1 });
    expect(generateSignalReward('golden_comet', {}, 1).credits?.toNumber()).toBe(7_000);
    setTuningOverrides({ 'signals.chapter_power': 0 });
    expect(generateSignalReward('golden_comet', {}, 1).credits?.toNumber()).toBe(100_000);
    setTuningOverrides({});
  });
});
