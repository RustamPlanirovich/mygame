/**
 * Эффекты культурных зданий доходят до игры (bigplan 52).
 *
 * До правки «+10 % производительности» музея и «−5 % загрязнения» парка считались, писались в
 * сейв и рисовались в панели — и не применялись нигде, а «наука» копилась в валюту без единого
 * потребителя. Здесь проверяются правила сводки: что даёт каждое здание и во что превращается
 * наука. Применение в тике — в тестах productionOutput, currencyGeneration и pollution.
 */
import { describe, expect, it } from 'vitest';
import {
  CULTURE_BUILDINGS,
  aggregateCultureEffects,
  countCultureBuildings,
  cultureResearchPerSecond,
  scienceToResearchRate,
} from './cultureBuildings';

describe('countCultureBuildings', () => {
  it('считает только культурные здания с ненулевым счётчиком', () => {
    const counts = countCultureBuildings([
      { id: 'park_mk1', count: 2 },
      { id: 'library_mk1', count: 0 },
      { id: 'iron_mine', count: 5 },
    ]);
    expect(counts).toEqual({ park_mk1: 2 });
  });
});

describe('aggregateCultureEffects', () => {
  it('без зданий эффектов нет', () => {
    expect(aggregateCultureEffects({})).toEqual({
      globalProductivity: 1,
      researchSpeed: 1,
      pollutionReduction: 1,
    });
  });

  it('парк режет отходы, музей поднимает выпуск, университет — исследования', () => {
    const e = aggregateCultureEffects({ park_mk1: 2, museum_mk1: 3, university_mk1: 1 });
    expect(e.pollutionReduction).toBeCloseTo(0.9);
    expect(e.globalProductivity).toBeCloseTo(1.03);
    expect(e.researchSpeed).toBeCloseTo(1.02);
  });

  it('отходы не уходят ниже десятой доли, сколько парков ни ставь', () => {
    expect(aggregateCultureEffects({ park_mk2: 100 }).pollutionReduction).toBe(0.1);
  });

  it('у каждого здания только те эффекты, которые применяет тик', () => {
    const applied = new Set(['global_productivity', 'research_speed', 'pollution_reduction']);
    for (const b of Object.values(CULTURE_BUILDINGS)) {
      for (const effect of b.specialEffects ?? []) expect(applied.has(effect.type)).toBe(true);
    }
  });
});

describe('cultureResearchPerSecond', () => {
  it('наука библиотеки идёт в очки исследований по коэффициенту', () => {
    const science = CULTURE_BUILDINGS.library_mk1.sciencePerSecond.toNumber();
    const rp = cultureResearchPerSecond({ library_mk1: 2 }, 1).toNumber();
    expect(rp).toBeCloseTo(science * 2 * scienceToResearchRate());
    expect(rp).toBeGreaterThan(0);
  });

  it('счастье ускоряет их так же, как культуру', () => {
    const calm = cultureResearchPerSecond({ library_mk1: 1 }, 1).toNumber();
    expect(cultureResearchPerSecond({ library_mk1: 1 }, 1.3).toNumber()).toBeCloseTo(calm * 1.3);
  });

  it('здания без науки очков не дают, мусорный множитель счастья не ломает расчёт', () => {
    expect(cultureResearchPerSecond({ park_mk1: 3 }, 1).toNumber()).toBe(0);
    const calm = cultureResearchPerSecond({ library_mk1: 1 }, 1).toNumber();
    expect(cultureResearchPerSecond({ library_mk1: 1 }, Number.NaN).toNumber()).toBeCloseTo(calm);
  });
});
