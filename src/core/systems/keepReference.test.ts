/** Прежний объект вместо равной копии (аудит 12.2026, п. 173). */

import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { keepReference } from './keepReference';

describe('keepReference', () => {
  it('равная копия — прежний объект: Decimal сравнивается по значению, а не по ссылке', () => {
    const prev = { hp: D(100), wave: 5, name: 'a' as string | null };
    expect(keepReference(prev, { hp: D(100), wave: 5, name: 'a' })).toBe(prev);
  });

  it('любое отличие — новый объект', () => {
    const list = [1];
    const prev = { hp: D(100), wave: 5, name: 'a' as string | null, list };
    for (const patch of [{ hp: D('100.0000001') }, { wave: 6 }, { name: null }, { list: [1] }]) {
      const next = { ...prev, ...patch };
      expect(keepReference<typeof prev>(prev, next)).toBe(next);
    }
  });

  it('появившееся и исчезнувшее поле — тоже отличие', () => {
    const short: { a: number; b?: number } = { a: 1 };
    const long: { a: number; b?: number } = { a: 1, b: 2 };
    expect(keepReference(short, long)).toBe(long);
    expect(keepReference(long, short)).toBe(short);
  });

  it('испорченное число не выдаётся за неизменное', () => {
    const prev = { hp: D(NaN) };
    const next = { hp: D(1) };
    expect(keepReference(prev, next)).toBe(next);
  });
});
