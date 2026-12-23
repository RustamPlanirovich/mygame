import { describe, expect, it } from 'vitest';
import { DRAW_MARGIN, KEEP_MARGIN, coversCells, mapDetail, mapDetailKey, visibleCells } from './mapWindow';
import { hexCenter } from './hexLayout';

const viewport = { w: 1440, h: 900 };
const field = { w: 200, h: 200 };

describe('окно карты', () => {
  it('в диапазон попадает каждая клетка, чей центр виден на экране', () => {
    for (const cam of [
      { x: -3000, y: -2500, zoom: 1 },
      { x: -900, y: -4000, zoom: 0.3 },
      { x: -20000, y: -15000, zoom: 4 },
    ]) {
      const range = visibleCells(cam, viewport, field, 0);
      for (let x = 0; x < field.w; x++) {
        for (let y = 0; y < field.h; y++) {
          const { px, py } = hexCenter(x, y);
          const sx = px * cam.zoom + cam.x;
          const sy = py * cam.zoom + cam.y;
          if (sx < 0 || sy < 0 || sx > viewport.w || sy > viewport.h) continue;
          expect(coversCells(range, { minX: x, maxX: x, minY: y, maxY: y })).toBe(true);
        }
      }
    }
  });

  it('диапазон не выходит за поле', () => {
    const range = visibleCells({ x: 500, y: 500, zoom: 0.3 }, viewport, { w: 24, h: 18 }, DRAW_MARGIN);
    expect(range).toEqual({ minX: 0, maxX: 23, minY: 0, maxY: 17 });
  });

  it('только что нарисованное покрывает требуемое с запасом — иначе карта рисовалась бы каждый кадр', () => {
    for (const zoom of [0.3, 0.5, 1, 4]) {
      const cam = { x: -2000, y: -1500, zoom };
      expect(
        coversCells(visibleCells(cam, viewport, field, DRAW_MARGIN), visibleCells(cam, viewport, field, KEEP_MARGIN)),
      ).toBe(true);
    }
  });

  it('выход за нарисованное замечается с каждой из четырёх сторон', () => {
    const outer = { minX: 10, maxX: 20, minY: 10, maxY: 20 };
    expect(coversCells(outer, outer)).toBe(true);
    for (const side of [{ minX: 9 }, { maxX: 21 }, { minY: 9 }, { maxY: 21 }]) {
      expect(coversCells(outer, { ...outer, ...side }), JSON.stringify(side)).toBe(false);
    }
  });

  it('поле за краем экрана рисовать не нужно', () => {
    const empty = { minX: 5, maxX: 4, minY: 0, maxY: 9 };
    expect(coversCells({ minX: 0, maxX: 1, minY: 0, maxY: 1 }, empty)).toBe(true);
  });

  it('ключ подробностей меняется ровно на порогах, включая ровно 0,5', () => {
    const steps = [0.3, 0.4, 0.45, 0.5, 0.55, 0.65, 0.75];
    const keys = steps.map(mapDetailKey);
    // 0,3 и 0,4 — одна ступень: порог «больше 0,4».
    expect(keys[0]).toBe(keys[1]);
    expect(new Set(keys.slice(1)).size).toBe(steps.length - 1);
    expect(mapDetailKey(1)).toBe(mapDetailKey(4));
    expect(mapDetail(0.5)).toMatchObject({ far: false, power: false });
  });
});
