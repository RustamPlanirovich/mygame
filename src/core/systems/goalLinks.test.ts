/**
 * «Показать где» приводит к тому, что названо в задании (bigplan 73).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import { CHAPTER_FINAL_STEP_ID, SCENARIO, SCENARIO_IDS } from '../constants/scenario';
import { STEP_DONE } from '../constants/scenarioDone';
import { TECHNOLOGIES } from '../constants/technologies';
import type { GameState } from '../gameTypes';
import { D } from '../math/format';
import { STEPS_WITH_LINK, goalLinks, goalSteps, type GoalTarget } from './goalLinks';
import { scenarioGoal } from './scenarioGoal';

const S = () => useGameStore.getState();
const set = (patch: (s: GameState) => Partial<GameState>) => useGameStore.setState(patch(S()));
const linksOf = (id: string) => {
  const step = SCENARIO.find((s) => s.id === id)!;
  return goalLinks(S(), { kind: 'step', stepId: id, section: step.section });
};
const targets = (id: string) => linksOf(id).map((link) => link.target);
/** Всего вдоволь: ссылка ведёт к самому заданию, а не к тому, чего на него не хватает. */
const rich = () =>
  set((s) => ({
    currency: { credits: D(1e9), influence: D(1e6), researchPoints: D(1e9) },
    resources: Object.fromEntries(
      Object.entries(s.resources).map(([id, r]) => [id, { ...r, amount: D(1e6), max: D(1e6), production: D(1) }]),
    ) as GameState['resources'],
    research: { ...s.research, technologies: { ...s.research.technologies, basic_processing: true } },
  }));

beforeEach(() => S().resetGame());

describe('куда ведёт цель', () => {
  it('у каждого шага есть хотя бы одна кнопка, и здания в ссылках существуют', () => {
    const known = new Set(S().buildings.map((b) => b.id));
    for (const id of SCENARIO_IDS) {
      const links = linksOf(id);
      expect(links.length, id).toBeGreaterThan(0);
      expect(new Set(links.map((l) => l.label)).size, id).toBe(links.length);
      for (const { target } of links) {
        if ('buildingId' in target) expect(known.has(target.buildingId), `${id}: ${target.buildingId}`).toBe(true);
      }
    }
  });

  it('своих ссылок у несуществующих шагов нет', () => {
    expect(STEPS_WITH_LINK.filter((id) => !SCENARIO_IDS.includes(id))).toEqual([]);
  });

  it('«поставьте здание» ведёт к самому зданию, а не в каталог вообще', () => {
    rich();
    const building = (buildingId: string): GoalTarget[] => [{ to: 'building', buildingId }];
    expect(targets('defense')).toEqual(building('turret_mk1'));
    expect(targets('storage')).toEqual(building('warehouse_mk1'));
    expect(targets('processing')).toEqual(building('steel_smelter_mk1'));
    // Плавильня уже стоит и ждёт руды — смотреть надо на неё.
    set((s) => ({ grid: { ...s.grid, tiles: { '1,1': 'steel_smelter_mk1', '1,2': 'generator_mk1' } } }));
    expect(targets('processing')).toEqual([{ to: 'placed', buildingId: 'steel_smelter_mk1' }]);
  });

  it('вторая турель не лезет в накопитель — кнопка ведёт к накопителю, как и текст задания', () => {
    const placeTurret = (max: number) =>
      set((st) => ({
        buildings: st.buildings.map((b) => (b.id === 'turret_mk1' ? { ...b, count: 1 } : b)),
        resources: { ...st.resources, energy: { ...st.resources.energy, max: D(max) } },
      }));
    rich();
    placeTurret(50);
    set((s) => ({ resources: { ...s.resources, energy: { ...s.resources.energy, amount: D(50) } } }));
    expect(targets('second_turret')).toEqual([{ to: 'building', buildingId: 'battery_mk1' }]);
    rich();
    placeTurret(1e6);
    expect(targets('second_turret')).toEqual([{ to: 'building', buildingId: 'turret_mk1' }]);
  });

  it('число зданий — в каталог, улучшение — к зданию, контракт — на вкладку контрактов', () => {
    rich();
    expect(targets('scale')).toEqual([{ to: 'catalog', category: 'all' }]);
    expect(targets('levels')).toEqual([{ to: 'upgrade', level: 3 }]);
    // Производства ещё нет: контракт сдать нечем, сначала строить — и не «что-нибудь», а первое по порядку.
    expect(targets('contracts')).toEqual([{ to: 'deposit', deposit: 'ore', buildingId: 'miner_mk1' }]);
    set((s) => ({
      grid: { ...s.grid, tiles: { '1,1': 'miner_mk1', '2,1': 'steel_smelter_mk1' } },
      prestige: { ...s.prestige, runPeakValuePerSec: D(1e9) },
    }));
    expect(targets('contracts')).toEqual([{ to: 'market', tab: 'contracts' }]);
  });

  it('две дороги к влиянию — две кнопки', () => {
    // Влияния нет ни на одну политику: в «Политике» делать нечего, его дают контракты.
    expect(targets('politics')).toEqual([{ to: 'market', tab: 'contracts' }]);
    rich();
    expect(targets('politics')).toEqual([{ to: 'section', section: 'politics' }]);
    set((s) => ({ politics: { ...s.politics, activePolicies: ['any'] as unknown as GameState['politics']['activePolicies'] } }));
    expect(targets('politics')).toEqual([
      { to: 'market', tab: 'contracts' },
      { to: 'building', buildingId: 'political_center_mk1' },
    ]);
  });

  it('вознесение ведёт к ближайшей ступени и на свою вкладку, а не к красной кнопке сброса', () => {
    rich();
    expect(goalLinks(S(), { kind: 'ascension', stepId: null, section: 'prestige' })).toEqual([
      { label: 'Показать где', target: { to: 'deposit', deposit: 'ore', buildingId: 'miner_mk1' } },
      { label: 'Открыть «Вознесение»', target: { to: 'prestige', tab: 'ascension' } },
    ]);
    expect(goalLinks(S(), { kind: 'restart', stepId: null, section: 'prestige' })[0].target).toEqual({ to: 'prestige', tab: 'prestige' });
  });
});

