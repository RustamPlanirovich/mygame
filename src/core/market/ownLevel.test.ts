import { describe, expect, it } from 'vitest';
import { levelOwner } from './ownLevel';

const mine = [{ type: 'sell', resource: 'ice', pricePerUnit: '9.000000', status: 'partial' }] as const;

describe('чья строка в книге заявок', () => {
  it('своя, общая с другими и чужая', () => {
    expect(levelOwner({ price: '9', orderCount: 1 }, 'sell', 'ice', mine)).toBe('mine');
    expect(levelOwner({ price: '9', orderCount: 3 }, 'sell', 'ice', mine)).toBe('shared');
    expect(levelOwner({ price: '9.1', orderCount: 1 }, 'sell', 'ice', mine)).toBe('others');
  });

  it('другая сторона, другой товар и закрытая заявка — не в счёт', () => {
    expect(levelOwner({ price: '9', orderCount: 1 }, 'buy', 'ice', mine)).toBe('others');
    expect(levelOwner({ price: '9', orderCount: 1 }, 'sell', 'ore', mine)).toBe('others');
    expect(levelOwner({ price: '9', orderCount: 1 }, 'sell', 'ice', [{ ...mine[0], status: 'cancelled' }])).toBe('others');
  });
});
