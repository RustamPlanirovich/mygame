/**
 * ГРАНИЦА ЭНЕРГОСЕТИ ЛИНИЕЙ (bigplan 77).
 *
 * Зона читалась только по зелёному оттенку песка: кто не отличает зелёный от жёлтого, не видел её вовсе, а здание за
 * краем стоит молча. Линию даёт сама сетка: ребро между клеткой с током и клеткой без него.
 */

import { hexNeighbors } from '../math/hexGeometry';
import { HEX_SIZE, hexCenter, hexPolygonPoints } from '../math/hexLayout';

/** Клетка поля: «x,y». */
type Cells = ReadonlySet<string>;

const inField = (x: number, y: number, width: number, height: number) => x >= 0 && y >= 0 && x < width && y < height;

/**
 * Рёбра границы: [x1, y1, x2, y2, …] в мировых пикселях. Край поля границей не считается: за ним строить негде, и
 * рамка вокруг всей базы ничего не говорит.
 */
export function zoneBorder(cells: Cells, width: number, height: number): number[] {
  const out: number[] = [];
  for (const key of cells) {
    const comma = key.indexOf(',');
    const x = +key.slice(0, comma);
    const y = +key.slice(comma + 1);
    if (!inField(x, y, width, height)) continue;
    const { px, py } = hexCenter(x, y);
    let corners: number[] | null = null;
    for (const near of hexNeighbors(x, y)) {
      if (!inField(near.x, near.y, width, height) || cells.has(`${near.x},${near.y}`)) continue;
      corners ??= hexPolygonPoints(px, py, HEX_SIZE);
      // Ребро смотрит на соседа: угол на него — середина между углами двух вершин ребра (30° + 60°·i).
      const to = hexCenter(near.x, near.y);
      const side = ((Math.round((Math.atan2(to.py - py, to.px - px) - Math.PI / 6) / (Math.PI / 3)) % 6) + 6) % 6;
      const a = side * 2;
      const b = ((side + 1) % 6) * 2;
      out.push(corners[a], corners[a + 1], corners[b], corners[b + 1]);
    }
  }
  return out;
}

/** Клетки не дальше `radius` шагов: куда поставить генератор, чтобы ток дошёл до выбранной клетки. */
export function cellsAround(x: number, y: number, radius: number): Set<string> {
  const out = new Set<string>([`${x},${y}`]);
  let edge = [{ x, y }];
  for (let step = 0; step < radius; step++) {
    const next: typeof edge = [];
    for (const cell of edge) {
      for (const near of hexNeighbors(cell.x, cell.y)) {
        const key = `${near.x},${near.y}`;
        if (out.has(key)) continue;
        out.add(key);
        next.push(near);
      }
    }
    edge = next;
  }
  return out;
}
