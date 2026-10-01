/**
 * Пиксельная раскладка сетки (bigplan.md, пункты 21, 31).
 *
 * hexGeometry.test.ts доказывает, что соседство считается верно. Здесь — что оно СОВПАДАЕТ
 * С РИСУНКОМ: центры шести соседей отстоят ровно на шаг сот, соты смыкаются без дыр, а клик
 * попадает в ту клетку, которую игрок видит под курсором.
 *
 * Именно этого теста не хватало раньше: гексы рисовались острым верхом, а расставлялись по
 * раскладке для плоского верха — соты не смыкались, между клетками зияли пустоты.
 */

import { describe, expect, it } from 'vitest';
import { hexNeighbors } from './hexGeometry';
import {
  HEX_COL_STEP,
  HEX_HEIGHT,
  HEX_ROW_STEP,
  HEX_SIZE,
  HEX_WIDTH,
  hexCenter,
  hexFieldOutline,
  hexPolygonPoints,
  hexWorldSize,
  pixelToHex,
} from './hexLayout';

function distance(a: { px: number; py: number }, b: { px: number; py: number }): number {
  return Math.hypot(a.px - b.px, a.py - b.py);
}

/** Шаг сот: расстояние между центрами двух смежных гексов. */
const HEX_PITCH = HEX_HEIGHT;

describe('гексы смыкаются в соты', () => {
  /*
   * Ключевой тест. Соседи берутся ИГРОВОЙ логикой (hexNeighbors), а расстояние между их
   * центрами — раскладкой рендера. Совпадение шага для всех шести означает, что нарисованные
   * соты — это ровно те клетки, которые логика считает соседними.
   */
  it('центры всех шести соседей отстоят ровно на шаг сот', () => {
    // Оба варианта чётности столбца: сдвиг нечётных столбцов — самое хрупкое место раскладки.
    for (const [col, row] of [
      [4, 4],
      [5, 4],
      [0, 0],
      [7, 3],
    ]) {
      const center = hexCenter(col, row);

      for (const n of hexNeighbors(col, row)) {
        const d = distance(center, hexCenter(n.x, n.y));
        expect(d).toBeCloseTo(HEX_PITCH, 6);
      }
    }
  });

  it('шаг сот равен высоте гекса — стороны соприкасаются, зазора нет', () => {
    // Соседние гексы соприкасаются плоскими сторонами: расстояние между центрами равно
    // расстоянию между противоположными сторонами. Раньше шаг строк был 1.5 * высоты,
    // и внутри столбца между клетками оставалась пустая полоса.
    expect(HEX_PITCH).toBeCloseTo(HEX_HEIGHT, 6);
    expect(HEX_HEIGHT).toBeCloseTo(Math.sqrt(3) * HEX_SIZE, 6);
    expect(HEX_WIDTH).toBeCloseTo(2 * HEX_SIZE, 6);
  });

  it('соседей ровно шесть и все они разные клетки', () => {
    const seen = new Set(hexNeighbors(3, 3).map((n) => `${n.x},${n.y}`));
    expect(seen.size).toBe(6);
  });

  it('гекс нарисован с ПЛОСКИМ верхом: крайние точки слева и справа', () => {
    const points = hexPolygonPoints(0, 0, HEX_SIZE);
    const xs = points.filter((_, i) => i % 2 === 0);
    const ys = points.filter((_, i) => i % 2 === 1);

    // Ширина по вершинам — полные 2R, высота между плоскими сторонами — √3·R.
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(HEX_WIDTH, 6);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(HEX_HEIGHT, 6);
    // Ровно две вершины на крайних x — признак плоского верха (у острого их было бы по одной).
    expect(xs.filter((x) => Math.abs(x - HEX_SIZE) < 1e-9)).toHaveLength(1);
    expect(ys.filter((y) => Math.abs(y) < 1e-9)).toHaveLength(2);
  });
});

describe('пиксель -> клетка', () => {
  it('центр клетки возвращает саму клетку', () => {
    for (let x = 0; x < 6; x++) {
      for (let y = 0; y < 6; y++) {
        const { px, py } = hexCenter(x, y);
        expect(pixelToHex(px, py)).toEqual({ x, y });
      }
    }
  });

  it('точка внутри гекса, но далеко от центра, всё ещё принадлежит ему', () => {
    const { px, py } = hexCenter(3, 2);
    // Почти до плоской стороны сверху и почти до вершины справа.
    expect(pixelToHex(px, py - HEX_HEIGHT / 2 + 1)).toEqual({ x: 3, y: 2 });
    expect(pixelToHex(px + HEX_SIZE - 1, py)).toEqual({ x: 3, y: 2 });
  });

  /*
   * Дыр в сотах нет: какую точку поля ни возьми, она принадлежит клетке с БЛИЖАЙШИМ центром.
   * Раньше между гексами были пустые промежутки, и клик по ним уезжал в произвольную клетку.
   */
  it('любая точка поля попадает в клетку с ближайшим центром', () => {
    const width = 6;
    const height = 6;
    const world = hexWorldSize(width, height);

    // Берём и кольцо клеток ЗА полем: у сот прямоугольная рамка поля срезает углы клеток,
    // и точка у самого края честно принадлежит клетке за границей — рендер её просто не рисует.
    const centers: Array<{ x: number; y: number; px: number; py: number }> = [];
    for (let x = -1; x <= width; x++) {
      for (let y = -1; y <= height; y++) {
        centers.push({ x, y, ...hexCenter(x, y) });
      }
    }

    for (let px = 5; px < world.w; px += 7) {
      for (let py = 5; py < world.h; py += 7) {
        const sorted = centers
          .map((c) => ({ c, d: distance(c, { px, py }) }))
          .sort((a, b) => a.d - b.d);

        // Точки почти на границе двух клеток пропускаем: там любой ответ верен.
        if (sorted[1].d - sorted[0].d < 0.5) continue;

        const got = pixelToHex(px, py);
        expect(got).toEqual({ x: sorted[0].c.x, y: sorted[0].c.y });
      }
    }
  });

});

