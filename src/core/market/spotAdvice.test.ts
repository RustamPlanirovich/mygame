import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { betterOnSpot } from './spotAdvice';

const spot = { buy: D(6.33), sell: D(4.87) };

describe('заявка игрокам против рынка базы', () => {
  it('продавать дешевле рынка и покупать дороже — говорим', () => {
    expect(betterOnSpot('sell', D(2.65), 2, spot)?.toNumber()).toBe(4.87);
    expect(betterOnSpot('buy', D(7), 2, spot)?.toNumber()).toBe(6.33);
  });

  it('выгоднее рынка — молчим; решает сумма с комиссией, а не цена в заявке', () => {
    expect(betterOnSpot('buy', D(4.23), 2, spot)).toBeNull();
    expect(betterOnSpot('sell', D(6), 2, spot)).toBeNull();
    expect(betterOnSpot('sell', D(4.9), 2, spot)?.toNumber()).toBe(4.87);
    expect(betterOnSpot('sell', D(4.9), 0, spot)).toBeNull();
    expect(betterOnSpot('buy', D(6.3), 2, spot)?.toNumber()).toBe(6.33);
  });

  it('рынок товар не продаёт или цены ещё нет — сравнивать не с чем', () => {
    expect(betterOnSpot('buy', D(100), 2, { ...spot, buy: null })).toBeNull();
    expect(betterOnSpot('sell', D(0), 2, spot)).toBeNull();
  });
});
