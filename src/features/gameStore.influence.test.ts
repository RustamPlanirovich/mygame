/**
 * Политики на нуле влияния и чертежи у «Инноваций» — на настоящем тике (аудит 12.2026, п. 165).
 *
 * Что было: влияние кончалось, а политики работали дальше бесплатно; «Инновации» открывали
 * технологии, на которые у игрока нет квантового чертежа.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { D } from '../core/math/format';
import { blueprintForTechnology } from '../core/constants/blueprints';
import { TECHNOLOGIES } from '../core/constants/technologies';
import { setTuningOverrides } from '../core/tuning/tuning';
import type { PolicyId, TechnologyId } from '../core/gameTypes';
import { resetTickSchedule, useGameStore } from './gameStore';

const S = () => useGameStore.getState();
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) {
    vi.advanceTimersByTime(100);
    S().tick(0.1);
  }
};
const titles = () => S().galaxies.notifications.map((n) => n.title).filter((t) => /Влияни|Полит/.test(t)).reverse();
const start = (influence: number, activePolicies: PolicyId[], tiles: Record<string, string> = {}) =>
  useGameStore.setState((s) => ({
    currency: { ...s.currency, influence: D(influence) },
    politics: { ...s.politics, activePolicies },
    grid: {
      ...s.grid,
      tiles,
      tileLevels: Object.fromEntries(Object.keys(tiles).map((k) => [k, 10])),
      buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '1e6' } },
    },
    buildings: s.buildings.map((b) => ({ ...b, count: Object.values(tiles).filter((id) => id === b.id).length })),
  }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
  setTuningOverrides({});
  S().resetGame();
  resetTickSchedule();
  useGameStore.setState((s) => ({
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
    combat: { ...s.combat, nextWaveAt: Date.now() + 1e12, waveEndsAt: 0 },
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  setTuningOverrides({});
  vi.useRealTimers();
});

describe('влияние кончилось', () => {
  it('предупреждение, затем отключение всех политик; сами они не включаются', () => {
    start(7, ['overtime', 'energy_saving']); // содержание 0.4/с — 17 секунд
    run(5);
    expect(titles()).toEqual(['Влияние заканчивается']);
    expect(S().politics.activePolicies).toHaveLength(2);
    run(20);
    expect(S().politics.activePolicies).toEqual([]);
    expect(titles()).toEqual(['Влияние заканчивается', 'Политики отключены']);
    useGameStore.setState((s) => ({ currency: { ...s.currency, influence: D(5000) } }));
    run(5);
    expect(S().politics.activePolicies).toEqual([]);
    S().activatePolicy('overtime');
    run(1);
    expect(S().politics.activePolicies).toEqual(['overtime']);
  });

  it('центры покрывают содержание — политика работает и при пустом запасе', () => {
    // Два центра 10-го уровня дают 4/с, «Сверхурочная работа» берёт 0.2/с.
    start(0, ['overtime'], { '1,1': 'generator_mk1', '1,2': 'political_center_mk1', '2,1': 'political_center_mk1' });
    run(5);
    expect(S().politics.activePolicies).toEqual(['overtime']);
    expect(titles()).toEqual([]);
    expect(S().currency.influence.toNumber()).toBeGreaterThan(0);
  });
});

describe('«Инновации»', () => {
  const LABS = { '1,1': 'research_center_mk1', '1,2': 'research_center_mk1' };

  it('не открывают технологию без чертежа', () => {
    start(1e6, ['innovations'], LABS);
    // Открыто всё, кроме технологий за чертежом: раньше политика выдавала именно их.
    const locked = (Object.keys(TECHNOLOGIES) as TechnologyId[]).filter((id) => blueprintForTechnology(id));
    expect(locked.length).toBeGreaterThan(0);
    const technologies = Object.fromEntries(
      Object.keys(TECHNOLOGIES).map((id) => [id, !locked.includes(id as TechnologyId)]),
    ) as Record<TechnologyId, boolean>;
    useGameStore.setState((s) => ({ research: { ...s.research, technologies } }));
    vi.spyOn(Math, 'random').mockReturnValue(0);
    run(1);
    expect(locked.filter((id) => S().research.technologies[id])).toEqual([]);

    // Обычную технологию по-прежнему дарят.
    const free = (Object.keys(TECHNOLOGIES) as TechnologyId[]).find((id) => {
      const t = TECHNOLOGIES[id];
      return !locked.includes(id) && !locked.some((l) => t.prerequisites.includes(l));
    })!;
    useGameStore.setState((s) => ({ research: { ...s.research, technologies: { ...technologies, [free]: false } } }));
    run(1);
    expect(S().research.technologies[free]).toBe(true);
  });

  it('технология не по лабораториям — вместо неё очки; без лабораторий — ничего (bigplan 72)', () => {
    // Две лаборатории десятого уровня за пятнадцать минут дают девять тысяч очков.
    const dear = (Object.keys(TECHNOLOGIES) as TechnologyId[]).find((id) =>
      TECHNOLOGIES[id].cost > 12_000 && TECHNOLOGIES[id].era === 3 && !blueprintForTechnology(id))!;
    const technologies = Object.fromEntries(Object.keys(TECHNOLOGIES).map((id) => [id, id !== dear])) as Record<TechnologyId, boolean>;
    const points = () => S().currency.researchPoints.toNumber();
    const once = (tiles: Record<string, string>) => {
      start(1e6, ['innovations'], tiles);
      useGameStore.setState((s) => ({ research: { ...s.research, technologies } }));
      const before = points();
      vi.spyOn(Math, 'random').mockReturnValue(0);
      S().tick(0.1);
      return points() - before;
    };
    const gift = once(LABS);
    expect(gift).toBeGreaterThan(5000); // пятнадцать минут работы, а не один шаг
    expect(gift).toBeLessThan(12_000);
    expect(S().research.technologies[dear]).toBe(false);
    expect(once({})).toBe(0);
  });
});