describe('размер мира', () => {
  it('все клетки помещаются в поле целиком', () => {
    const width = 9;
    const height = 7;
    const { w, h } = hexWorldSize(width, height);

    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        const { px, py } = hexCenter(x, y);
        expect(px - HEX_WIDTH / 2).toBeGreaterThanOrEqual(-1e-9);
        expect(py - HEX_HEIGHT / 2).toBeGreaterThanOrEqual(-1e-9);
        expect(px + HEX_WIDTH / 2).toBeLessThanOrEqual(w + 1e-9);
        expect(py + HEX_HEIGHT / 2).toBeLessThanOrEqual(h + 1e-9);
      }
    }
  });

  it('поле не раздуто: крайние клетки касаются краёв', () => {
    // Пустой запас по краям — это пустые поля вокруг карты и неверная посадка камеры.
    // Нижний край задаёт НЕЧЁТНЫЙ столбец: он сдвинут на полстроки вниз.
    const width = 9;
    const height = 7;
    const { w, h } = hexWorldSize(width, height);

    let maxRight = 0;
    let maxBottom = 0;
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        const { px, py } = hexCenter(x, y);
        maxRight = Math.max(maxRight, px + HEX_WIDTH / 2);
        maxBottom = Math.max(maxBottom, py + HEX_HEIGHT / 2);
      }
    }

    expect(w - maxRight).toBeCloseTo(0, 6);
    expect(h - maxBottom).toBeCloseTo(0, 6);
  });

});

describe('шаг сетки для отсечения невидимых клеток', () => {
  /*
   * Рендер по этому шагу считает, какие клетки попадают в экран. Если взять шаг больше
   * настоящего, клеток насчитается меньше, чем видно, и край карты обрежется.
   */
  it('шаг не превышает реальное расстояние между соседними столбцами и строками', () => {
    const origin = hexCenter(4, 4);
    expect(HEX_COL_STEP).toBeLessThanOrEqual(hexCenter(5, 4).px - origin.px + 1e-9);
    expect(HEX_ROW_STEP).toBeLessThanOrEqual(hexCenter(4, 5).py - origin.py + 1e-9);
  });
});

describe('внешний контур поля', () => {
  /** Площадь многоугольника по формуле шнурка; знак — направление обхода. */
  const signedArea = (pts: number[]) => {
    let a = 0;
    for (let i = 0; i < pts.length; i += 2) {
      const j = (i + 2) % pts.length;
      a += pts[i] * pts[j + 1] - pts[j] * pts[i + 1];
    }
    return a / 2;
  };
  /** Чётно-нечётное правило: лежит ли точка внутри многоугольника. */
  const inside = (pts: number[], x: number, y: number) => {
    let hit = false;
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const [xi, yi, xj, yj] = [pts[i], pts[i + 1], pts[j], pts[j + 1]];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  const HEX_AREA = ((3 * Math.sqrt(3)) / 2) * HEX_SIZE * HEX_SIZE;
  const SIZES: Array<[number, number]> = [[1, 1], [1, 4], [2, 1], [2, 3], [5, 4], [12, 12], [15, 7]];

  // Соты замощают поле без наложений: площадь контура обязана совпасть с суммой клеток.
  // Лишняя вершина «зубца» или пропущенная грань сразу меняют площадь.
  it('площадь контура равна площади всех клеток', () => {
    for (const [w, h] of SIZES) {
      expect(Math.abs(signedArea(hexFieldOutline(w, h))), `${w}×${h}`).toBeCloseTo(w * h * HEX_AREA, 6);
    }
  });

  it('одна клетка — ровно её шестиугольник', () => {
    const { px, py } = hexCenter(0, 0);
    const hex = hexPolygonPoints(px, py, HEX_SIZE);
    // `|| 0` — у вершины из косинуса бывает -1e-15, и toFixed печатает «-0.000000».
    const fmt = (v: number) => (Math.round(v * 1e6) / 1e6 || 0).toFixed(6);
    const key = (pts: number[]) =>
      Array.from({ length: pts.length / 2 }, (_, i) => `${fmt(pts[2 * i])},${fmt(pts[2 * i + 1])}`).sort();
    expect(key(hexFieldOutline(1, 1))).toEqual(key(hex));
  });

  it('центры всех клеток внутри, зубцы прямоугольника мира — снаружи', () => {
    const [w, h] = [6, 5];
    const outline = hexFieldOutline(w, h);
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        const { px, py } = hexCenter(x, y);
        expect(inside(outline, px, py), `${x},${y}`).toBe(true);
      }
    }
    const world = hexWorldSize(w, h);
    // Над нечётным столбцом (он ниже на полстроки) и под чётным — пусто.
    expect(inside(outline, hexCenter(1, 0).px, 2)).toBe(false);
    expect(inside(outline, hexCenter(0, h - 1).px, world.h - 2)).toBe(false);
    // Угол прямоугольника мира — треугольник между крайними сотами.
    expect(inside(outline, 1, 1)).toBe(false);
  });

  it('пустое поле — пустой контур', () => {
    expect(hexFieldOutline(0, 5)).toEqual([]);
    expect(hexFieldOutline(5, 0)).toEqual([]);
  });
});
