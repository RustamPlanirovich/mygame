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
import { STEPS_WITH_LINK, goalLinks, type GoalTarget } from './goalLinks';

const S = () => useGameStore.getState();
const set = (patch: (s: GameState) => Partial<GameState>) => useGameStore.setState(patch(S()));
const linksOf = (id: string) => {
  const step = SCENARIO.find((s) => s.id === id)!;
  return goalLinks(S(), { kind: 'step', stepId: id, section: step.section });
};
const targets = (id: string) => linksOf(id).map((link) => link.target);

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
    const building = (buildingId: string): GoalTarget[] => [{ to: 'building', buildingId }];
    expect(targets('defense')).toEqual(building('turret_mk1'));
    expect(targets('storage')).toEqual(building('warehouse_mk1'));
    expect(targets('processing')).toEqual(building('steel_smelter_mk1'));
    // Плавильня уже стоит и ждёт руды — смотреть надо на неё.
    set((s) => ({ grid: { ...s.grid, tiles: { '1,1': 'steel_smelter_mk1' } } }));
    expect(targets('processing')).toEqual([{ to: 'placed', buildingId: 'steel_smelter_mk1' }]);
  });

  it('вторая турель не лезет в накопитель — кнопка ведёт к накопителю, как и текст задания', () => {
    const placeTurret = (max: number) =>
      set((st) => ({
        buildings: st.buildings.map((b) => (b.id === 'turret_mk1' ? { ...b, count: 1 } : b)),
        resources: { ...st.resources, energy: { ...st.resources.energy, max: D(max) } },
      }));
    placeTurret(50);
    expect(targets('second_turret')).not.toEqual([{ to: 'building', buildingId: 'turret_mk1' }]);
    placeTurret(1e6);
    expect(targets('second_turret')).toEqual([{ to: 'building', buildingId: 'turret_mk1' }]);
  });

  it('число зданий — в каталог, улучшение — к зданию, контракт — на вкладку контрактов', () => {
    expect(targets('scale')).toEqual([{ to: 'catalog', category: 'all' }]);
    expect(targets('levels')).toEqual([{ to: 'upgrade', level: 3 }]);
    // Производства ещё нет: контракт сдать нечем, сначала строить.
    expect(targets('contracts')).toEqual([{ to: 'catalog', category: 'all' }]);
    set((s) => ({
      grid: { ...s.grid, tiles: { '1,1': 'miner_mk1', '2,1': 'steel_smelter_mk1' } },
      prestige: { ...s.prestige, runPeakValuePerSec: D(1e9) },
    }));
    expect(targets('contracts')).toEqual([{ to: 'market', tab: 'contracts' }]);
  });

  it('две дороги к влиянию — две кнопки', () => {
    expect(targets('politics')).toEqual([{ to: 'section', section: 'politics' }]);
    set((s) => ({ politics: { ...s.politics, activePolicies: ['any'] as unknown as GameState['politics']['activePolicies'] } }));
    expect(targets('politics')).toEqual([
      { to: 'market', tab: 'contracts' },
      { to: 'building', buildingId: 'political_center_mk1' },
    ]);
  });

  it('вознесение ведёт на свою вкладку, а не к красной кнопке сброса', () => {
    expect(goalLinks(S(), { kind: 'ascension', stepId: null, section: 'prestige' })).toEqual([
      { label: 'Открыть «Вознесение»', target: { to: 'prestige', tab: 'ascension' } },
    ]);
    expect(goalLinks(S(), { kind: 'restart', stepId: null, section: 'prestige' })[0].target).toEqual({ to: 'prestige', tab: 'prestige' });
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
