import { describe, expect, it } from 'vitest';
import type { DepositType } from '../gameTypes';
import type { DepositReserves } from './deposits';
import { findDepositSpot } from './depositSpot';

const BUILDINGS = [
  { id: 'generator', powerGridRadius: 3 },
  { id: 'miner', powerGridRadius: undefined },
];
const grid = (
  deposits: Record<string, DepositType>,
  tiles: Record<string, string> = {},
  reserves: DepositReserves = {},
) => ({ width: 21, height: 21, basePos: { x: 10, y: 10 }, deposits, tiles, depositReserves: reserves });

describe('куда вести карту за рудой', () => {
  it('клетка под питанием важнее той, что ближе к базе', () => {
    const g = grid({ '11,10': 'ore', '4,10': 'ore' }, { '3,10': 'generator' });
    expect(findDepositSpot(g, 'ore', BUILDINGS)).toEqual({ x: 4, y: 10 });
  });

  it('питания нет — ближайшая к базе', () => {
    expect(findDepositSpot(grid({ '17,10': 'ore', '12,10': 'ore' }), 'ore', BUILDINGS)).toEqual({ x: 12, y: 10 });
  });

  it('занятые, чужие и выработанные клетки не предлагает', () => {
    const g = grid({ '11,10': 'ore', '12,10': 'ice', '13,10': 'ore', '15,10': 'ore' }, { '11,10': 'miner' }, {
      '13,10': { left: '0', total: '100' },
    });
    expect(findDepositSpot(g, 'ore', BUILDINGS)).toEqual({ x: 15, y: 10 });
  });

  it('показать нечего — null, кнопка откроет каталог как раньше', () => {
    expect(findDepositSpot(grid({ '11,10': 'ice' }), 'ore', BUILDINGS)).toBeNull();
  });
});
