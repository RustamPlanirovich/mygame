import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { QUANTUM_BLUEPRINTS } from '../constants/blueprints';
import { TECHNOLOGIES } from '../constants/technologies';
import type { ResearchState } from '../gameTypes';
import { buildingLock, compareLocks, isShipQuery, minerFor, researchLeft, type BuildingLock } from './buildCatalog';
import { BUILDING_DEPOSIT_REQUIREMENT } from './deposits';

const known = (...ids: string[]) =>
  Object.fromEntries(Object.keys(TECHNOLOGIES).map((id) => [id, ids.includes(id)])) as ResearchState['technologies'];
const start = known('basic_mining');
const lock = (id: string, tech = start, culture = 1) => buildingLock(id, tech, culture, () => false);

describe('что откроется раньше (bigplan 73)', () => {
  it('у каждой жилы есть добытчик', () => {
    for (const [id, deposit] of Object.entries(BUILDING_DEPOSIT_REQUIREMENT)) {
      expect(minerFor(deposit, BUILDINGS_WITH_PROXIMITY)?.id).toBe(id);
    }
  });

  it('до технологии считаются и неизученные перед ней, каждая один раз', () => {
    const { basic_processing, simple_power, solar_panels } = TECHNOLOGIES;
    expect(researchLeft(solar_panels, start)).toBe(basic_processing.cost + simple_power.cost + solar_panels.cost);
    expect(researchLeft(solar_panels, known('basic_mining', 'basic_processing', 'simple_power'))).toBe(solar_panels.cost);
    expect(researchLeft(solar_panels, known('basic_mining', 'basic_processing', 'simple_power', 'solar_panels'))).toBe(0);
  });

  it('открытое не заперто; запертое называет технологию, уровень культуры или чертёж', () => {
    expect(lock('miner_mk1')).toBeNull();
    expect(lock('steel_smelter_mk1')).toMatchObject({ kind: 'technology', technology: { id: 'basic_processing' } });
    expect(lock('museum_mk3', known(...Object.keys(TECHNOLOGIES)), 1)?.kind).toBe('culture');
  });

  it('технологию за чертежом изучить нельзя — первым назван чертёж', () => {
    const bp = QUANTUM_BLUEPRINTS.find((one) => (one.technologies ?? []).some((id) => TECHNOLOGIES[id].unlocks.buildings?.length))!;
    const tech = bp.technologies!.find((id) => TECHNOLOGIES[id].unlocks.buildings?.length)!;
    expect(lock(TECHNOLOGIES[tech].unlocks.buildings![0])).toMatchObject({ kind: 'blueprint', blueprint: bp });
    expect(buildingLock(TECHNOLOGIES[tech].unlocks.buildings![0], start, 1, () => true)?.kind).toBe('technology');
  });

  it('чертёж на здание и технология к нему — обе преграды сразу (bigplan 77)', () => {
    const hub = lock('logistics_hub_mk1')!;
    const technology = Object.values(TECHNOLOGIES).find((t) => t.unlocks.buildings?.includes('logistics_hub_mk1'))!;
    expect(hub).toMatchObject({ kind: 'blueprint', then: { technology, left: researchLeft(technology, start) } });
    expect(lock('logistics_hub_mk1', known(...Object.keys(TECHNOLOGIES)))).not.toHaveProperty('then');
  });

  it('ближнее — выше, а не по алфавиту', () => {
    const tech = (id: 'solar_panels' | 'basic_processing' | 'simple_power'): BuildingLock => ({
      kind: 'technology', technology: TECHNOLOGIES[id], left: researchLeft(TECHNOLOGIES[id], start),
    });
    const blueprint: BuildingLock = { kind: 'blueprint', blueprint: QUANTUM_BLUEPRINTS[0] };
    const mixed: BuildingLock[] = [blueprint, { kind: 'culture', level: 5 }, tech('solar_panels'), { kind: 'culture', level: 2 }, tech('basic_processing')];
    expect([...mixed].sort(compareLocks)).toEqual([
      tech('basic_processing'), tech('solar_panels'), { kind: 'culture', level: 2 }, { kind: 'culture', level: 5 }, blueprint,
    ]);
  });

  it('корабли ищут не здесь; здания со словом «корабль» запрос всё равно находит', () => {
    for (const q of ['верфь', 'Флот', 'корабли', 'крейсер']) expect(isShipQuery(q), q).toBe(true);
    for (const q of ['плавильня', 'руда', 'генератор']) expect(isShipQuery(q), q).toBe(false);
  });
});
