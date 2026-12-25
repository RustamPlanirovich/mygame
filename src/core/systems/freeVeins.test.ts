/** Свободные жилы (bigplan 77): каталог звал нажать жилу, которой на поле уже не было. */
import { describe, expect, it } from 'vitest';
import type { DepositType } from '../gameTypes';
import { freeVeins, noVeinText, veinPlaceOf, type VeinGrid } from './freeVeins';

const DEPOSITS: Record<string, DepositType> = { '0,0': 'ore', '1,0': 'ore', '2,0': 'ore', '3,0': 'carbon', '4,0': 'natural_gas' };
const grid = (over: Partial<VeinGrid> = {}): VeinGrid => ({ tiles: {}, deposits: DEPOSITS, ...over });

describe('свободные жилы', () => {
  it('занятые, выработанные и та, на которой стоит база, — не свободны', () => {
    const free = freeVeins(
      grid({
        tiles: { '0,0': 'miner_mk1' },
        depositReserves: { '3,0': { left: '0', total: '10' } },
        basePos: { x: 4, y: 0 },
      }),
    );
    expect([...free]).toEqual([['ore', 2]]);
  });

  it('добытчику: сколько свободно, заняты все или таких здесь не бывает', () => {
    const place = (id: string, over?: Partial<VeinGrid>) => {
      const g = grid(over);
      return veinPlaceOf(id, freeVeins(g), g.deposits);
    };
    expect(place('miner_mk1')).toEqual({ deposit: 'ore', free: 3, state: 'free' });
    expect(place('gas_well_mk1', { tiles: { '4,0': 'gas_well_mk1' } })).toEqual({ deposit: 'natural_gas', free: 0, state: 'taken' });
    expect(place('titanium_mine_mk1')).toEqual({ deposit: 'titanium', free: 0, state: 'absent' });
    expect(place('smelter_mk1')).toBeNull();
  });

  it('говорит, почему ставить некуда: и на планете, и на платформе', () => {
    expect(noVeinText(null, 'base')).toBeNull();
    expect(noVeinText({ deposit: 'ore', free: 2, state: 'free' }, 'base')).toBeNull();
    expect(noVeinText({ deposit: 'natural_gas', free: 0, state: 'taken' }, 'base')).toMatch(/^свободных жил «.+» нет$/);
    expect(noVeinText({ deposit: 'titanium', free: 0, state: 'absent' }, 'base')).toMatch(/^на этой планете нет жилы «.+»$/);
    expect(noVeinText({ deposit: 'titanium', free: 0, state: 'absent' }, 'platform')).toMatch(/^на этой платформе /);
  });
});
