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

type Mover = (px: number, py: number) => void;
let mover: Mover | null = null;

/** Сцена отдаёт умение двигать камеру; возвращает отписку. */
export function provideCamera(move: Mover): () => void {
  mover = move;
  return () => {
    if (mover === move) mover = null;
    useCameraView.setState({ visible: null });
  };
}

/** Поставить точку поля в середину свободной части экрана. */
export const moveCameraTo: Mover = (px, py) => mover?.(px, py);