describe('порядок действий на карточке (bigplan 77)', () => {
  it('последним — само задание, и ссылка у него своя', () => {
    rich();
    set((s) => ({
      scenario: { ...s.scenario, completedIds: ['energy', 'mining', 'chains', 'research'] },
      resources: { ...s.resources, energy: { ...s.resources.energy, amount: D(10), production: D(-1) } },
    }));
    const goal = scenarioGoal(S());
    expect(goal.stepId).toBe('processing');
    const steps = goalSteps(S(), goal);
    expect(steps[0].target).toEqual({ to: 'building', buildingId: 'generator_mk1' });
    expect(steps.at(-1)).toMatchObject({ text: 'Поставьте плавильню', target: { to: 'building', buildingId: 'steel_smelter_mk1' } });
    expect(goal.task.startsWith(`${goal.brief}. Сначала `)).toBe(true);
  });

  it('ничего не мешает или осталось подождать — списка нет', () => {
    rich();
    set((s) => ({ scenario: { ...s.scenario, completedIds: ['energy', 'mining', 'chains', 'research'] } }));
    expect(goalSteps(S(), scenarioGoal(S()))).toEqual([]);
    set((s) => ({ resources: { ...s.resources, energy: { ...s.resources.energy, amount: D(10), production: D(5) } } }));
    expect(scenarioGoal(S()).task).toContain('Подождите: ');
    expect(goalSteps(S(), scenarioGoal(S()))).toEqual([]);
  });
});

describe('седьмая глава (bigplan 73)', () => {
  it('шаги про технологии ведут к самой технологии, шаги про взносы — на стройку, а не к концовкам', () => {
    expect(targets('mega_orbit')).toEqual([{ to: 'technology', technologyId: 'space_stations' }]);
    expect(targets('mega_blueprint')).toEqual([{ to: 'technology', technologyId: 'megastructures' }]);
    for (const id of ['mega_first', 'mega_quarter', 'mega_half', 'mega_three_quarters', 'megastructure']) {
      expect(targets(id), id).toEqual([{ to: 'megastructures', tab: 'build' }]);
    }
  });

  it('технологии в ссылках существуют', () => {
    for (const id of SCENARIO_IDS) {
      for (const target of targets(id)) {
        if (target.to === 'technology') expect(Object.keys(TECHNOLOGIES), id).toContain(target.technologyId);
      }
    }
  });
});

describe('вспышка «Готово»', () => {
  it('у каждого шага названо сделанное, и это не реплика о беде', () => {
    expect(Object.keys(STEP_DONE).sort()).toEqual([...SCENARIO_IDS].sort());
    expect(STEP_DONE[CHAPTER_FINAL_STEP_ID]).toBeTruthy();
    for (const step of SCENARIO) expect(STEP_DONE[step.id], step.id).not.toBe(step.title);
  });
});
