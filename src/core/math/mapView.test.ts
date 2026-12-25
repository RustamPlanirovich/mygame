import { describe, expect, it } from 'vitest';
import { centerIn, clearTop, isInside, keepCenter, revealShift, seesAny, viewCenter } from './mapView';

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

describe('поворот телефона (bigplan 73)', () => {
  const portrait = { w: 390, h: 844 };
  const landscape = { w: 844, h: 390 };

  it('середина экрана остаётся серединой, поворот туда и обратно ничего не сдвигает', () => {
    // База в мире на (900, 700) при масштабе 1 стоит точно в середине стоячего экрана.
    const cam = { x: portrait.w / 2 - 900, y: portrait.h / 2 - 700 };
    const turned = keepCenter(cam, portrait, landscape);
    expect(turned.x + 900).toBe(landscape.w / 2);
    expect(turned.y + 700).toBe(landscape.h / 2);
    expect(keepCenter(turned, landscape, portrait)).toEqual(cam);
  });
});

describe('сохранённая камера на другом экране (bigplan 77)', () => {
  const pc = { w: 1440, h: 800 };
  const phone = { w: 390, h: 700 };
  const whole = (v: { w: number; h: number }) => ({ left: 0, top: 0, right: v.w, bottom: v.h });

  it('точка под серединой экрана на телефоне снова в середине', () => {
    const cam = { x: -300, y: -120, zoom: 1.2 };
    const center = viewCenter(cam, pc);
    const onPhone = { ...centerIn(center, cam.zoom, whole(phone)), zoom: cam.zoom };
    expect(viewCenter(onPhone, phone).px).toBeCloseTo(center.px);
    expect(viewCenter(onPhone, phone).py).toBeCloseTo(center.py);
    // Прежний сдвиг в пикселях увёл бы её за край.
    expect(isInside({ x: center.px * cam.zoom + cam.x, y: 1 }, whole(phone))).toBe(false);
  });

  it('видно ли хоть что-то своё: под панелью — не видно', () => {
    const cam = { x: 0, y: 0, zoom: 2 };
    const base = { px: 150, py: 100 };
    expect(seesAny(cam, whole(phone), [{ px: 900, py: 900 }, base])).toBe(true);
    expect(seesAny(cam, { ...whole(phone), right: 200 }, [base])).toBe(false);
    expect(seesAny(cam, whole(phone), [])).toBe(false);
  });
});
