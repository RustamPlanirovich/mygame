/**
 * СКОЛЬКО СТОИТ СЕДЬМАЯ ГЛАВА (bigplan 72).
 *
 * Держат её очки исследований: при 22 в секунду технологии и взнос Сферы выходили в 90 часов без единой
 * цели по дороге. Вехи сокращают путь, но не заменяют его.
 */
import { describe, expect, it } from 'vitest';
import type { TechnologyId } from '../gameTypes';
import { megastructurePrice } from '../systems/megastructureFunding';
import { getScenarioStep } from './scenario';
import { chapterStepsRemaining } from './chapters';
import { TECHNOLOGIES } from './technologies';

/** Точка отсчёта — станция с парой лабораторий, которая первые две ветки уже изучила. */
const RESEARCH_PER_SECOND = 22;
const TECH_LEFT = 2_160_000;

const pathCost = (id: TechnologyId, seen = new Set<TechnologyId>()): number => {
  if (seen.has(id)) return 0;
  seen.add(id);
  return TECHNOLOGIES[id].cost + TECHNOLOGIES[id].prerequisites.reduce((sum, p) => sum + pathCost(p, seen), 0);
};
const hours = (research: number) => research / RESEARCH_PER_SECOND / 3600;
const steps = chapterStepsRemaining(6, []);
const reward = (id: string) => getScenarioStep(id)!.reward!.researchPoints ?? 0;
const deposit = megastructurePrice('dyson_sphere').researchPoints!.toNumber();
const beforeSphere = steps.filter((s) => s.id !== 'megastructure').reduce((sum, s) => sum + reward(s.id), 0);

describe('седьмая глава', () => {
  it('ветка до «Мегаструктур» с нуля — 2,4 млн, взнос Сферы — 5 млн', () => {
    expect(pathCost('megastructures')).toBe(2_403_050);
    expect(pathCost('space_stations')).toBe(953_050);
    expect(deposit).toBe(5_000_000);
  });

  it('вехи снимают треть пути: 60 часов вместо 90', () => {
    expect(hours(TECH_LEFT + deposit)).toBeCloseTo(90.4, 1);
    const now = hours(TECH_LEFT + deposit - beforeSphere);
    expect(now).toBeGreaterThan(55);
    expect(now).toBeLessThan(65);
  });

  it('ни одна часть пути не оплачена наградами целиком', () => {
    // Ветка технологий: веха посреди неё платит меньше, чем стоит вторая половина.
    expect(reward('mega_orbit')).toBeLessThan(pathCost('megastructures') - pathCost('space_stations'));
    // Взнос: всё, что приходит после чертежа, — меньше половины его цены.
    const afterBlueprint = ['mega_blueprint', 'mega_first', 'mega_quarter', 'mega_half', 'mega_three_quarters'].reduce((sum, id) => sum + reward(id), 0);
    expect(afterBlueprint).toBeLessThan(deposit / 2);
  });

  it('вехи взноса идут ровно: между ними не больше полусуток работы лабораторий (bigplan 73)', () => {
    // Очки исследований — самая долгая позиция: четверть цены за вычетом уже полученных наград.
    const quarter = deposit / 4;
    const legs = [
      quarter - reward('mega_blueprint') - reward('mega_first'),
      quarter - reward('mega_quarter'),
      quarter - reward('mega_half'),
      quarter - reward('mega_three_quarters'),
    ].map(hours);
    for (const leg of legs) {
      expect(leg).toBeGreaterThan(5);
      expect(leg).toBeLessThan(12);
    }
  });

  it('три вехи платят столько же, сколько раньше две: срок главы прежний (bigplan 73)', () => {
    expect(reward('mega_quarter') + reward('mega_half') + reward('mega_three_quarters')).toBe(1_500_000);
    expect(beforeSphere).toBe(2_400_000);
  });

  it('первая награда приходит в первые часы, а не через четверо суток', () => {
    // Чертёж и орбита — самые длинные отрезки; дальше вехи идут чаще.
    const toOrbit = hours(TECH_LEFT - (pathCost('megastructures') - pathCost('space_stations')));
    expect(toOrbit).toBeLessThan(10);
  });
});
