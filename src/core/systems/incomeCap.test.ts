/** Форма говорит, сколько денег имеет смысл класть (bigplan 77). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { idleMoneyText, upToCap, usedText } from './incomeCap';

const room = (cap: number, used: number) => ({ cap: D(cap), used: D(used) });

describe('предел дохода', () => {
  it('сверх предела названы обе части: что работает и что полежит', () => {
    const text = idleMoneyText(D(20e6), D(6000), room(1e6, 0))!;
    expect(text).toContain('только 1.00M ₡');
    expect(text).toContain('остальные 19.00M ₡');
    expect(idleMoneyText(D(1e6), D(6000), room(1e6, 0))).toBeNull();
  });

  it('уже занятая часть предела учтена', () => {
    expect(idleMoneyText(D(500), D(1), room(1000, 700))).toContain('только 300 ₡');
    expect(idleMoneyText(D(500), D(0), room(1000, 1000))).toContain('предел 1.00K ₡ уже занят');
  });

  it('место есть, а доход забирает долг — про предел не врём', () => {
    expect(idleMoneyText(D(500), D(0), room(1000, 0))).toBe('Сейчас дохода не прибавит.');
  });

  it('«До предела» — только когда денег больше, чем места', () => {
    expect(upToCap(room(1000, 400), D(5000))!.toNumber()).toBe(600);
    expect(upToCap(room(1000, 400), D(500))).toBeNull();
    expect(upToCap(room(1000, 1000), D(5000))).toBeNull();
    // Осталось меньше наименьшего взноса — кнопка вела бы в отказ.
    expect(upToCap(room(1000, 950), D(5000), D(100))).toBeNull();
  });

  it('занятость словами', () => {
    expect([room(1000, 0), room(1000, 250), room(1000, 1000)].map(usedText)).toEqual(['пока не занято', 'занято 250 ₡', 'предел занят']);
  });
});
