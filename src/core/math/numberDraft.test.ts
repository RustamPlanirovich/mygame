import { describe, expect, it } from 'vitest';
import { parseNumberDraft } from './numberDraft';

describe('parseNumberDraft', () => {
  it('пустое поле — не ноль, а «ещё не дописал»', () => {
    expect(parseNumberDraft('')).toBeNull();
    expect(parseNumberDraft('   ')).toBeNull();
  });

  it('недописанное число не применяется', () => {
    expect(parseNumberDraft('-')).toBeNull();
    expect(parseNumberDraft('12abc')).toBeNull();
  });

  it('обычное число, ноль и запятая вместо точки', () => {
    expect(parseNumberDraft('80')).toBe(80);
    expect(parseNumberDraft('0')).toBe(0);
    expect(parseNumberDraft('1,5')).toBe(1.5);
  });

  it('держит границы поля: порог в процентах не бывает 500', () => {
    expect(parseNumberDraft('500', { min: 0, max: 100 })).toBe(100);
    expect(parseNumberDraft('-5', { min: 0, max: 100 })).toBe(0);
  });
});
