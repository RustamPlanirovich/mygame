import { describe, expect, it } from 'vitest';
import { cellsInRadius, hexDistance } from '../math/hexGeometry';
import { HEX_SIZE, hexCenter } from '../math/hexLayout';
import { cellsAround, zoneBorder } from './powerZone';

/** Рёбра списком отрезков. */
const segments = (flat: number[]) =>
  Array.from({ length: flat.length / 4 }, (_, i) => flat.slice(i * 4, i * 4 + 4));

describe('граница энергосети линией', () => {
  it.each([
    [5, 5],
    [4, 5],
  ])('у одной клетки %i,%i — её шесть рёбер, каждое длиной в сторону соты', (x, y) => {
    const lines = segments(zoneBorder(new Set([`${x},${y}`]), 20, 20));
    expect(lines).toHaveLength(6);
    const { px, py } = hexCenter(x, y);
    const middles = new Set<string>();
    for (const [x1, y1, x2, y2] of lines) {
      expect(Math.hypot(x2 - x1, y2 - y1)).toBeCloseTo(HEX_SIZE);
      expect(Math.hypot(x1 - px, y1 - py)).toBeCloseTo(HEX_SIZE);
      middles.add(`${Math.round((x1 + x2) / 2)},${Math.round((y1 + y2) / 2)}`);
    }
    expect(middles.size).toBe(6);
  });

  it('ребро лежит между клеткой с током и клеткой без него', () => {
    // Все, кроме одной соседней: граница — ровно одно ребро, посередине между центрами.
    const zone = cellsAround(5, 5, 1);
    zone.delete('6,5');
    const a = hexCenter(5, 5);
    const b = hexCenter(6, 5);
    const inside = segments(zoneBorder(zone, 20, 20)).filter(
      ([x1, y1, x2, y2]) =>
        Math.hypot((x1 + x2) / 2 - (a.px + b.px) / 2, (y1 + y2) / 2 - (a.py + b.py) / 2) < 0.01,
    );
    expect(inside).toHaveLength(1);
  });

  it('внутри зоны линий нет, и край поля границей не считается', () => {
    expect(zoneBorder(cellsAround(5, 5, 2), 20, 20)).toHaveLength((5 * 6) * 4);
    const whole = new Set<string>();
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) whole.add(`${x},${y}`);
    expect(zoneBorder(whole, 4, 4)).toEqual([]);
  });
});

it('круг клеток — ровно те, что не дальше радиуса', () => {
  const cells = cellsAround(5, 6, 3);
  expect(cells.size).toBe(cellsInRadius(3) + 1);
  for (const key of cells) {
    const [x, y] = key.split(',').map(Number);
    expect(hexDistance(5, 6, x, y)).toBeLessThanOrEqual(3);
  }
});
