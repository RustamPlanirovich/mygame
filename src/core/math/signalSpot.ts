/**
 * ГДЕ НА КАРТЕ ВСТАЁТ КРУЖОК СИГНАЛА (bigplan 77).
 *
 * Точку сигнала выбирает случай, а на карте уже стоят карточка цели, строка ИКАРа, «К базе» и сообщения. Раньше кружок
 * только опускали ниже карточки цели — по ширине самого кружка, поэтому его подпись, вдвое шире, всё равно ложилась на
 * неё, а снизу он накрывал ИКАРа. Здесь считается весь след, и берётся ближайшее к точке свободное место.
 */
import type { ViewRect } from './mapView';

/** Сколько занимает сигнал вокруг своего центра, вместе с подписью. */
export interface Footprint {
  left: number;
  right: number;
  up: number;
  down: number;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Центр кружка. `obstacles` — в тех же координатах, что и `want`: от левого верхнего угла свободной части карты. */
export function signalSpot(
  want: { x: number; y: number },
  size: { w: number; h: number },
  foot: Footprint,
  obstacles: readonly ViewRect[],
  gap: number,
): { x: number; y: number } {
  const maxX = size.w - foot.right;
  const maxY = size.h - foot.down;
  const inside = { x: clamp(want.x, foot.left, Math.max(foot.left, maxX)), y: clamp(want.y, foot.up, Math.max(foot.up, maxY)) };
  // Куда нельзя центру: каждое препятствие, раздвинутое на след сигнала.
  const zones = obstacles
    .filter((o) => o.right > o.left && o.bottom > o.top)
    .map((o) => ({
      left: o.left - gap - foot.right,
      right: o.right + gap + foot.left,
      top: o.top - gap - foot.down,
      bottom: o.bottom + gap + foot.up,
    }));
  const free = (x: number, y: number) =>
    x >= foot.left && x <= maxX && y >= foot.up && y <= maxY && !zones.some((z) => x > z.left && x < z.right && y > z.top && y < z.bottom);

  // Ближайшая свободная точка — либо сама `want`, либо на краю какой-то зоны, либо на пересечении двух краёв.
  let best: { x: number; y: number } | null = null;
  let bestDistance = Infinity;
  for (const x of [inside.x, ...zones.flatMap((z) => [z.left, z.right])]) {
    for (const y of [inside.y, ...zones.flatMap((z) => [z.top, z.bottom])]) {
      const distance = (x - inside.x) ** 2 + (y - inside.y) ** 2;
      if (distance < bestDistance && free(x, y)) {
        best = { x, y };
        bestDistance = distance;
      }
    }
  }
  // Свободного места нет — пусть лучше перекроет соседа, чем пропадёт: сигнал ждёт пятнадцать секунд.
  return best ?? inside;
}
