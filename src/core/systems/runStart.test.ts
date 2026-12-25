import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { INITIAL_ASCENSION, INITIAL_GALAXIES, INITIAL_PRESTIGE, INITIAL_RESEARCH } from '../constants/initialState';
import type { GameState, PrestigeUpgradeId } from '../gameTypes';
import { TECHNOLOGIES } from '../constants/technologies';
import { SANDBOX_MAP_ID } from '../constants/maps';
import { givesStartBonus, isRunEmpty, isSandboxGame, startBonusNow } from './runStart';

const run = (over: Record<string, unknown> = {}) =>
  ({
    grid: { tiles: {} },
    galaxies: INITIAL_GALAXIES,
    maps: { currentMapId: 'map_crash_site' },
    currency: { credits: D(1000), researchPoints: D(5), influence: D(0) },
    research: INITIAL_RESEARCH,
    prestige: INITIAL_PRESTIGE,
    ascension: INITIAL_ASCENSION,
    ...over,
  }) as unknown as GameState;
const bought = (upgrades: Partial<Record<PrestigeUpgradeId, number>>) => ({ ...INITIAL_PRESTIGE, upgrades });

describe('стартовый бонус, купленный до первого здания (bigplan 71)', () => {
  it('забег пуст, пока нет ни здания, ни платформы', () => {
    expect(isRunEmpty(run())).toBe(true);
    expect(isRunEmpty(run({ grid: { tiles: { '1,1': 'mine' } } }))).toBe(false);
    expect(isRunEmpty(run({ galaxies: { ...INITIAL_GALAXIES, platforms: [{}] } }))).toBe(false);
  });

  it('песочница отдельной игрой — та, куда не летели престижем (bigplan 77)', () => {
    const sandbox = { maps: { currentMapId: SANDBOX_MAP_ID } };
    expect(isSandboxGame(run(sandbox))).toBe(true);
    expect(isSandboxGame(run({ ...sandbox, prestige: { ...INITIAL_PRESTIGE, prestigeCount: 1 } }))).toBe(false);
    expect(isSandboxGame(run())).toBe(false);
  });

  it('приходит сразу — ровно прибавка купленного уровня', () => {
    const one = startBonusNow(run(), bought({ quantum_starter: 1 }))!;
    expect([one.currency.credits, one.currency.researchPoints, one.currency.influence].map(Number)).toEqual([11_000, 1005, 500]);
    const second = startBonusNow(run({ prestige: bought({ quantum_starter: 1 }) }), bought({ quantum_starter: 2 }))!;
    expect(Number(second.currency.credits)).toBe(11_000);
  });

  it('на начатом забеге не приходит', () => {
    expect(startBonusNow(run({ grid: { tiles: { '1,1': 'mine' } } }), bought({ quantum_starter: 1 }))).toBeNull();
  });

  it('планета с богатым стартом: выдаётся то, что выдал бы перезапуск, а не сверх него', () => {
    // «Творческий режим» и так поднимает кредиты до миллиона: 10 000 внутри него ничего не добавляют.
    const rich = run({ maps: { currentMapId: 'map_creative' }, currency: { credits: D(1e6), researchPoints: D(0), influence: D(0) } });
    expect(Number(startBonusNow(rich, bought({ quantum_starter: 1 }))!.currency.credits)).toBe(1e6);
  });

  it('«Квантовая База Знаний» открывает технологии эр 1–3 тоже сразу', () => {
    const { research } = startBonusNow(run(), bought({ quantum_tech_unlock: 1 }))!;
    for (const tech of Object.values(TECHNOLOGIES)) {
      expect(!!research.technologies[tech.id], tech.id).toBe(tech.era <= 3);
    }
  });

  it('стартовые улучшения узнаются по эффекту', () => {
    const ids: PrestigeUpgradeId[] = ['quantum_starter', 'quantum_credits', 'quantum_influence', 'quantum_tech_unlock', 'quantum_transcendence'];
    for (const id of ids) expect(givesStartBonus(id), id).toBe(true);
    expect(givesStartBonus('quantum_production')).toBe(false);
  });
});
