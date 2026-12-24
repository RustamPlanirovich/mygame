import { describe, expect, it } from 'vitest';
import { roughTime } from './roughTime';

describe('примерный срок', () => {
  it('чем дольше, тем грубее', () => {
    const table: Array<[number, string]> = [
      [20, 'меньше минуты'],
      [59 * 60, '59 мин'],
      [3600, '1 ч'],
      [3600 * 2.5, '2 ч 30 мин'],
      [3600 * 13.2, '13 ч'],
      [3600 * 72, '3 дн'],
      [3600 * 24 * 5000, 'годы'],
    ];
    for (const [seconds, text] of table) expect(roughTime(seconds)).toBe(text);
  });
});
