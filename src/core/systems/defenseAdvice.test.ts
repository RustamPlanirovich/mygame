/**
 * Совет «поставьте ещё турель» называет конденсатор, если она не влезает в накопитель (bigplan 71).
 */
import { describe, expect, it } from 'vitest';
import { getTunedBuildingCatalog } from '../constants/buildings';
import { INITIAL_POLITICS, INITIAL_PRESTIGE, INITIAL_RESOURCES } from '../constants/initialState';
import { D } from '../math/format';
import { BASE_TURRET_ID } from './baseDefenseStatus';
import { currentWaveHeadline, defenseStorageHint, lastWaveLine, threatReason, waveHeadline, waveVerdict, type DefenseAdviceInput } from './defenseAdvice';
import type { NextWave } from './waveForecast';

function state(turrets: number, capacity: number): DefenseAdviceInput {
  return {
    buildings: getTunedBuildingCatalog().map((b) => (b.id === BASE_TURRET_ID ? { ...b, count: turrets } : b)),
    politics: INITIAL_POLITICS,
    prestige: INITIAL_PRESTIGE,
    maps: { currentMapId: null },
    resources: { ...INITIAL_RESOURCES, energy: { ...INITIAL_RESOURCES.energy, max: D(capacity) } },
  } as unknown as DefenseAdviceInput;
}

describe('совет про оборону и накопитель', () => {
  it('первая турель в стартовый накопитель влезает, щит — нет', () => {
    const hint = defenseStorageHint(state(0, 500))!;
    expect(hint).not.toContain('турель');
    expect(hint).toContain('на щит (650 ⚡) нужны ещё 3 × «Малый Конденсатор»');
  });

  it('второй турели не хватает одного конденсатора, щиту — трёх', () => {
    expect(defenseStorageHint(state(1, 500))).toBe(
      'Накопитель держит 500 ⚡: на турель (531 ⚡) нужен ещё 1 × «Малый Конденсатор», на щит (650 ⚡) — 3.',
    );
  });

  it('накопитель вырос — подсказки нет', () => {
    expect(defenseStorageHint(state(1, 650))).toBeNull();
  });
});

describe('совет про следующую волну (bigplan 72)', () => {
  const next = (over: Partial<NextWave>): NextWave => ({
    chapter: 4, threat: 38, power: 2.6, share: 1, armed: true,
    outcome: { leaked: 0, total: 10, hullLost: 0 }, verdict: 'holds', ...over,
  });

  it('«хватает» говорит только о той обороне, которая отобьётся', () => {
    expect(waveVerdict(next({}))).toContain('Обороны хватает');
    for (const verdict of ['leaks', 'breaks'] as const) {
      const text = waveVerdict(next({ verdict, outcome: { leaked: 4, total: 10, hullLost: 61.2 } }));
      expect(text).not.toContain('хватает');
      expect(text).toMatch(/корпус потеряет около 62\./);
      expect(text).not.toContain('прорвутся');
    }
  });

  it('пустая база: «обороны нет», а не «впритык»', () => {
    const bare = waveVerdict(next({ armed: false, verdict: 'leaks', outcome: { leaked: 2, total: 3, hullLost: 26 } }));
    expect(bare).toContain('Обороны нет');
    expect(bare).not.toContain('впритык');
  });

  it('идущая волна: держит или сколько потеряет (bigplan 73)', () => {
    expect(currentWaveHeadline({ secondsLeft: 9, hullLost: 1, holds: true })).toBe('Оборона держит');
    expect(currentWaveHeadline({ secondsLeft: 9, hullLost: 41.2, holds: false })).toBe('Не держит: корпус потеряет ≈ 42');
  });

  it('первая строка «Боя» — короткий ответ на все пять исходов (bigplan 73)', () => {
    const bad = { leaked: 4, total: 10, hullLost: 87.3 };
    expect(waveHeadline(next({}))).toBe('Выдержит без потерь');
    expect(waveHeadline(next({ armed: false }))).toBe('Переживёт и без обороны');
    expect(waveHeadline(next({ verdict: 'leaks', outcome: bad }))).toBe('Впритык: корпус потеряет ≈ 88');
    expect(waveHeadline(next({ verdict: 'breaks', outcome: bad }))).toBe('Не выдержит: корпус потеряет ≈ 88');
    expect(waveHeadline(next({ armed: false, verdict: 'breaks', outcome: bad }))).toBe('Обороны нет: корпус потеряет ≈ 88');
  });

  it('причина названа: глава и угроза, послабление, учебная волна', () => {
    expect(threatReason(next({}))).toContain('Глава 4, угроза 38');
    expect(threatReason(next({ threat: -5 }))).toContain('слабее обычных');
    expect(threatReason(next({ threat: 0 }))).toContain('следующая будет сильнее');
    expect(threatReason(next({ share: 0.5 }))).toContain('50');
  });

  it('прошлая волна: исход, награда и что стало с угрозой', () => {
    const report = { power: 2.4, lostShare: 0, threatBefore: 37, threatAfter: 38, credits: D(709) };
    expect(lastWaveLine(report)).toMatch(/без потерь · \+709.* ₡ · угроза 37 → 38$/);
    const broken = lastWaveLine({ ...report, lostShare: 1, threatAfter: 16, credits: D(0) });
    expect(broken).toContain('корпус разбит · угроза 37 → 16');
    expect(broken).not.toContain('₡');
  });
});
