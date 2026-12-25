/** Сейчас или подождать (bigplan 77): срок до порога, что растёт быстрее, на что хватит очков. */
import { describe, expect, it } from 'vitest';
import { INITIAL_PRESTIGE } from '../constants/initialState';
import { amountForPoints, forecastQuantumPointsInput, quantumPointBreakdown, quantumPointSources, softenedPoints, type QuantumPointsInput } from '../constants/prestige';
import { ascensionGain, nextAscensionGain } from '../constants/ascension';
import { D } from '../math/format';
import { fastestSource, secondsUntil, shopPromise, technologyPoints } from './quantumOutlook';

const input = (over: Partial<QuantumPointsInput> = {}): QuantumPointsInput => ({
  runCredits: D(0), researchPoints: D(0), influence: D(0), megastructuresBuilt: 0, endingsAchieved: 0, prestigeCount: 0, ...over,
});

describe('срок до порога', () => {
  it('находит первую секунду, когда очков хватает, — и там, где отдача падает по корню', () => {
    const at = (seconds: number) =>
      quantumPointBreakdown(forecastQuantumPointsInput(input(), { credits: D(0), researchPoints: D(0), influence: D(6_000) }, seconds)).total;
    for (const need of [100, 50_000, 100_000]) {
      const seconds = secondsUntil(at, need)!;
      expect(at(seconds)).toBeGreaterThanOrEqual(need);
      expect(at(seconds * 0.98)).toBeLessThan(need);
    }
  });

  it('уже хватает — ноль; не растёт — срока нет', () => {
    expect(secondsUntil(() => 5, 5)).toBe(0);
    expect(secondsUntil(() => 4, 5)).toBeNull();
  });

  it('называет валюту, которая приносит больше очков, а не ту, что стояла первой', () => {
    const later = input({ runCredits: D(1e6), influence: D(90_000) });
    expect(fastestSource(input(), later)).toBe('влияние');
    expect(fastestSource(input(), input())).toBeNull();
  });
});

describe('сколько осталось до следующего очка', () => {
  it('порог валюты обратен её тарифу — и до перегиба, и после', () => {
    for (const points of [1, 7, 999, 1_000, 1_001, 5_000]) {
      const need = amountForPoints(points, 500, 1_000);
      expect(softenedPoints(need.mul(1.000001), 500, 1_000), String(points)).toBe(points);
      expect(softenedPoints(need.mul(0.999), 500, 1_000), String(points)).toBeLessThan(points);
    }
  });

  it('пик, технологии и влияние — словами экрана; большому числу порог не нужен', () => {
    const next = (over: Partial<QuantumPointsInput>) =>
      Object.fromEntries(quantumPointSources(input(over)).map((source) => [source.id, source.next]));
    const few = next({ peakValuePerSec: D(11.9), technologiesResearched: 2, influence: D(1_170) });
    expect(few.peak).toBe('до +4 — 16 ₡/с');
    expect(few.technologies).toBe('до +1 — ещё 1');
    expect(few.influence).toBe('до +2 — ещё 830');
    expect(next({ influence: D(1e6) }).influence).toBe('');
  });
});

describe('ещё немного технологий', () => {
  const two = input({ technologiesResearched: 2, researchPoints: D(4_000) });

  it('одна технология закрывает тройку — и очков на неё хватает', () => {
    expect(technologyPoints(two, 1, [500, 900], 4_000)).toEqual({ count: 1, qp: 1 });
    expect(technologyPoints(input({ technologiesResearched: 1 }), 1, [500, 900], 4_000)).toEqual({ count: 2, qp: 1 });
  });

  it('не хватает очков, или трата съедает столько же — молчит', () => {
    expect(technologyPoints(two, 1, [5_000], 4_000)).toBeNull();
    expect(technologyPoints(input({ technologiesResearched: 2, researchPoints: D(50_000) }), 1, [1_000], 50_000)).toBeNull();
  });
});

describe('на что хватит очков', () => {
  it('две покупки — только если хватает на обе сразу', () => {
    expect(shopPromise(INITIAL_PRESTIGE, 0, [])).toBe('');
    expect(shopPromise(INITIAL_PRESTIGE, 3, [])).toBe('хватит на «Квантовый Стартер»');
    expect(shopPromise(INITIAL_PRESTIGE, 9, [])).toMatch(/^хватит на «[^»]+»$/);
    expect(shopPromise(INITIAL_PRESTIGE, 11, [])).toMatch(/^хватит на «[^»]+» и «[^»]+»$/);
  });
});

describe('Ascension Points (bigplan 77)', () => {
  it('следующая прибавка — ровно там, где формула даёт больше', () => {
    expect(ascensionGain(100_000, 0, 1)).toBe(5);
    expect(nextAscensionGain(123_653, 0, 1)).toEqual({ at: 1_000_000, gain: 6 });
    expect(nextAscensionGain(100_000, 1, 1)).toEqual({ at: 1_000_000, gain: 12 });
    for (const points of [100_000, 999_999, 1_000_000, 5e9]) {
      const { at, gain } = nextAscensionGain(points, 2, 1.25);
      expect(gain).toBeGreaterThan(ascensionGain(points, 2, 1.25));
      expect(ascensionGain(at * 0.999, 2, 1.25)).toBe(ascensionGain(points, 2, 1.25));
    }
  });
});
