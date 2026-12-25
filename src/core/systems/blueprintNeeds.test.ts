/** Вторая преграда чертежа: её технология (bigplan 77). */
import { describe, expect, it } from 'vitest';
import type { ResearchState } from '../gameTypes';
import { QUANTUM_BLUEPRINTS } from '../constants/blueprints';
import { TECHNOLOGIES, getTechnologyForBuilding } from '../constants/technologies';
import { blueprintNeeds } from './blueprintNeeds';

type Known = ResearchState['technologies'];
const none = {} as Known;
const all = Object.fromEntries(Object.keys(TECHNOLOGIES).map((id) => [id, true])) as Known;

describe('что ещё нужно, чтобы чертёж заработал', () => {
  it('в новом забеге называет технологию здания и сумму вместе с предыдущими', () => {
    const bp = Object.values(QUANTUM_BLUEPRINTS).find((b) => b.buildings?.some((id) => (getTechnologyForBuilding(id)?.prerequisites.length ?? 0) > 0))!;
    const [need] = blueprintNeeds(bp, none);
    expect(need.technology).toBeDefined();
    expect(need.left).toBeGreaterThan(need.technology.cost);
  });

  it('всё изучено — ничего не нужно', () => {
    for (const bp of Object.values(QUANTUM_BLUEPRINTS)) expect(blueprintNeeds(bp, all), bp.id).toEqual([]);
  });

  it('технология самого чертежа тоже названа: покупка её не изучает', () => {
    const bp = Object.values(QUANTUM_BLUEPRINTS).find((b) => b.technologies?.length)!;
    expect(blueprintNeeds(bp, none).map((n) => n.technology.id)).toContain(bp.technologies![0]);
  });
});
