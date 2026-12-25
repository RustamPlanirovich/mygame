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
  const real = obstacles.filter((o) => o.right > o.left && o.bottom > o.top);
  /** Насколько след сигнала с центром здесь ложится на соседей: площадь. */
  const covered = (x: number, y: number) =>
    real.reduce((sum, o) => {
      const w = Math.min(o.right, x + foot.right) - Math.max(o.left, x - foot.left);
      const h = Math.min(o.bottom, y + foot.down) - Math.max(o.top, y - foot.up);
      return sum + Math.max(0, w) * Math.max(0, h);
    }, 0);

  /*
   * Ближайшая свободная точка — либо сама `want`, либо на краю какой-то зоны, либо на пересечении двух краёв. С полем
   * не нашлось — впритык; не нашлось и так — где перекроет меньше всего: на телефоне с развёрнутой целью и репликами
   * ИКАРа остаётся щель в полсотни точек, и кружок ложился на главную кнопку цели.
   */
  let least = inside;
  let leastCovered = covered(inside.x, inside.y);
  for (const margin of [gap, 0]) {
    // Куда нельзя центру: каждое препятствие, раздвинутое на след сигнала.
    const zones = real.map((o) => ({
      left: o.left - margin - foot.right,
      right: o.right + margin + foot.left,
      top: o.top - margin - foot.down,
      bottom: o.bottom + margin + foot.up,
    }));
    const free = (x: number, y: number) => !zones.some((z) => x > z.left && x < z.right && y > z.top && y < z.bottom);
    let best: { x: number; y: number } | null = null;
    let bestDistance = Infinity;
    for (const x of [inside.x, ...zones.flatMap((z) => [z.left, z.right])]) {
      for (const y of [inside.y, ...zones.flatMap((z) => [z.top, z.bottom])]) {
        if (x < foot.left || x > maxX || y < foot.up || y > maxY) continue;
        const distance = (x - inside.x) ** 2 + (y - inside.y) ** 2;
        if (distance < bestDistance && free(x, y)) {
          best = { x, y };
          bestDistance = distance;
        }
        const area = covered(x, y);
        if (area < leastCovered) {
          least = { x, y };
          leastCovered = area;
        }
      }
    }
    if (best) return best;
  }
  // Не пропадать же совсем: сигнал ждёт пятнадцать секунд.
  return least;
}
