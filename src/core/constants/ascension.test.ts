/**
 * Требования вознесения (bigplan 72): в счёт идут QP, которые дал бы престиж сейчас, а порог 100 000 берётся
 * часами работы четырёх мегаструктур — не минутами и не сотнями часов.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { setTuningOverrides } from '../tuning/tuning';
import type { GameState, MegastructureId } from '../gameTypes';
import { BASE_ASCENSION_REQUIREMENTS, ascensionStatus } from './ascension';
import { INITIAL_PRESTIGE } from './initialState';
import { MEGASTRUCTURES, megastructureEffects } from './megastructures';
import { calculateQuantumPoints, type QuantumPointsInput } from './prestige';

const IDS = Object.keys(MEGASTRUCTURES) as MegastructureId[];
const built = Object.fromEntries(
  IDS.map((id) => [id, { completedAt: 1, buildProgress: 100, active: true }]),
) as unknown as GameState['megastructures']['built'];

const status = (earned: number, pending: number, over: { prestigeCount?: number; built?: typeof built } = {}) =>
  ascensionStatus({
    prestige: { ...INITIAL_PRESTIGE, prestigeCount: over.prestigeCount ?? 6, lifetimeQuantumPoints: earned },
    megastructures: { funds: {}, constructionQueue: [], built: over.built ?? built },
    calculatePrestigeGain: () => pending,
  });

afterEach(() => setTuningOverrides({}));

describe('порог QP', () => {
  it('складывается из зачисленного и того, что дал бы престиж сейчас', () => {
    expect(status(84, 99_916).quantumPoints).toEqual({ have: 100_000, need: 100_000, met: true, earned: 84, pending: 99_916 });
    expect(status(84, 99_916).met).toBe(true);
    expect(status(84, 99_915).met).toBe(false);
    expect(status(100_000, 0).met).toBe(true);
  });

  it('престижей и мегаструктур он не заменяет', () => {
    expect(status(0, 1e9, { prestigeCount: 5 }).met).toBe(false);
    expect(status(0, 1e9, { built: {} }).met).toBe(false);
  });
});

describe('сколько ждать первого вознесения', () => {
  /** Часы работы четырёх мегаструктур до порога: сценарий без единого другого дохода. */
  const hours = (prestigeCount: number, multiplier = 1): number => {
    const perHour = megastructureEffects(built).influencePerSecond * 3600;
    for (let h = 0; h < 2_000; h += 0.25) {
      const run: QuantumPointsInput = {
        runCredits: D(0),
        researchPoints: D(0),
        influence: D(perHour * h),
        megastructuresBuilt: IDS.length,
        endingsAchieved: 0,
        prestigeCount,
      };
      if (calculateQuantumPoints(run) * multiplier >= BASE_ASCENSION_REQUIREMENTS.minQuantumPoints) return h;
    }
    return Infinity;
  };

  it('около десяти часов, лишние престижи не запирают, следующий круг быстрее', () => {
    expect(hours(6)).toBeGreaterThan(8);
    expect(hours(6)).toBeLessThan(13);
    expect(hours(10)).toBeLessThan(24);
    expect(hours(6, 1.5)).toBeLessThan(hours(6) * 0.7);
  });

  it('чистый корень запер бы вознесение: порог влияния нельзя просто убрать вниз', () => {
    setTuningOverrides({ 'prestige.qp.influence_knee': 100 });
    expect(hours(6)).toBeGreaterThan(300);
  });
});
