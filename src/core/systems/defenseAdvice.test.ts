/**
 * Совет «поставьте ещё турель» называет конденсатор, если она не влезает в накопитель (bigplan 71).
 */
import { describe, expect, it } from 'vitest';
import { getTunedBuildingCatalog } from '../constants/buildings';
import { INITIAL_POLITICS, INITIAL_PRESTIGE, INITIAL_RESOURCES } from '../constants/initialState';
import { D } from '../math/format';
import { BASE_TURRET_ID } from './baseDefenseStatus';
import { currentWaveHeadline, defenseStorageHint, lastWaveLine, threatReason, waveHeadline, waveVerdict, worksLine, type DefenseAdviceInput } from './defenseAdvice';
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
    hullLost: 0, verdict: 'holds', ...over,
  });

  it('«хватает» говорит только о той обороне, которая отобьётся', () => {
    expect(waveVerdict(next({}))).toContain('Обороны хватает');
    for (const verdict of ['leaks', 'breaks'] as const) {
      const text = waveVerdict(next({ verdict, hullLost: 61.2 }));
      expect(text).not.toContain('хватает');
      expect(text).toMatch(/корпус потеряет около 62\./);
      expect(text).not.toContain('прорвутся');
    }
  });

  it('пустая база: «обороны нет», а не «впритык»', () => {
    const bare = waveVerdict(next({ armed: false, verdict: 'leaks', hullLost: 26 }));
    expect(bare).toContain('Обороны нет');
    expect(bare).not.toContain('впритык');
  });

  it('идущая волна: держит или сколько потеряет (bigplan 73)', () => {
    expect(currentWaveHeadline(next({ hullLost: 1 }))).toBe('Оборона держит');
    // Задетый корпус — «впритык» и до волны, и во время неё: слова и цвет одни (bigplan 77).
    expect(currentWaveHeadline(next({ verdict: 'leaks', hullLost: 41.2 }))).toBe('Впритык: корпус потеряет ≈\u00a042');
    expect(currentWaveHeadline(next({ verdict: 'breaks', hullLost: 80 }))).toBe('Оборона не держит: корпус потеряет ≈\u00a080');
    expect(currentWaveHeadline(next({ verdict: 'breaks', hullLost: 80, armed: false }))).toBe('Обороны нет: корпус потеряет ≈\u00a080');
  });

  it('первая строка «Боя» — короткий ответ на все пять исходов (bigplan 73)', () => {
    expect(waveHeadline(next({}))).toBe('Выдержит без потерь');
    expect(waveHeadline(next({ armed: false }))).toBe('Переживёт и без обороны');
    expect(waveHeadline(next({ verdict: 'leaks', hullLost: 87.3 }))).toBe('Впритык: корпус потеряет ≈\u00a088');
    expect(waveHeadline(next({ verdict: 'breaks', hullLost: 87.3 }))).toBe('Не выдержит: корпус потеряет ≈\u00a088');
    expect(waveHeadline(next({ armed: false, verdict: 'breaks', hullLost: 87.3 }))).toBe('Обороны нет: корпус потеряет ≈\u00a088');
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

describe('что строится (bigplan 77)', () => {
  const works = (over: Partial<Parameters<typeof worksLine>[0]>) => worksLine({ turrets: 3, shields: 0, readyAt: 14_000, inTime: 3, ...over }, 0, false);

  it('успевают к волне — сказано, что ответ уже с ними; не успевают — что к этой волне их не будет', () => {
    expect(works({})).toBe('Строятся 3 турели: все будут в строю через 0:14, до волны. Ответ выше — уже с ними.');
    expect(works({ turrets: 1, inTime: 1 })).toBe('Строится 1 турель: будет в строю через 0:14, до волны. Ответ выше — уже с этим зданием.');
    expect(works({ inTime: 0 })).toContain('к этой волне не успеют');
    expect(works({ turrets: 1, inTime: 0 })).toContain('к этой волне не успеет.');
    expect(works({ shields: 2, inTime: 4 })).toBe('Строятся 3 турели и 2 щита: к волне успеют 4, последнее здание — через 0:14.');
  });

  it('волна уже идёт — стройка поможет только следующей', () => {
    expect(worksLine({ turrets: 1, shields: 0, readyAt: 9_000, inTime: 1 }, 0, true)).toBe('Строится 1 турель: будет в строю через 0:09, к следующей волне.');
  });
});
