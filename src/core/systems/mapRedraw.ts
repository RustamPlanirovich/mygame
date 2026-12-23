/**
 * КОГДА ПЕРЕРИСОВЫВАТЬ КАРТУ (аудит 12.2026, п. 78 и 171).
 *
 * Спрашивают на каждом кадре, ответ почти всегда «нечего». Поводов для всей сцены пять: сменились
 * данные (постройка, снос, уровень, пауза, подсветка), камера вышла за нарисованное, сменилась
 * ступень масштаба, доехала картинка, изменилась подпись жил. Если изменились только полосы
 * эффективности, рисуется один их слой.
 *
 * Подпись сверяется не чаще раза в `statusEveryMs`: у здания на грани нехватки входа она мигает
 * каждый шаг, и без предела карта снова рисовалась бы без остановки.
 */

import {
  KEEP_MARGIN,
  coversCells,
  mapDetailKey,
  visibleCells,
  type CellRange,
  type MapCamera,
  type MapSize,
} from '../math/mapWindow';

export interface MapFrame {
  now: number;
  cam: MapCamera;
  viewport: MapSize;
  field: MapSize;
  /** Номер последней загруженной картинки: растёт, когда значок или тайл готов. */
  textures: number;
}

export interface MapSignatures {
  deposits: string;
  bars: string;
}

export type MapRedraw = 'scene' | 'bars' | null;

export function createMapRedraw(statusEveryMs: () => number) {
  let dirty = true;
  let drawn: { cells: CellRange; detail: string; textures: number } | null = null;
  let shown: MapSignatures = { deposits: '', bars: '' };
  let checkedAt = 0;

  return {
    /** Данные сцены изменились (или сцена создана заново). */
    invalidate(): void {
      dirty = true;
    },

    next(frame: MapFrame, readSignatures: () => MapSignatures): MapRedraw {
      if (dirty || !drawn) return 'scene';
      if (frame.textures !== drawn.textures || mapDetailKey(frame.cam.zoom) !== drawn.detail) return 'scene';
      if (!coversCells(drawn.cells, visibleCells(frame.cam, frame.viewport, frame.field, KEEP_MARGIN))) return 'scene';

      if (frame.now - checkedAt < statusEveryMs()) return null;
      checkedAt = frame.now;
      const fresh = readSignatures();
      if (fresh.deposits !== shown.deposits) return 'scene';
      if (fresh.bars === shown.bars) return null;
      shown = fresh;
      return 'bars';
    },

    /** Сцена нарисована: `cells` — что именно, `signatures` — с какими подписями. */
    sceneDrawn(frame: MapFrame, cells: CellRange, signatures: MapSignatures): void {
      dirty = false;
      drawn = { cells, detail: mapDetailKey(frame.cam.zoom), textures: frame.textures };
      shown = signatures;
      checkedAt = frame.now;
    },
  };
}
