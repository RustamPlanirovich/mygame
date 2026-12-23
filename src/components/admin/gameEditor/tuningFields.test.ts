/** Ввод числа в редакторе: что считается значением, а что — ещё недописанным (аудит 12.2026, п. 122). */
import { describe, expect, it } from 'vitest';
import { parseTuningText } from './TuningFields';

const number = { kind: 'number', min: 0.01, max: 100 } as const;

describe('parseTuningText', () => {
  it('понимает запятую и степень', () => {
    expect(parseTuningText(number, '1,5')).toBe(1.5);
    expect(parseTuningText({ kind: 'number' }, '1e6')).toBe(1_000_000);
  });

  it('недописанное и пустое не применяет', () => {
    for (const text of ['', ' ', '-', '1e', 'много']) expect(parseTuningText(number, text)).toBeNull();
  });

  it('прижимает к границам параметра', () => {
    expect(parseTuningText(number, '0')).toBe(0.01);
    expect(parseTuningText(number, '5000')).toBe(100);
  });

  it('цвет: запятую не трогает, непохожее на цвет отбрасывает', () => {
    expect(parseTuningText({ kind: 'color' }, '#abc')).toBe('#aabbcc');
    expect(parseTuningText({ kind: 'color' }, '#ab')).toBeNull();
  });
});
