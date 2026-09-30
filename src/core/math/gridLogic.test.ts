/**
 * Игровая логика соседства (bigplan.md, пункты 21, 31, 50).
 *
 * Тесты геометрии (hexGeometry.test.ts) доказывают, что расстояние считается верно. Здесь —
 * что этим расстоянием реально пользуются близость, энергосеть и логистика, то есть что набор
 * соседей — гексовый (шесть, со сдвигом нечётных столбцов), а не квадратный «с диагоналями».
 */

import { describe, expect, it } from 'vitest';
import type { Building } from '../gameTypes';
import { getAdjacentBuildings } from './proximity';
import { hexDistance } from './hexGeometry';
import { isInRadius } from '../../utils/powerGridHelpers';
import { calculateDistance } from '../../utils/logisticsHelpers';

function at(id: string, x: number, y: number): Building {
  return {
    id,
    name: id,
    description: '',
    baseCost: {},
    costFactor: 1.15,
    production: {},
    count: 1,
    coord: { x, y },
  } as Building;
}

describe('getAdjacentBuildings — соседи гексовые', () => {
  const candidates = [
    at('a', 4, 3),
    at('b', 3, 4),
    at('c', 4, 4),
    at('d', 2, 2),
    at('e', 5, 5),
  ];

  it('диагональ квадратной сетки соседом не считается', () => {
    /*
     * (4,4) и (5,5) — соседи по диагонали квадрата, но у чётного столбца 4 правые соседи
     * (5,3) и (5,4): нечётный столбец сдвинут вниз на полстроки. Квадратная логика («восемь
     * соседей по Чебышёву») посчитала бы (5,5) соседом.
     */
    const found = getAdjacentBuildings(4, 4, 1, [at('diag', 5, 5), at('upRight', 5, 3)]);
    expect(found.map((b) => b.id)).toEqual(['upRight']);
  });

  it('результат согласован с hexDistance', () => {
    const found = getAdjacentBuildings(3, 3, 1, candidates);
    for (const b of found) {
      expect(hexDistance(3, 3, b.coord!.x, b.coord!.y), b.id).toBe(1);
    }
    // И наоборот: никого с расстоянием 1 не потеряли.
    const expected = candidates.filter((b) => hexDistance(3, 3, b.coord!.x, b.coord!.y) === 1);
    expect(found).toHaveLength(expected.length);
  });

  it('само здание в соседи не попадает', () => {
    const withSelf = [...candidates, at('self', 3, 3)];
    expect(getAdjacentBuildings(3, 3, 1, withSelf).map((b) => b.id)).not.toContain('self');
  });

  it('здания без координат игнорируются', () => {
    const noCoord = { ...at('x', 0, 0), coord: undefined } as Building;
    expect(() => getAdjacentBuildings(3, 3, 2, [noCoord])).not.toThrow();
    expect(getAdjacentBuildings(3, 3, 2, [noCoord])).toHaveLength(0);
  });
});

describe('энергосеть (isInRadius)', () => {
  it('покрытие считается по hex-расстоянию', () => {
    for (let col = -3; col <= 3; col++) {
      for (let row = -3; row <= 3; row++) {
        const expected = hexDistance(0, 0, col, row) <= 2;
        expect(isInRadius(0, 0, col, row, 2), `(${col},${row})`).toBe(expected);
      }
    }
  });

  it('угол квадрата 5×5 в радиус 2 не входит', () => {
    // По Чебышёву (2,2) — два шага, по сотам — три: зона покрытия шестиугольная.
    expect(isInRadius(0, 0, 2, 2, 2)).toBe(false);
    expect(isInRadius(0, 0, 2, 1, 2)).toBe(true);
  });
});

describe('логистика (calculateDistance)', () => {
  it('согласовано с hexDistance', () => {
    expect(calculateDistance({ x: 0, y: 0 }, { x: 3, y: 2 })).toBe(hexDistance(0, 0, 3, 2));
    // Манхэттен дал бы 4, Чебышёв — 2, соты — 3.
    expect(calculateDistance({ x: 0, y: 0 }, { x: 2, y: 2 })).toBe(3);
  });

  it('расстояние до себя — ноль', () => {
    expect(calculateDistance({ x: 5, y: 5 }, { x: 5, y: 5 })).toBe(0);
  });
});
