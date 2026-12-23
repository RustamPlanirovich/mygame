/**
 * Буферы ресурсов внутри тика (bigplan.md, пункт 22).
 *
 * Три инварианта, каждый из которых при нарушении портит состояние ТИХО:
 *   - исходный объект из стора не мутируется (иначе предыдущее состояние меняется задним
 *     числом, и подписчики видят «изменение», которого не было);
 *   - отрицательное значение кламается в ноль (иначе минус уезжает в сохранение и вылезает
 *     через несколько загрузок как отрицательный склад);
 *   - после замены объекта целиком владение сбрасывается (иначе запись идёт по месту в
 *     ЧУЖОЙ объект клетки).
 */

import Decimal from 'break_eternity.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBufferAccess, deliveryBuffer, parseStock, type BufferMap } from './tickBuffers';
import { D } from '../math/format';

describe('чтение', () => {
  it('отсутствующее значение — ноль, а не undefined', () => {
    const a = createBufferAccess();
    const buffers: BufferMap = {};
    expect(a.get(buffers, 'base', 'ore').toString()).toBe('0');
    expect(a.get(buffers, 'нет_клетки', 'ore').toString()).toBe('0');
  });

  it('строка разбирается в число', () => {
    const a = createBufferAccess();
    const buffers: BufferMap = { base: { ore: '1234.5' } };
    expect(a.get(buffers, 'base', 'ore').toString()).toBe('1234.5');
  });

  it('одинаковые строки разбираются один раз', () => {
    const a = createBufferAccess();
    const buffers: BufferMap = { base: { ore: '42' }, '1,1': { ore: '42' } };
    // Кэш по строке: два разных ключа с одинаковым значением дают ОДИН объект.
    expect(a.get(buffers, 'base', 'ore')).toBe(a.get(buffers, '1,1', 'ore'));
  });

  it('огромные значения не теряют точность', () => {
    const a = createBufferAccess();
    const huge = '1e400'; // далеко за double
    const buffers: BufferMap = { base: { ore: huge } };
    expect(a.get(buffers, 'base', 'ore').gt(D('1e399'))).toBe(true);
  });
});

describe('запись', () => {
  it('не мутирует исходный объект клетки', () => {
    const a = createBufferAccess();
    const original = { ore: '100' };
    const buffers: BufferMap = { base: original };

    a.set(buffers, 'base', 'ore', D(50));

    // В сторе осталось прежнее значение — иначе предыдущее состояние менялось бы
    // задним числом.
    expect(original.ore).toBe('100');
    expect(buffers.base!.ore).toBe('50');
  });

  it('копирует клетку ОДИН раз, а не на каждую запись', () => {
    const a = createBufferAccess();
    const buffers: BufferMap = { base: { ore: '0' } };

    a.set(buffers, 'base', 'ore', D(1));
    const afterFirst = buffers.base;
    a.set(buffers, 'base', 'ore', D(2));
    a.set(buffers, 'base', 'steel', D(3));

    expect(buffers.base).toBe(afterFirst);
  });

  it('отрицательное значение кламается в ноль', () => {
    const a = createBufferAccess();
    const buffers: BufferMap = { base: { ore: '10' } };
    a.set(buffers, 'base', 'ore', D(-5));
    expect(buffers.base!.ore).toBe('0');
  });

  it('создаёт клетку, которой не было', () => {
    const a = createBufferAccess();
    const buffers: BufferMap = {};
    a.set(buffers, '3,4', 'ore', D(7));
    expect(buffers['3,4']!.ore).toBe('7');
  });

  it('возвращает тот же объект — для цепочек вида buffers = set(buffers, ...)', () => {
    const a = createBufferAccess();
    const buffers: BufferMap = {};
    expect(a.set(buffers, 'base', 'ore', D(1))).toBe(buffers);
  });
});

describe('rebind', () => {
  it('после замены объекта запись снова копирует клетку', () => {
    const a = createBufferAccess();
    const first: BufferMap = { base: { ore: '1' } };
    a.set(first, 'base', 'ore', D(2)); // теперь base — наш

    /*
     * Тик заменяет объект буферов целиком (обрезка по складам, эффекты событий).
     * В новом объекте лежит ЧУЖАЯ клетка: без rebind запись пошла бы прямо в неё.
     */
    const foreign = { ore: '999' };
    const second: BufferMap = { base: foreign };
    a.rebind();
    a.set(second, 'base', 'ore', D(3));

    expect(foreign.ore).toBe('999');
    expect(second.base!.ore).toBe('3');
  });

  it('без rebind чужая клетка была бы испорчена — это и есть цена ошибки', () => {
    const a = createBufferAccess();
    const first: BufferMap = { base: { ore: '1' } };
    a.set(first, 'base', 'ore', D(2));

    const foreign = { ore: '999' };
    const second: BufferMap = { base: foreign };
    a.set(second, 'base', 'ore', D(3)); // rebind НЕ вызван

    // Тест фиксирует именно опасное поведение, чтобы было видно, зачем нужен rebind.
    expect(foreign.ore).toBe('3');
  });

  it('кэш разбора переживает rebind: строки те же', () => {
    const a = createBufferAccess();
    const buffers: BufferMap = { base: { ore: '42' } };
    const before = a.get(buffers, 'base', 'ore');
    a.rebind();
    expect(a.get(buffers, 'base', 'ore')).toBe(before);
  });
});

