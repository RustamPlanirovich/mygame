/** «Auto-Sort» не сжигает сырьё, а расчищает продукт, который глушит завод (п. 157). */
import { describe, expect, it } from 'vitest';
import { autoSortVictims } from './autoSort';

const REFINERY = { production: { gasoline: '0.35', plastic: '0.2' }, consumption: { energy: '2', oil: '0.5' } };
const MINER = { production: { ore: '1' }, consumption: { energy: '1' } };
const RECYCLER = { production: { ore: '2', steel: '1' }, consumption: {} };

const victims = (buildings: object[], fill: Record<string, number>) =>
  [...autoSortVictims(buildings, (r) => fill[r] ?? 0, 0.95)];

describe('что расчищает Auto-Sort', () => {
  it('полный склад сырья никого не глушит — его не трогают', () => {
    expect(victims([MINER, RECYCLER, REFINERY], { ore: 1, ice: 1, carbon: 1 })).toEqual([]);
  });

  it('забитый бензин останавливает пластик — списывается бензин', () => {
    expect(victims([REFINERY], { gasoline: 0.95, plastic: 0.2 })).toEqual(['gasoline']);
    expect(victims([REFINERY], { gasoline: 0.94, plastic: 0.2 })).toEqual([]);
  });

  it('запас сверх уменьшенного лимита не сжигается, даже если глушит завод (п. 122)', () => {
    expect(victims([REFINERY], { gasoline: 1.6, plastic: 0.2 })).toEqual([]);
  });

  it('полны оба продукта — расчистка ничего не запустит', () => {
    expect(victims([REFINERY], { gasoline: 1, plastic: 1 })).toEqual([]);
  });
});
