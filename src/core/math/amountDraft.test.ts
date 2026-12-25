import { describe, expect, it } from 'vitest';
import { amountFromText, amountProblem, amountToText, expandShortAmount, shortBy, snapToAll } from './amountDraft';
import { D, formatNumber } from './format';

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
  it('понимает запись самой игры и русские сокращения (bigplan 77)', () => {
    for (const [text, value] of [
      ['101.82K', 101_820], ['101,82к', 101_820], ['5 тыс.', 5000], ['1.5M', 1.5e6], ['2 млн', 2e6], ['3м', 3e6],
      ['1B', 1e9], ['1 млрд', 1e9], ['2T', 2e12], ['500 ₡', 500], ['1.2K ₡', 1200],
    ] as const) {
      expect([text, amountFromText(text).toNumber()]).toEqual([text, value]);
    }
    for (const n of [101_820, 2_500_000, 7.5e9, 3e12]) expect(amountFromText(formatNumber(D(n))).toNumber()).toBe(n);
  });
  it('пустое поле и непонятая запись — разные причины', () => {
    expect(amountProblem('')).toBe('Укажите сумму.');
    expect(amountProblem('  ', 'Укажите, сколько акций.')).toBe('Укажите, сколько акций.');
    expect(amountProblem('0')).toBe('Укажите сумму.');
    expect(amountProblem('12 кг')).toContain('Не понимаю „12 кг“');
    expect(amountProblem('-5')).toContain('Не понимаю');
    // Русская «Т» неотличима от латинской, а разница между тысячей и триллионом — вся касса.
    expect(amountProblem('5Т')).toContain('Не понимаю');
    expect(amountProblem('101.82K')).toBeNull();
  });
  it('недостающее — вверх до копейки, и его хватает', () => {
    const [need, have] = [D('200821.917809'), D('200819.99')];
    expect(shortBy(need, have).toNumber()).toBe(1.93);
    expect(have.add(shortBy(need, have)).gte(need)).toBe(true);
    expect(shortBy(D(5), D(7)).toNumber()).toBe(0);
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
