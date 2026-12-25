/** Доля зданий в разгоне и экономии: её берёт счастье (bigplan 76). */
import { describe, expect, it } from 'vitest';
import { workModeShares } from './workModes';

const tiles = new Map([
  ['generator_mk1', ['0,0', '0,1', '0,2']],
  ['miner_mk1', ['1,0', '1,1', '1,2']],
  ['steel_smelter_mk1', ['2,0']],
]);

describe('workModeShares', () => {
  it('доля — от шахт и заводов: генераторы без режима её не разбавляют', () => {
    expect(workModeShares(tiles, { '1,0': { mode: 'overclock' }, '2,0': { mode: 'economy' }, '1,1': { mode: 'normal' } }, {})).toEqual({ overclock: 0.25, economy: 0.25 });
    expect(workModeShares(tiles, { '1,0': { mode: 'overclock' }, '1,1': { mode: 'overclock' }, '1,2': { mode: 'overclock' }, '2,0': { mode: 'overclock' } }, {}).overclock).toBe(1);
  });

  it('стоящее здание не считается ни там, ни там: экономия на выключенной шахте счастья не даёт', () => {
    expect(workModeShares(tiles, { '1,0': { mode: 'economy' } }, { '1,0': true })).toEqual({ overclock: 0, economy: 0 });
    expect(workModeShares(tiles, { '1,1': { mode: 'overclock' } }, { '1,0': true, '1,2': true }).overclock).toBe(0.5);
  });

  it('режим, забытый на клетке генератора, и пустая база — ноль, а не NaN', () => {
    expect(workModeShares(tiles, { '0,0': { mode: 'overclock' } }, {})).toEqual({ overclock: 0, economy: 0 });
    expect(workModeShares(new Map(), undefined, {})).toEqual({ overclock: 0, economy: 0 });
  });
});
