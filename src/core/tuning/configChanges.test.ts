/** Правка игры словами: вопрос перед отправкой, история, журнал (bigplan 77). */
import { describe, expect, it } from 'vitest';
import '../../features/gameStore';
import { defaultTileVisual } from '../tiles/tileVisual';
import { changesSummary, describeChange, diffConfig, rebaseTable, type ConfigChange } from './configChanges';
import { defineNumber } from './tuning';
import { configChanges } from '../../../server/config-changes.js';

defineNumber({ key: 'test.interval', group: 'Бой', label: 'Интервал между волнами', default: 120, min: 10, unit: 'с' });
defineNumber({ key: 'test.price', group: 'Рынок', section: 'Цены', label: 'Цена', default: 1000 });

const tuning = (key: string, from: number | null, to: number | null): ConfigChange => ({ area: 'tuning', key, from, to });

describe('describeChange', () => {
  it('число с единицей; пусто — значение из кода', () => {
    expect(describeChange(tuning('test.interval', null, 60))).toEqual({
      title: 'Интервал между волнами', place: 'Бой', from: '120', to: '60 с', strong: false,
    });
    expect(describeChange(tuning('test.price', 43200, null))).toMatchObject({ place: 'Рынок › Цены', from: '43 200', to: '1 000' });
  });

  it('сильное изменение — втрое в любую сторону или через ноль', () => {
    const strong = (from: number, to: number) => describeChange(tuning('test.interval', from, to)).strong;
    expect([strong(120, 360), strong(120, 40), strong(120, 0), strong(0, 5)]).toEqual([true, true, true, true]);
    expect([strong(120, 300), strong(120, 60)]).toEqual([false, false]);
  });

  it('поле здания называет здание, тайл — вид', () => {
    expect(describeChange(tuning('building.miner_mk1.creditCost', null, 5))).toMatchObject({ title: 'Цена в кредитах' });
    expect(describeChange(tuning('building.miner_mk1.creditCost', null, 5)).place).toContain('Здания › ');
    const tile = describeChange({ area: 'tile', key: 'building:miner_mk1', from: null, to: { ...defaultTileVisual('building:miner_mk1'), scale: 2 } });
    expect(tile.from).toBe('как в коде');
    expect(tile.to).toContain('размер 2');
  });
});

describe('список правок', () => {
  const before = { entries: {}, tuning: { 'test.price': 10, 'test.interval': 60 } };
  const after = { entries: {}, tuning: { 'test.price': 20 } };

  it('клиент и сервер находят одно и то же', () => {
    const mine = diffConfig(before, after);
    const theirs = configChanges(before, after);
    expect(theirs.total).toBe(2);
    expect([...mine].sort((a, b) => a.key.localeCompare(b.key))).toEqual(theirs.list);
  });

  it('строка истории: две правки и «ещё N»', () => {
    const list = [tuning('test.interval', 60, 61), tuning('test.price', null, 5), tuning('test.price', 5, 6)];
    expect(changesSummary({ total: 5, list })).toBe('Интервал между волнами: 60 → 61 с; Цена: 1 000 → 5, ещё 3');
    expect(changesSummary(null)).toBe('');
  });

  it('число, округлённое базой, — не правка', () => {
    const entry = (scale: number) => ({ 'icon:bolt': { scale, art: null } });
    expect(configChanges({ entries: entry(Math.fround(0.1234567)), tuning: {} }, { entries: entry(0.1234567), tuning: {} }).total).toBe(0);
    expect(configChanges({ entries: entry(0.5), tuning: {} }, { entries: entry(0.6), tuning: {} }).total).toBe(1);
  });
});

describe('rebaseTable', () => {
  it('мои правки ложатся поверх чужого сохранения', () => {
    const base = { a: 1, b: 2, c: 3 };
    const mine = { a: 10, b: 2, d: 4 };
    const remote = { a: 5, b: 7, c: 3, e: 9 };
    expect(rebaseTable(base, mine, remote)).toEqual({ a: 10, b: 7, d: 4, e: 9 });
  });
});
