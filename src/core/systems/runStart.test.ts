import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { INITIAL_ASCENSION, INITIAL_GALAXIES, INITIAL_PRESTIGE, INITIAL_RESEARCH } from '../constants/initialState';
import type { GameState, PrestigeUpgradeId } from '../gameTypes';
import { TECHNOLOGIES } from '../constants/technologies';
import { SANDBOX_MAP_ID } from '../constants/maps';
import { boughtUpgrades, givesStartBonus, isRunEmpty, isSandboxGame, runStartNow, runStartOf } from './runStart';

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
    const one = boughtUpgrades(run(), bought({ quantum_starter: 1 })).currency!;
    expect([one.credits, one.researchPoints, one.influence].map(Number)).toEqual([11_000, 1005, 500]);
    const second = boughtUpgrades(run({ prestige: bought({ quantum_starter: 1 }) }), bought({ quantum_starter: 2 }));
    expect(Number(second.currency!.credits)).toBe(11_000);
  });

  it('на начатом забеге не приходит', () => {
    const after = boughtUpgrades(run({ grid: { tiles: { '1,1': 'mine' } } }), bought({ quantum_starter: 1 }));
    expect(Object.keys(after)).toEqual(['prestige']);
    expect(after.prestige.upgrades).toEqual({ quantum_starter: 1 });
  });

  it('купленное посреди забега в подарок этого забега не входит: он прежний (bigplan 77)', () => {
    const start = runStartOf(bought({ quantum_starter: 1 }), INITIAL_ASCENSION);
    const prestige = { ...bought({ quantum_starter: 1 }), runStart: start };
    const upgrades = { quantum_starter: 1, quantum_influence: 3, quantum_tech_unlock: 1 } as const;
    const after = boughtUpgrades(run({ grid: { tiles: { '1,1': 'mine' } }, prestige }), { ...prestige, upgrades });
    expect(runStartNow({ prestige: after.prestige, ascension: INITIAL_ASCENSION })).toEqual(start);
    // Прежний сейв подарка не помнит: его записывает первая же покупка, пока улучшения ещё старые.
    const old = boughtUpgrades(run({ grid: { tiles: { '1,1': 'mine' } }, prestige: bought({ quantum_starter: 1 }) }), bought(upgrades));
    expect(old.prestige.runStart).toEqual(start);
  });

  it('на пустом забеге подарок растёт ровно на выданное: в Quantum Points оно не превратится', () => {
    const before = run();
    const after = boughtUpgrades(before, bought({ quantum_starter: 1, quantum_tech_unlock: 1 }));
    const [was, now] = [runStartNow(before), runStartNow({ ...before, prestige: after.prestige })];
    for (const key of ['credits', 'researchPoints', 'influence'] as const) {
      expect(Number(now[key].sub(was[key])), key).toBe(Number(after.currency![key].sub(before.currency[key])));
    }
    expect([was.technologies, now.technologies]).toEqual([false, true]);
  });

  it('планета с богатым стартом: выдаётся то, что выдал бы перезапуск, а не сверх него', () => {
    // «Творческий режим» и так поднимает кредиты до миллиона: 10 000 внутри него ничего не добавляют.
    const rich = run({ maps: { currentMapId: 'map_creative' }, currency: { credits: D(1e6), researchPoints: D(0), influence: D(0) } });
    expect(Number(boughtUpgrades(rich, bought({ quantum_starter: 1 })).currency!.credits)).toBe(1e6);
  });

  it('«Квантовая База Знаний» открывает технологии эр 1–3 тоже сразу', () => {
    const research = boughtUpgrades(run(), bought({ quantum_tech_unlock: 1 })).research!;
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
