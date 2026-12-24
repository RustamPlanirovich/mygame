/** Угроза: от неё растут волны у базы, и она же не даёт застрять с разбитым корпусом (bigplan 72). */
import { describe, expect, it } from 'vitest';
import { INITIAL_COMBAT, INITIAL_PRESTIGE } from '../constants/initialState';
import { D } from '../math/format';
import { closeWave, startWave, threatAfterWave, threatChapter, waveDamageFactor, wavePower, waveReward, type ThreatInput } from './waveThreat';

const CHAPTERS = [1, 2, 3, 4, 5, 6, 7];
const clean = { lostShare: 0, soft: false, defended: true };

const state = (over: { prestige?: number; ascension?: number; day?: string | null; threat?: number; defended?: number } = {}): ThreatInput =>
  ({
    prestige: { ...INITIAL_PRESTIGE, prestigeCount: over.prestige ?? 0 },
    ascension: { ascensionCount: over.ascension ?? 0 },
    daily: { day: over.day ?? null },
    combat: { ...INITIAL_COMBAT, threat: over.threat ?? 0 },
    stats: { attacksDefended: over.defended ?? 0, contractsCompleted: 12 },
    culture: { currentLevel: 5 },
  }) as unknown as ThreatInput;

describe('сила волны', () => {
  it('первая волна забега одинакова в любой главе — её держит стартовая турель', () => {
    for (const chapter of CHAPTERS) expect(wavePower(chapter, 0)).toBe(1);
  });

  it('растёт с каждой победой и с главой, потолка нет, но рост замедляется', () => {
    for (const chapter of CHAPTERS) {
      const powers = [0, 1, 10, 100, 1000, 10_000].map((threat) => wavePower(chapter, threat));
      for (let i = 1; i < powers.length; i++) expect(powers[i]).toBeGreaterThan(powers[i - 1]);
      expect(wavePower(chapter, 101) - wavePower(chapter, 100)).toBeLessThan(wavePower(chapter, 1) - 1);
    }
    for (const threat of [1, 50, 979]) {
      for (let i = 1; i < CHAPTERS.length; i++) {
        expect(wavePower(CHAPTERS[i], threat)).toBeGreaterThan(wavePower(CHAPTERS[i - 1], threat));
      }
    }
    // Находка прохождения: на 979-й атаке шестой главы враги были те же, что в первой.
    expect(wavePower(6, 979)).toBeGreaterThan(10);
  });

  it('ниже нуля — слабее паспортной, но не исчезает', () => {
    expect(wavePower(4, -3)).toBeLessThan(1);
    expect(wavePower(4, -6)).toBeLessThan(wavePower(4, -3));
    expect(wavePower(4, -1000)).toBe(wavePower(4, -10));
    expect(wavePower(4, -1000)).toBeGreaterThan(0.2);
  });

  it('урон растёт медленнее прочности: корпус базы всегда один и тот же', () => {
    expect(waveDamageFactor(1)).toBe(1);
    expect(waveDamageFactor(9)).toBeCloseTo(3);
  });
});

describe('глава волны', () => {
  it('до вознесения — глава игрока, после — счёт с первой', () => {
    expect(threatChapter(state({ prestige: 6 }))).toBe(7);
    // Контракты и культура — пожизненные улики: по ним пустое поле оказалось бы сразу в третьей главе.
    expect(threatChapter(state({ prestige: 0, ascension: 1 }))).toBe(1);
  });

  it('«Карта дня» у всех одна: глава игрока на неё не влияет', () => {
    expect(threatChapter(state({ prestige: 6, day: '2026-12-24' }))).toBe(1);
    expect(startWave(state({ prestige: 6, day: '2026-12-24', threat: 20 })).power).toBe(wavePower(1, 20));
  });
});

describe('угроза после волны', () => {
  it('без потерь — плюс один, царапина не в счёт', () => {
    expect(threatAfterWave(37, clean)).toBe(38);
    expect(threatAfterWave(37, { ...clean, lostShare: 0.02 })).toBe(38);
    expect(threatAfterWave(-4, clean)).toBe(-3);
  });

  it('корпус задет — вниз, и тем сильнее, чем больше он потерял', () => {
    const after = [0.1, 0.5, 1].map((lostShare) => threatAfterWave(100, { ...clean, lostShare }));
    expect(after[0]).toBeLessThan(100);
    expect(after[1]).toBeLessThan(after[0]);
    expect(after[2]).toBeLessThanOrEqual(50);
  });

  it('внезапно ослабевшая база выбирается за десяток волн, а не за ночь', () => {
    let threat = 1000;
    let waves = 0;
    while (threat > 0) {
      threat = threatAfterWave(threat, { ...clean, lostShare: 1 });
      waves++;
    }
    expect(waves).toBeLessThanOrEqual(10);
  });

  it('учебная волна угрозу не поднимает, но пробоина и её опускает', () => {
    expect(threatAfterWave(0, { ...clean, soft: true })).toBe(0);
    expect(threatAfterWave(0, { lostShare: 0.4, soft: true, defended: true })).toBeLessThan(0);
  });

  it('без обороны послабления нет: не строить её вовсе не выгоднее', () => {
    expect(threatAfterWave(0, { lostShare: 1, soft: false, defended: false })).toBe(0);
    expect(threatAfterWave(5, { lostShare: 1, soft: false, defended: false })).toBe(0);
    // Турель снесли при послаблении: оно не растёт, но волна и не прыгает.
    expect(threatAfterWave(-4, { lostShare: 1, soft: false, defended: false })).toBe(-4);
  });
});

describe('награда за волну', () => {
  const peak = D(100);
  it('паспортная волна не даёт ничего, дальше растёт с силой', () => {
    expect(waveReward(1, peak).toNumber()).toBe(0);
    expect(waveReward(0.4, peak).toNumber()).toBe(0);
    expect(waveReward(4, peak).gt(waveReward(2, peak))).toBe(true);
  });

  it('пятой части выпуска не обгоняет ни при какой силе', () => {
    for (const power of [5, 20, 1e6]) expect(waveReward(power, peak).toNumber()).toBeLessThanOrEqual(100 * 120 * 0.2);
    expect(waveReward(1e6, D('1e400')).toString()).not.toContain('NaN');
  });

  it('за разбитый корпус не платят', () => {
    const base = { threat: 40, hullMax: 100, defended: true, peakValuePerSec: peak };
    const wave = { power: 4, hullLost: 0, soft: false };
    expect(closeWave(wave, { ...base, alive: true }).credits.gt(0)).toBe(true);
    const lost = closeWave({ ...wave, hullLost: 100 }, { ...base, alive: false });
    expect(lost.credits.toNumber()).toBe(0);
    expect(lost.threatAfter).toBeLessThan(40);
  });
});
