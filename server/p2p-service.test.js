import { describe, expect, it } from 'vitest';
import { loanTerms } from './p2p-service.js';
import { fromUnits } from './market-vault.js';

describe('Точные условия займа', () => {
  it('рассчитывает годовые проценты и округляет только до платёжной точности', () => {
    expect(fromUnits(loanTerms('2000', '0.18', 7).total)).toBe('2006.90411');
    expect(fromUnits(loanTerms('1000', '0.1', 365).total)).toBe('1100');
  });
  it.each([
    ['0','0.1',7], ['-1000','0.1',7], ['1000','NaN',7], ['1000','0.1',1.5],
    ['1000','0.0001',7], ['1000','0.51',7], ['10000001','0.1',7], ['1000.1234567','0.1',7],
  ])('отклоняет некорректные условия %s / %s / %s', (a, r, d) => {
    expect(() => loanTerms(a, r, d)).toThrow();
  });
});
