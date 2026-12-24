import { describe, expect, it } from 'vitest';
import { amountFromText, amountToText, snapToAll } from './amountDraft';
import { D } from './format';

describe('сумма в поле ввода (bigplan 73)', () => {
  it('читает пробелы, запятую и большие числа', () => {
    expect(amountFromText('1 000,5').toNumber()).toBe(1000.5);
    expect(amountFromText('250.').toNumber()).toBe(250);
    expect(amountFromText('1.5e21').eq(D('1.5e21'))).toBe(true);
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
