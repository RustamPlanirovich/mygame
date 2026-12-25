/**
 * Быстрый путь для обычных чисел (аудит 12.2026, п. 76).
 *
 * Три вещи: ответы те же, что у непропатченной библиотеки, до бита; для обычных чисел библиотека
 * действительно не вызывается; включён он раньше первого вычисления игры, а не «когда-нибудь».
 */

import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type DecimalType from 'break_eternity.js';
import Decimal from './fastDecimal';
import { seededRng } from './seededRng';

/** Непропатченная копия: другой файл того же пакета — отдельный класс со своим прототипом. */
const Plain = createRequire(import.meta.url)('break_eternity.js/dist/break_eternity.cjs.js') as typeof DecimalType;

const LIMIT = 9e15;
const FLOOR = 1 / 9e15;

type Parts = [sign: number, layer: number, mag: number];
const parts = (d: DecimalType): Parts => [d.sign + 0, d.layer + 0, d.mag + 0];

/** Числа, на которых быстрый путь мог бы разойтись с библиотекой. */
const EDGES: Array<number | string> = [
  0, -0, 1, -1, 2, 0.1, -0.1, 0.3, 1.5, 10, 1000, 1e6, 123456.789,
  LIMIT, -LIMIT, LIMIT - 1, LIMIT + 2, LIMIT / 2, LIMIT / 3, 9007199254740991, 1e15, 3e15, 1e16, 1e17, 1e21, 1e300, 1.7e308,
  FLOOR, -FLOOR, FLOOR * 1.0000001, FLOOR * 0.9999999, FLOOR * 2, FLOOR / 2, 1e-15, 1e-16, 1e-17, 1e-20, 1e-300, 5e-324,
  1 / 3, 1 / 9, 1e-7, 1e-8, 94868329.8, 94868330, 1.05e-8,
  NaN, Infinity, -Infinity,
  '1e16', '1e400', '-1e400', '1e-400', '1e1e10', 'ee5000', '1234.5', '-0.05', '0', '9e15', '8.999999999999999e15',
];

const ARITHMETIC = ['add', 'sub', 'mul', 'div', 'min', 'max'] as const;
const COMPARISON = ['cmp', 'gt', 'gte', 'lt', 'lte', 'eq', 'neq'] as const;

/** Все действия над парой, с аргументом в виде Decimal и в исходном виде (число или строка). */
function mismatch(a: number | string, b: number | string): string | null {
  const fastArgs = [new Decimal(b), b];
  const plainArgs = [new Plain(b), b];
  for (let i = 0; i < 2; i++) {
    const kind = i === 0 ? 'Decimal' : typeof b;
    for (const op of ARITHMETIC) {
      const got = parts(new Decimal(a)[op](fastArgs[i]));
      const want = parts(new Plain(a)[op](plainArgs[i]));
      if (!got.every((n, k) => Object.is(n, want[k]))) return `${a} ${op} ${b} (${kind}): ${got} вместо ${want}`;
    }
    for (const op of COMPARISON) {
      // `+ 0` убирает минус у нуля: у библиотеки «−1 × 0» даёт −0, разницы для игры нет.
      const got = Number(new Decimal(a)[op](fastArgs[i])) + 0;
      const want = Number(new Plain(a)[op](plainArgs[i])) + 0;
      if (!Object.is(got, want)) return `${a} ${op} ${b} (${kind}): ${got} вместо ${want}`;
    }
  }
  return null;
}

