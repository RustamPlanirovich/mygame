import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import type { TechnologyId } from '../gameTypes';
import { TECHNOLOGIES } from '../constants/technologies';
import { blueprintsAhead, techPath, technologiesNow, waitSeconds } from './techPath';

const initial = useGameStore.getState();
const get = () => useGameStore.getState();
const know = (...ids: TechnologyId[]) =>
  useGameStore.setState((s) => ({
    research: { ...s.research, technologies: { ...s.research.technologies, ...Object.fromEntries(ids.map((id) => [id, true])) } },
  }));

beforeEach(() => useGameStore.setState(initial, true));

describe('дорога к технологии', () => {
  it('каждая предпосылка стоит раньше того, кому она нужна, а сама технология — последней', () => {
    for (const id of Object.keys(TECHNOLOGIES) as TechnologyId[]) {
      const { steps } = techPath(id, get());
      if (get().research.technologies[id]) continue;
      expect(steps.at(-1)).toBe(id);
      expect(new Set(steps).size).toBe(steps.length);
      steps.forEach((step, i) => {
        for (const need of TECHNOLOGIES[step].prerequisites) {
          expect(get().research.technologies[need] || steps.slice(0, i).includes(need), `${need} до ${step}`).toBe(true);
        }
      });
    }
  });

  it('изученное из дороги выпадает, и цена — только за оставшееся', () => {
    const before = techPath('displays', get());
    know('semiconductors');
    const after = techPath('displays', get());
    expect(after.steps).toEqual(['microchips', 'displays']);
    expect(after.cost).toBe(TECHNOLOGIES.microchips.cost + TECHNOLOGIES.displays.cost);
    expect(before.cost).toBeGreaterThan(after.cost);
    know('microchips', 'displays');
    expect(techPath('displays', get())).toEqual({ steps: [], cost: 0, blueprints: [] });
  });

  it('называет чертежи всей дороги, а не только последней технологии', () => {
    const { blueprints } = techPath('warp_physics', get());
    expect(blueprints.map((bp) => bp.id)).toEqual(['bp_megaengineering', 'bp_warp']);
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, blueprints: ['bp_megaengineering'] } }));
    expect(techPath('warp_physics', get()).blueprints.map((bp) => bp.id)).toEqual(['bp_warp']);
  });
});

describe('что можно изучать сейчас', () => {
  it('только с изученными предпосылками, дешёвые первыми', () => {
    know('basic_mining', 'basic_processing');
    const now = technologiesNow(get());
    expect(now.length).toBeGreaterThan(1);
    expect(now).not.toContain('displays');
    const costs = now.map((id) => TECHNOLOGIES[id].cost);
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
  });

  it('за чертежом — не в списке, а названо отдельно, и только пока чертёж есть в магазине главы', () => {
    know(...techPath('biotechnology', get()).steps.slice(0, -1));
    expect(blueprintsAhead(get()).map((bp) => bp.id)).not.toContain('bp_biotech');
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, prestigeCount: 6 } }));
    expect(technologiesNow(get())).not.toContain('biotechnology');
    expect(blueprintsAhead(get()).map((bp) => bp.id)).toContain('bp_biotech');
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, blueprints: ['bp_biotech'] } }));
    expect(technologiesNow(get())).toContain('biotechnology');
    expect(blueprintsAhead(get()).map((bp) => bp.id)).not.toContain('bp_biotech');
  });

  it('ожидание: хватает — ноль, не прибывает — неизвестно', () => {
    expect(waitSeconds(100, 100, 0)).toBe(0);
    expect(waitSeconds(100, 40, 2)).toBe(30);
    expect(waitSeconds(100, 40, 0)).toBeNull();
  });
});
