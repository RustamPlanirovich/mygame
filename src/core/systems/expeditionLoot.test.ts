import { describe, expect, it } from 'vitest';
import Decimal from 'break_eternity.js';
import { expeditionLootLine } from './expeditionLoot';
import { formatNumber } from '../math/format';

const D = (n: number) => new Decimal(n);

describe('expeditionLootLine', () => {
  it('место есть — вся добыча, с русским названием', () => {
    const line = expeditionLootLine('steel', D(120), D(0), D(1000));
    expect(line).toBe(`Сталь: +${formatNumber(D(120))}`);
  });

  it('склад почти полон — обещает только то, что легло', () => {
    const line = expeditionLootLine('steel', D(120), D(970), D(1000));
    expect(line).toContain(`+${formatNumber(D(30))}`);
    expect(line).toContain(`не поместилось ${formatNumber(D(90))}`);
  });

  it('склад полон — плюса нет вовсе', () => {
    expect(expeditionLootLine('steel', D(120), D(1000), D(1000))).not.toContain('+');
    // Вместимость могла уменьшиться: на складе лежит больше предела.
    expect(expeditionLootLine('steel', D(120), D(1500), D(1000))).not.toContain('+');
  });
});
