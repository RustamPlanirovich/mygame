import { describe, expect, it } from 'vitest';
import { amountFromText, amountToText, expandShortAmount, snapToAll } from './amountDraft';
import { D } from './format';

describe('сумма в поле ввода (bigplan 73)', () => {
  it('читает пробелы, запятую и большие числа', () => {
    expect(amountFromText('1 000,5').toNumber()).toBe(1000.5);
    expect(amountFromText('250.').toNumber()).toBe(250);
    expect(amountFromText('1.5e21').eq(D('1.5e21'))).toBe(true);
  });
  it('понимает сокращения, которыми пишет сама игра (bigplan 77)', () => {
    const read = { '1.5K': 1500, '1,5к': 1500, '31.50K': 31_500, '2 млн': 2e6, '2M': 2e6, '3 тыс.': 3000, '1.2345K': 1234.5 };
    for (const [text, value] of Object.entries(read)) expect(amountFromText(text).toNumber()).toBe(value);
    // Знаки не появляются из деления: сервер принимает не больше шести.
    expect(expandShortAmount('4.227838K')).toBe('4227.838');
    expect(expandShortAmount('1.5Qa')).toBe('1500000000000000');
    for (const text of ['K', '1.5x', '1.5KK', '1K5']) expect(amountFromText(text).toNumber()).toBe(0);
  });
  it('не число — ноль, а не NaN', () => {
    for (const text of ['', 'abc', '-5', '1.2.3', 'NaN', 'Infinity']) expect(amountFromText(text).toNumber()).toBe(0);
  });
  it('округляет вниз: «Всё» не просит больше, чем есть', () => {
    expect(amountToText(D(1234.5678))).toBe('1234.56');
    expect(amountToText(D(99.999))).toBe('99.99');
    expect(amountToText(D(1200))).toBe('1200');
    expect(amountToText(D(0))).toBe('');
    for (const n of [1.005, 0.29, 1e9 + 0.119, 123456.789]) expect(amountFromText(amountToText(D(n))).lte(n)).toBe(true);
  });
  it('«Всё» забирает и копейку, которой нет в поле, а половину не трогает', () => {
    const max = D(1234.5678);
    expect(snapToAll(amountFromText(amountToText(max)), max).eq(max)).toBe(true);
    expect(snapToAll(D(600), max).toNumber()).toBe(600);
    expect(snapToAll(D(2000), max).toNumber()).toBe(2000);
  });
});
