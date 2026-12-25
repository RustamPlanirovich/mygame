/** Ссылка из сейва или с сервера читается целиком или не читается совсем (bigplan 77). */
import { describe, expect, it } from 'vitest';
import { readGoalTarget } from './goalTarget';

describe('readGoalTarget', () => {
  it('знакомое место читается вместе с необязательным', () => {
    const market = { to: 'market', tab: 'spot', good: 'steel', amount: '5' };
    expect(readGoalTarget(market)).toEqual(market);
    expect(readGoalTarget({ to: 'warehouse' })).toEqual({ to: 'warehouse' });
    expect(readGoalTarget({ to: 'upgrade', level: 3 })).toEqual({ to: 'upgrade', level: 3 });
    expect(readGoalTarget({ to: 'tile', key: '4,15' })).toEqual({ to: 'tile', key: '4,15' });
  });

  it('незнакомое, неполное и испорченное — null, а не падение', () => {
    for (const raw of [null, 'market', 7, {}, { to: 'moon' }, { to: 'toString' }, { to: 'market' }, { to: 'market', tab: 1 },
      { to: 'section', section: 'casino' }, { to: 'tile', key: 'a,b' }, { to: 'upgrade', level: '3' }]) {
      expect(readGoalTarget(raw)).toBeNull();
    }
  });
});