describe('ответы те же, что у библиотеки', () => {
  it('на границах слоя, нуле, NaN, бесконечности, строках и числах высших слоёв', () => {
    const wrong: string[] = [];
    for (const a of EDGES) {
      for (const b of EDGES) {
        const m = mismatch(a, b);
        if (m) wrong.push(m);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('на случайных парах от 1e-20 до 1e20 обоих знаков', () => {
    const rng = seededRng(76);
    const pick = () => {
      const magnitude = 10 ** (rng() * 40 - 20) * (rng() < 0.5 ? -1 : 1);
      // Половина — «человеческие» числа: у них чаще совпадают модули и получается ровный ноль.
      return rng() < 0.5 ? magnitude : Math.round(magnitude * 100) / 100;
    };
    const wrong: string[] = [];
    for (let i = 0; i < 20_000 && wrong.length < 5; i++) {
      const a = pick();
      const m = mismatch(a, i % 10 === 0 ? -a : pick());
      if (m) wrong.push(m);
    }
    expect(wrong).toEqual([]);
  });

  it('цепочка действий, как в шаге игры, сходится до последнего знака', () => {
    const run = (C: typeof DecimalType) => {
      let stock = new C(0);
      for (let i = 1; i <= 5000; i++) {
        const made = new C(0.35).mul(1 / 3).mul(i % 17).mul(new C(1.15).div(7));
        stock = stock.add(made).sub(new C(0.01).mul(i % 5)).max(0).min('5e4');
      }
      return stock.toString();
    };
    expect(run(Decimal)).toBe(run(Plain));
  });
});

describe('библиотека для обычных чисел не зовётся', () => {
  it('ни одно действие не доходит до нормализации', () => {
    const normalize = vi.spyOn(Decimal.prototype, 'normalize');
    const [a, b] = [new Decimal(1234.5), new Decimal(0.25)];
    normalize.mockClear();
    for (const op of [...ARITHMETIC, ...COMPARISON]) {
      a[op](b);
      if (op !== 'min' && op !== 'max') a[op](2);
    }
    expect(normalize).not.toHaveBeenCalled();
    // И обратная сторона: за границей слоя работает она.
    new Decimal(8e15).add(b.mul(8e15));
    expect(normalize).toHaveBeenCalled();
    normalize.mockRestore();
  });

  it('min и max не создают копию', () => {
    const [a, b] = [new Decimal(3), new Decimal(5)];
    expect(a.max(b)).toBe(b);
    expect(a.min(b)).toBe(a);
  });
});

describe('подключение', () => {
  it('включён до первого вычисления игры', async () => {
    vi.resetModules();
    const names = ['add', 'sub', 'mul', 'div', 'cmp', 'gt', 'gte', 'lt', 'lte', 'min', 'max'] as const;
    // Чистый класс вместо пакета: в этом файле быстрый путь уже включён импортом сверху.
    const fresh = createRequire(import.meta.url).resolve('break_eternity.js/dist/break_eternity.min.js');
    const Counted = createRequire(import.meta.url)(fresh) as typeof DecimalType;
    const proto = Counted.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
    const early: string[] = [];
    for (const name of names) {
      const original = proto[name];
      const wrapped = function (this: unknown, ...args: unknown[]) {
        // Пока на прототипе наша обёртка, быстрый путь ещё не поставлен.
        if (proto[name] === wrapped) early.push(name);
        return original.apply(this, args);
      };
      proto[name] = wrapped;
    }
    vi.doMock('break_eternity.js', () => ({ default: Counted }));
    try {
      const { useGameStore } = await import('../../features/gameStore');
      expect(Counted.prototype.add).toBe(Object.getPrototypeOf(useGameStore.getState().currency.credits).add);
      expect(early).toEqual([]);
      const normalize = vi.spyOn(Counted.prototype, 'normalize');
      const { D } = await import('./format');
      const [a, b] = [D(2), D(3)];
      normalize.mockClear();
      a.mul(b);
      expect(normalize).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock('break_eternity.js');
      vi.resetModules();
    }
  }, 60_000);

  it('в src никто не меняет Decimal на месте: min и max отдают ту же ссылку', () => {
    // normalize('NFKC') — это строка: у Decimal.normalize доводов нет.
    const mutation = /\.(?:sign|mag|layer|mantissa|exponent)\s*(?:=(?![=>])|[-+*/]=|\+\+|--)|\.(?:normalize(?!\('NF)|fromComponents|fromDecimal|fromValue|fromMantissaExponent)\w*\(/;
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !/^fastDecimal\./.test(name)) {
          readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
            if (mutation.test(line)) found.push(`${path}:${i + 1} ${line.trim()}`);
          });
        }
      }
    };
    walk(join(import.meta.dirname, '../..'));
    expect(found).toEqual([]);
  });
});
