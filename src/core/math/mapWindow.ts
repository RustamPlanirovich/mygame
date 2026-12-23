/**
 * ОКНО КАРТЫ: какие клетки попадают в кадр и сколько подробностей видно на этом масштабе.
 *
 * ЗАЧЕМ ОТДЕЛЬНО. Клетки рисуются с запасом вокруг экрана, а не вся карта. Пока сцена
 * перерисовывалась на каждом шаге игры, камере хватало этого запаса: через 50 мс карту всё равно
 * рисовали заново. Теперь перерисовка идёт только по делу (аудит 12.2026, п. 78 и 171), и «камера
 * вышла за нарисованное» и «сменилась ступень масштаба» — такие же поводы, как новая постройка.
 * Без них при отдалении колесом края карты стояли пустыми или без цифр.
 */

import { HEX_COL_STEP, HEX_ROW_STEP } from './hexLayout';

export interface MapCamera {
  x: number;
  y: number;
  zoom: number;
}

export interface MapSize {
  w: number;
  h: number;
}

/** Диапазон клеток включительно. Пустой, если min больше max. */
export interface CellRange {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Запас клеток вокруг экрана, с которым рисуется сцена. */
export const DRAW_MARGIN = 10;

/**
 * Сколько клеток запаса должно оставаться вокруг экрана. Не ноль: рисунок здания бывает больше
 * своей клетки (редактор тайлов), и сосед за краем кадра обязан быть уже нарисован.
 */
export const KEEP_MARGIN = 2;

/** Подробности по ступеням масштаба: при отдалении мелкое сливается в шум и стоит времени. */
export interface MapDetail {
  /** Значки зданий и жил, обводка клеток. */
  text: boolean;
  /** Зона энергосети и рамка «нет питания». */
  power: boolean;
  /** Зона складов и штраф за расстояние. */
  logistics: boolean;
  /** Уровни, полосы эффективности, мелкие значки. */
  fine: boolean;
  /** Совсем издалека: здания — плотные пятна с яркой обводкой. */
  far: boolean;
}

export function mapDetail(zoom: number): MapDetail {
  return {
    text: zoom > 0.4,
    power: zoom > 0.5,
    logistics: zoom > 0.6,
    fine: zoom > 0.7,
    far: zoom < 0.5,
  };
}

/** Одинаковый ключ — на обоих масштабах рисуется одно и то же. */
export function mapDetailKey(zoom: number): string {
  const d = mapDetail(zoom);
  return [d.text, d.power, d.logistics, d.fine, d.far].map(Number).join('');
}

/**
 * Клетки под экраном плюс `margin` вокруг, в границах поля. Шаги по осям разные: столбцы гексов
 * стоят плотнее строк, и по одному общему шагу правый край карты обрезался бы.
 */
export function visibleCells(cam: MapCamera, viewport: MapSize, field: MapSize, margin: number): CellRange {
  const left = -cam.x / cam.zoom;
  const top = -cam.y / cam.zoom;
  return {
    minX: Math.max(0, Math.floor(left / HEX_COL_STEP) - margin),
    maxX: Math.min(field.w - 1, Math.ceil((left + viewport.w / cam.zoom) / HEX_COL_STEP) + margin),
    minY: Math.max(0, Math.floor(top / HEX_ROW_STEP) - margin),
    maxY: Math.min(field.h - 1, Math.ceil((top + viewport.h / cam.zoom) / HEX_ROW_STEP) + margin),
  };
}

/** Лежит ли `inner` внутри `outer`. Пустой диапазон (поле за краем экрана) лежит везде. */
export function coversCells(outer: CellRange, inner: CellRange): boolean {
  if (inner.minX > inner.maxX || inner.minY > inner.maxY) return true;
  return (
    outer.minX <= inner.minX && outer.maxX >= inner.maxX && outer.minY <= inner.minY && outer.maxY >= inner.maxY
  );
}
