import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { fullStorages } from './storageAlarm';

const stock = (amount: number, max: number) => ({ amount: D(amount), max: D(max) });

describe('тревога «СКЛАД ПОЛОН»', () => {
  it('полный накопитель энергии — не тревога', () => {
    expect(fullStorages({ energy: stock(500, 500), ore: stock(30, 1000) })).toEqual([]);
  });

  it('называет ресурсы, которым нет места', () => {
    expect(fullStorages({ energy: stock(500, 500), ore: stock(1000, 1000), ice: stock(995, 1000), steel: stock(900, 1000) }))
      .toEqual(['ore', 'ice']);
  });

  it('1455 из 1500 — место ещё есть, и выпуск не стоит (bigplan 73)', () => {
    expect(fullStorages({ ore: stock(1455, 1500) })).toEqual([]);
  });

  it('ресурс без склада полным не бывает', () => {
    expect(fullStorages({ copper: stock(0, 0) })).toEqual([]);
  });
});
