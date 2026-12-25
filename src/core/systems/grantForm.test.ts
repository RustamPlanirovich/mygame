import { describe, expect, it } from 'vitest';
import { grantMessage } from './adminGrant';
import { describeApplied, readGrantAmount } from './grantForm';

const name = (id: string) => ({ steel: 'Сталь', ore: 'Руда' })[id] ?? id;

describe('количество в форме выдачи', () => {
  it.each([
    ['10 000', '10000'],
    ['10\u00a0000', '10000'],
    ['1M', '1000000'],
    ['10K', '10000'],
    ['1e12', '1000000000000'],
    ['2.5', '2.5'],
    ['1e500', '1e500'],
    ['1e+400', '1e400'],
  ])('«%s» → %s', (typed, value) => {
    const read = readGrantAmount(typed);
    expect(read.ok && Number(read.value) === Number(value) && read.value.length < 20).toBe(true);
    if (value.length > 3 && value.includes('e')) expect(read).toEqual({ ok: true, value });
  });

  it('минус отправляет к «Забрать», а не забирает молча', () => {
    for (const typed of ['-500', '−500', '- 5']) {
      expect(readGrantAmount(typed)).toMatchObject({ ok: false, reason: expect.stringContaining('Забрать') });
    }
  });

  it('непонятное — отказ, а не другое число', () => {
    for (const typed of ['много', '', '0', '0e5', '50%', '2 ч', '1,500', '12 5']) {
      expect(readGrantAmount(typed).ok, typed).toBe(false);
    }
  });
});

describe('итог выдачи словами', () => {
  it('говорит, что было и что стало', () => {
    expect(describeApplied({ applied: { 'currency.credits': { before: '20000000', after: '20010000', delta: '10000' } } }, name))
      .toMatch(/^Кредиты: 20\.00M → 20\.01M\.$/);
  });

  it('полный склад — это «не добавлено», а не изменённое поле', () => {
    const applied = { 'resources.steel': { before: '5000', after: '5000', delta: '100' } };
    expect(describeApplied({ applied, clamped: ['steel'] }, name)).toBe('Сталь: склад полон, не добавлено.');
  });

  it('влезло не всё — сказано и это', () => {
    const applied = { 'resources.steel': { before: '4900', after: '5000', delta: '1000' } };
    expect(describeApplied({ applied, clamped: ['steel'] }, name)).toContain('остальное не поместилось');
  });

  it('малое изменение большого запаса видно', () => {
    const applied = { 'currency.credits': { before: '20010000', after: '20010010', delta: '10' } };
    const [from, to] = describeApplied({ applied }, name).replace('Кредиты: ', '').split(' → ');
    expect(from).not.toBe(to.slice(0, -1));
  });

  it('забрать больше, чем есть, нельзя — и об этом сказано', () => {
    expect(describeApplied({ applied: { 'resources.ore': { before: '0', after: '0', delta: '-5' } } }, name)).toContain('уже ноль');
    expect(describeApplied({ applied: { 'resources.ore': { before: '3', after: '0', delta: '-5' } } }, name)).toContain('больше не было');
  });
});

describe('причина в сообщении игроку', () => {
  it('стоит первой и не слипается с итогом', () => {
    expect(grantMessage('Начислено: Сталь: 5.', 'за найденную ошибку')).toBe('Причина: за найденную ошибку. Начислено: Сталь: 5.');
    expect(grantMessage('Начислено: Сталь: 5.', 'Спасибо!')).toBe('Причина: Спасибо! Начислено: Сталь: 5.');
    expect(grantMessage('Начислено: Сталь: 5.', null)).toBe('Начислено: Сталь: 5.');
  });
});
