import { describe, expect, it } from 'vitest';
import { centerIn, clearTop, isInside, revealShift } from './mapView';

// Планшет 768×966: панель 400 px справа, рельс слева.
const FREE = { left: 80, top: 0, right: 356, bottom: 966 };

describe('клетка выходит из-под панели', () => {
  it('под панелью — сдвигаем ровно до её края', () => {
    expect(revealShift({ x: 600, y: 400 }, 40, FREE)).toEqual({ dx: -284, dy: 0 });
  });

  it('видна — карта стоит на месте', () => {
    expect(revealShift({ x: 200, y: 400 }, 40, FREE)).toEqual({ dx: 0, dy: 0 });
  });

  it('у самого края панели — доводим, чтобы клетка была видна целиком', () => {
    expect(revealShift({ x: 340, y: 400 }, 40, FREE)).toEqual({ dx: -24, dy: 0 });
    expect(revealShift({ x: 90, y: 950 }, 40, FREE)).toEqual({ dx: 30, dy: -24 });
  });

  it('телефон: панель во весь экран — двигать некуда', () => {
    expect(revealShift({ x: 200, y: 400 }, 40, { left: 0, top: 0, right: 0, bottom: 700 })).toEqual({ dx: 0, dy: 0 });
  });

  it('клетка в середину свободной части', () => {
    const cam = centerIn({ px: 100, py: 50 }, 2, FREE);
    expect(100 * 2 + cam.x).toBe(218);
    expect(50 * 2 + cam.y).toBe(483);
  });

  it('база за краем экрана — игрок увёл её сам', () => {
    const view = { left: 0, top: 0, right: 768, bottom: 966 };
    expect(isInside({ x: 500, y: 100 }, view)).toBe(true);
    expect(isInside({ x: 900, y: 100 }, view)).toBe(false);
  });
});

describe('сообщения встают ниже плашек карты', () => {
  const column = { left: 600, right: 920 };

  it('плашка платформы над колонкой — колонка под ней', () => {
    expect(clearTop(column, [{ left: 257, right: 673, top: 16, bottom: 150 }], 12, 8)).toBe(158);
  });

  it('карточка цели в стороне — верх прежний', () => {
    expect(clearTop(column, [{ left: 90, right: 442, top: 20, bottom: 260 }], 12, 8)).toBe(12);
  });

  it('скрытая плашка (нулевой размер) не мешает', () => {
    expect(clearTop(column, [{ left: 0, right: 0, top: 0, bottom: 0 }], 12, 8)).toBe(12);
  });
});
