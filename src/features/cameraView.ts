/**
 * КАМЕРА ДЛЯ МИНИ-КАРТЫ (bigplan 73): что сейчас видно на поле и как подвинуть его к точке.
 *
 * Камера живёт внутри pixi-сцены (FactoryGrid) и меняется на каждое движение пальца, поэтому в игровой стор
 * её не кладём: на неё подписана одна рамка на мини-карте.
 */
import { create } from 'zustand';

/** Прямоугольник в мировых координатах поля. */
export interface WorldRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const useCameraView = create<{ visible: WorldRect | null }>(() => ({ visible: null }));

/** Видимая часть поля: `x`, `y` — где на экране начало поля, `view` — размер окна карты. */
export function visibleWorld(cam: { x: number; y: number; zoom: number }, view: { w: number; h: number }): WorldRect {
  return { x: -cam.x / cam.zoom, y: -cam.y / cam.zoom, w: view.w / cam.zoom, h: view.h / cam.zoom };
}

/** Что умеет сцена. */
export interface MapCamera {
  /** Поставить точку поля в середину свободной части экрана. */
  moveTo: (px: number, py: number) => void;
  /**
   * Показать клетки: видна `anchor` (без неё — хоть одна) — карта стоит на месте, иначе едет к ней, не меняя масштаба.
   * «Выделить все такие же» уводило карту к другому концу базы, хотя выделенное было на экране (bigplan 77).
   */
  reveal: (keys: readonly string[], anchor?: string) => void;
}
let camera: MapCamera | null = null;

/** Сцена отдаёт умение двигать камеру; возвращает отписку. */
export function provideCamera(next: MapCamera): () => void {
  camera = next;
  return () => {
    if (camera === next) camera = null;
    useCameraView.setState({ visible: null });
  };
}

export const moveCameraTo: MapCamera['moveTo'] = (px, py) => camera?.moveTo(px, py);
export const revealCells: MapCamera['reveal'] = (keys, anchor) => camera?.reveal(keys, anchor);
