import { describe, expect, it } from 'vitest';
import { budgetLeft, costLine, moneyText } from './aiCost';

const usage = (tokens: number) => ({ requests: 1, tokens, answers: 1, handoffs: 0 });

describe('стоимость персонажей', () => {
  it('считает деньги от цены за миллион', () => {
    expect(moneyText(2_000_000, 0.55)).toBe('~1,10 $');
    expect(moneyText(1_000, 0.5)).toBe('меньше 0,01 $');
    expect(moneyText(0, 0.5)).toBe('~0,00 $');
  });

  it('запас — это остаток, а не расход', () => {
    expect(budgetLeft(864_000, 900_000)).toBe(4);
    expect(budgetLeft(1_000_000, 900_000)).toBe(0);
    expect(budgetLeft(0, 0)).toBe(0);
  });

  it('без цены говорит токенами, а не нулём денег', () => {
    const line = costLine({ today: usage(864_000), month: usage(2_000_000), dailyTokens: 900_000 }, null);
    expect(line).toContain('864\u00a0000 токенов');
    expect(line).not.toContain('$');
    expect(costLine({ today: usage(864_000), month: usage(2_000_000), dailyTokens: 900_000 }, 1)).toContain('запас на сегодня 4\u00a0%');
  });
});
