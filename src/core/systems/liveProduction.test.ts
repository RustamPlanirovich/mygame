import { describe, expect, it, vi } from 'vitest';
import type { Building } from '../gameTypes';
import { D } from '../math/format';
import type { DepositReserves } from './deposits';
import * as productionGraph from './productionGraph';
import { liveProductionGraph, type LiveProductionState } from './liveProduction';

const MINER = { id: 'miner_mk1', name: 'Шахта', production: { ore: D(2) }, count: 1 } as unknown as Building;

function state(patch: Partial<LiveProductionState['grid']> = {}, ore = 10): LiveProductionState {
  return {
    grid: { ...GRID, ...patch },
    buildings: CATALOG,
    resources: { ore: { amount: D(ore), max: D(100), production: D(1) } },
    energyProduction: D(0), energyConsumption: D(0), energyDemonRent: D(0), energyOther: D(0),
    energyFlow: { tiles: {} },
    prestige: { prestigeCount: 1, blueprints: [] },
    scenario: { completedIds: [], unlockedAll: false, waveNear: false },
  } as unknown as LiveProductionState;
}
const reserve = (left: number) => ({ '1,1': { left, total: 100 } }) as unknown as DepositReserves;
const GRID = { tiles: { '1,1': 'miner_mk1' }, tileLevels: {}, deposits: { '1,1': 'ore' }, depositReserves: reserve(50) };
const CATALOG = [MINER];

describe('общий граф производства (аудит 12.2026, п. 168)', () => {
  it('поле обходит, только когда оно изменилось, а склад берёт свежий', () => {
    const build = vi.spyOn(productionGraph, 'buildFieldGraph');
    expect(liveProductionGraph(state()).get('ore')?.production.toNumber()).toBe(2);
    const calls = build.mock.calls.length;
    const next = liveProductionGraph(state({ depositReserves: reserve(40) }, 77));
    expect(build.mock.calls.length).toBe(calls);
    expect(next.get('ore')?.stock?.amount.toNumber()).toBe(77);

    expect(liveProductionGraph(state({ tileLevels: { '1,1': 3 } })).get('ore')?.production.toNumber()).toBe(6);
    expect(build.mock.calls.length).toBe(calls + 1);
    build.mockRestore();
  });

  // «Склад полон — продайте» советовали и в первой главе, где рынка ещё нет (bigplan 73).
  it('излишек помечен как продаваемый, только когда «Рынок» открыт', () => {
    expect(liveProductionGraph(state()).get('ore')?.sellable).toBe(true);
    const first = { ...state(), prestige: { prestigeCount: 0, blueprints: [] } } as unknown as LiveProductionState;
    expect(liveProductionGraph(first).get('ore')?.sellable).toBe(false);
  });

  it('жила кончилась — выпуск пропадает, хотя поле то же', () => {
    expect(liveProductionGraph(state()).get('ore')?.production.toNumber()).toBe(2);
    expect(liveProductionGraph(state({ depositReserves: reserve(0) })).get('ore')).toBeUndefined();
  });
});
