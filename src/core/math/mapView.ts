/**
 * СВОБОДНАЯ ЧАСТЬ КАРТЫ И СДВИГ КАМЕРЫ ПОД НЕЁ (bigplan 71).
 *
 * Панель лежит НАД картой, и карта под неё не сжимается (иначе камера прыгала бы при каждом
 * открытии). На планшете и на телефоне боком панель занимает полэкрана: нажатая клетка и база
 * оказывались под ней. Сдвигаем карту ровно настолько, чтобы нужная клетка вышла из-под панели.
 */

export interface ViewRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Сдвиг по одной оси, чтобы отрезок [pos − half, pos + half] лёг в [from, to]. */
function axisShift(pos: number, half: number, from: number, to: number): number {
  // Свободной полосы не хватает даже на клетку (панель во весь экран) — двигать некуда.
  if (to - from < half * 2) return 0;
  if (pos - half < from) return from + half - pos;
  if (pos + half > to) return to - half - pos;
  return 0;
}

/** На сколько сдвинуть карту, чтобы точка экрана с полем `half` вокруг неё попала в свободную часть. */
export function revealShift(point: { x: number; y: number }, half: number, free: ViewRect): { dx: number; dy: number } {
  return {
    dx: axisShift(point.x, half, free.left, free.right),
    dy: axisShift(point.y, half, free.top, free.bottom),
  };
}

/** Видна ли точка хотя бы где-то на экране: базу, которую игрок сам увёл за край, не возвращаем. */
export const isInside = (point: { x: number; y: number }, rect: ViewRect): boolean =>
  point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;

/** Положение камеры, при котором точка мира стоит в середине свободной части. */
export function centerIn(world: { px: number; py: number }, zoom: number, free: ViewRect): { x: number; y: number } {
  return {
    x: (free.left + free.right) / 2 - world.px * zoom,
    y: (free.top + free.bottom) / 2 - world.py * zoom,
  };
}

/**
 * Верх колонки сообщений: ниже всего, что стоит на карте над ней (карточка цели, плашка платформы
 * с «← На базу», тревога). Мешает только то, что пересекается с колонкой по ширине: на широком
 * экране карточка цели слева, и опускать из-за неё сообщения незачем.
 */
export function clearTop(
  column: { left: number; right: number },
  obstacles: readonly ViewRect[],
  start: number,
  gap: number,
): number {
  let top = start;
  for (const o of obstacles) {
    if (o.right <= o.left || o.bottom <= o.top) continue;
    if (o.right <= column.left || o.left >= column.right) continue;
    top = Math.max(top, o.bottom + gap);
  }
  return top;
}

/**
 * Камера после смены размера экрана: что было в середине, в середине и осталось. Положение камеры
 * отсчитано от левого верхнего угла, и после поворота телефона база уезжала за край (bigplan 73).
 */
export const keepCenter = (
  cam: { x: number; y: number },
  before: { w: number; h: number },
  after: { w: number; h: number },
): { x: number; y: number } => ({ x: cam.x + (after.w - before.w) / 2, y: cam.y + (after.h - before.h) / 2 });

/** Точка поля под серединой экрана: в отличие от сдвига камеры, одна и та же на телефоне и на компьютере (bigplan 77). */
export const viewCenter = (cam: { x: number; y: number; zoom: number }, view: { w: number; h: number }): { px: number; py: number } => ({
  px: (view.w / 2 - cam.x) / cam.zoom,
  py: (view.h / 2 - cam.y) / cam.zoom,
});

/** Видно ли в свободной части хоть одну из точек поля. */
export const seesAny = (
  cam: { x: number; y: number; zoom: number },
  free: ViewRect,
  points: Iterable<{ px: number; py: number }>,
): boolean => {
  for (const { px, py } of points) {
    if (isInside({ x: px * cam.zoom + cam.x, y: py * cam.zoom + cam.y }, free)) return true;
  }
  return false;
};
