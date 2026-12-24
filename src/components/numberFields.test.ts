/**
 * Поля чисел принимают круглые числа (bigplan 71, А2).
 *
 * Браузер отсчитывает `step` от `min`: при min="0.000001" и step="0.01" цены 1,50 и 150 — «недопустимые»,
 * и форма молча не отправлялась. На бирже нельзя было выставить обычный ордер.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname);
const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx'));

/** Поля, у которых min — не кратное step: такое поле отвергает круглые числа. */
const brokenFields = (source: string): string[] =>
  [...source.matchAll(/<input\b[^>]*?type="number"[\s\S]*?\/>/g)]
    .map((m) => m[0])
    .filter((tag) => {
      const min = Number(/\bmin="([^"]+)"/.exec(tag)?.[1] ?? 0);
      const step = Number(/\bstep="([^"]+)"/.exec(tag)?.[1] ?? 1);
      if (!Number.isFinite(step) || step <= 0) return false; // step="any"
      const steps = min / step;
      return Math.abs(steps - Math.round(steps)) > 1e-9;
    });

describe('поля чисел', () => {
  it('сторож видит прежнюю ошибку', () => {
    expect(brokenFields('<input type="number" min="0.000001" step="0.01" />')).toHaveLength(1);
    expect(brokenFields('<input type="number" min="0.000001" step="any" />')).toHaveLength(0);
    expect(brokenFields('<input type="number" min="10" step="5" />')).toHaveLength(0);
  });

  it('ни одно поле не отвергает круглые числа', () => {
    expect(files.length).toBeGreaterThan(50);
    const broken = files.flatMap((f) => brokenFields(readFileSync(join(root, f), 'utf8')).map((tag) => `${f}: ${tag}`));
    expect(broken).toEqual([]);
  });
});