/*
 * Кэш переживает шаг (аудит 12.2026, п. 81). Опасность у такого кэша одна — отдать вчерашний
 * запас: игрок заплатил со склада, а шаг считает, что деньги на месте. Поэтому проверяется и то,
 * что лишнего разбора нет, и то, что любая запись мимо шага видна сразу.
 */
describe('кэш разбора между шагами (аудит 12.2026, п. 81)', () => {
  const parse = vi.spyOn(Decimal.prototype, 'fromString');
  beforeEach(() => {
    parse.mockClear();
  });

  it('следующий шаг не разбирает ни прочитанное, ни записанное прошлым', () => {
    const buffers: BufferMap = { base: { ore: '81.125' }, '1,1': { ore: '81.25' } };
    const first = createBufferAccess();
    first.get(buffers, 'base', 'ore');
    first.set(buffers, '1,1', 'ore', D(81.375));
    expect(parse).toHaveBeenCalledTimes(1); // '81.125'; записанное разбирать не пришлось

    const second = createBufferAccess();
    expect(second.get(buffers, 'base', 'ore').toNumber()).toBe(81.125);
    expect(second.get(buffers, '1,1', 'ore').toNumber()).toBe(81.375);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it('запись мимо шага видна сразу: оплата со склада, снос, загрузка сейва', () => {
    let buffers: BufferMap = { base: { ore: '500', steel: '20' }, '1,1': { ore: '7' } };
    const step = createBufferAccess();
    step.get(buffers, 'base', 'ore');
    step.get(buffers, '1,1', 'ore');

    // payFromBase: новый объект клетки с новой строкой.
    buffers = { ...buffers, base: { ...buffers.base, ore: '120' } };
    expect(createBufferAccess().get(buffers, 'base', 'ore').toNumber()).toBe(120);

    // Даже запись НА МЕСТЕ, которой в сторе быть не должно, не прячется за кэшем.
    buffers.base!.steel = '3';
    expect(createBufferAccess().get(buffers, 'base', 'steel').toNumber()).toBe(3);

    // Снос: клетки в буферах больше нет.
    delete buffers['1,1'];
    expect(createBufferAccess().get(buffers, '1,1', 'ore').toNumber()).toBe(0);

    // Загрузка другого сейва с теми же клетками.
    const loaded: BufferMap = { base: { ore: '9e20' }, '1,1': { ore: '500' } };
    expect(createBufferAccess().get(loaded, 'base', 'ore').eq(D('9e20'))).toBe(true);
    expect(createBufferAccess().get(loaded, '1,1', 'ore').toNumber()).toBe(500);
  });

  it('прочитанное после записи — ровно то, что лежит в строке, до последнего бита', () => {
    const access = createBufferAccess();
    const buffers: BufferMap = {};
    let seed = 81;
    for (let i = 0; i < 3000; i++) {
      seed = (seed * 48271) % 2147483647;
      // От 1e-15 до 1e19: у малых и огромных чисел строка теряет последний знак, и кэш обязан это повторить.
      const value = D(seed / 2147483647).mul(D(10).pow((i % 35) - 15));
      access.set(buffers, 'base', 'ore', value);
      const read = access.get(buffers, 'base', 'ore');
      const parsed = new Decimal(buffers.base!.ore!);
      expect([read.sign, read.layer, read.mag]).toEqual([parsed.sign, parsed.layer, parsed.mag]);
    }
  });

  it('память не растёт: старое забывается, ходовое остаётся', () => {
    parseStock('81.0625');
    parseStock('81.09375');
    for (let i = 0; i < 40_000; i++) {
      parseStock(String(1e6 + i));
      parseStock('81.0625'); // спрашивают каждый шаг
    }
    expect(parse.mock.calls.filter(([raw]) => raw === '81.0625')).toHaveLength(1);
    parse.mockClear();
    parseStock('81.0625');
    expect(parse).not.toHaveBeenCalled();
    parseStock('81.09375');
    expect(parse).toHaveBeenCalledTimes(1);
  });
});

describe('запас сырья в клетке (аудит 12.2026, п. 59)', () => {
  const need = (level: number, dt: number) => D(0.6 * level * dt);

  it('на обычных уровнях — прежние пять секунд паспортного расхода', () => {
    for (const level of [1, 10, 50]) {
      expect(deliveryBuffer(D(0.6), need(level, 0.05)).toNumber()).toBeCloseTo(3, 9);
    }
  });

  it('на высоких — не меньше двух шагов настоящего расхода, при любом шаге', () => {
    for (const level of [100, 200, 1000]) {
      for (const dt of [0.05, 0.1]) {
        expect(deliveryBuffer(D(0.6), need(level, dt)).gte(need(level, dt).mul(2))).toBe(true);
      }
    }
  });
});
