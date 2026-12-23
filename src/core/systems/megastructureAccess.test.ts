/** «Мегапроекты» открывают мегаструктуру и в панели, и в сторе (аудит 12.2026, п. 164). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { MEGASTRUCTURES, canBuildMegastructure } from '../constants/megastructures';
import type { MegastructureId, PolicyId } from '../gameTypes';
import { megastructureTechnologies } from './megastructureAccess';

const ID = Object.keys(MEGASTRUCTURES)[0] as MegastructureId;
const rich = (activePolicies: PolicyId[]) => {
  const { buildCost } = MEGASTRUCTURES[ID];
  return {
    credits: buildCost.credits,
    researchPoints: buildCost.researchPoints,
    influence: buildCost.influence,
    resources: Object.fromEntries(Object.entries(buildCost.resources).map(([r, amount]) => [r, { amount }])),
    technologies: megastructureTechnologies(ID, {}, activePolicies),
    megastructures: { built: {} },
  };
};

describe('доступ к мегаструктуре', () => {
  it('без технологии и политики закрыта, с «Мегапроектами» открыта', () => {
    expect(canBuildMegastructure(ID, rich([])).canBuild).toBe(false);
    expect(canBuildMegastructure(ID, rich(['megaprojects'])).canBuild).toBe(true);
  });

  it('политика снимает только требование технологии, а не цену', () => {
    expect(canBuildMegastructure(ID, { ...rich(['megaprojects']), credits: D(0) }).canBuild).toBe(false);
  });
});
