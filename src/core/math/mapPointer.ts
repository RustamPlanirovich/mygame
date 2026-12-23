/**
 * УКАЗАТЕЛЬ НА КАРТЕ: из точки экрана в точку сцены, щипок, защита от «чужого» клика.
 *
 * Вынесено из FactoryGrid, потому что там это проверялось только глазами на мониторе с
 * плотностью 1 — и ровно поэтому игра была сломана на всех остальных (аудит 12.2026, п. 7).
 */

export interface PointerRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Точка события в координатах СЦЕНЫ (логические пиксели рендерера).
 *
 * `scene` — это `app.renderer.width/height`, а не `app.canvas.width/height`. Канвас измеряется в
 * физических пикселях: при плотности 2 он вдвое шире сцены, и клик по клетке (9, 9) выбирал
 * (17, 17). Камера, наоборот, живёт в логических пикселях, и смешивать их нельзя.
 *
 * Отношение размеров всё равно нужно: сцена округлена вниз до целых пикселей, а CSS-размер
 * канваса бывает дробным (масштаб Windows 125 %), и у края поля набегала бы ошибка.
 */
export function pointerToScene(
  clientX: number,
  clientY: number,
  rect: PointerRect,
  scene: { w: number; h: number },
): { x: number; y: number } {
  return {
    x: rect.width > 0 ? (clientX - rect.left) * (scene.w / rect.width) : 0,
    y: rect.height > 0 ? (clientY - rect.top) * (scene.h / rect.height) : 0,
  };
}

export interface MapCamera {
  x: number;
  y: number;
  zoom: number;
}

/** Начало щипка: расстояние между пальцами, середина и камера в этот момент. */
export interface PinchStart {
  distance: number;
  midX: number;
  midY: number;
  camera: MapCamera;
}

interface Point {
  x: number;
  y: number;
}

/*
 * Меньше этого расстояния пальцы на экране не различить: деление на почти ноль подбросило бы
 * масштаб до предела на первом же кадре.
 */
const MIN_PINCH_DISTANCE = 10;

export function startPinch(a: Point, b: Point, camera: MapCamera): PinchStart {
  return {
    distance: Math.max(MIN_PINCH_DISTANCE, Math.hypot(b.x - a.x, b.y - a.y)),
    midX: (a.x + b.x) / 2,
    midY: (a.y + b.y) / 2,
    camera: { x: camera.x, y: camera.y, zoom: camera.zoom },
  };
}

/**
 * Камера для текущего положения пальцев. Считается от НАЧАЛА щипка, а не от прошлого кадра:
 * при накоплении по кадрам упор в предел масштаба «съедал» бы движение, и обратный ход пальцев
 * возвращал бы карту не туда. Точка поля под серединой пальцев остаётся под ней же, поэтому
 * тот же жест двумя пальцами и сдвигает карту.
 */
export function pinchCamera(
  start: PinchStart,
  a: Point,
  b: Point,
  limits: { min: number; max: number },
): MapCamera {
  const distance = Math.max(MIN_PINCH_DISTANCE, Math.hypot(b.x - a.x, b.y - a.y));
  const zoom = Math.max(limits.min, Math.min(limits.max, start.camera.zoom * (distance / start.distance)));
  const worldX = (start.midX - start.camera.x) / start.camera.zoom;
  const worldY = (start.midY - start.camera.y) / start.camera.zoom;
  return {
    zoom,
    x: (a.x + b.x) / 2 - worldX * zoom,
    y: (a.y + b.y) / 2 - worldY * zoom,
  };
}

/** Последнее нажатие по карте: где и когда (`Event.timeStamp`). */
export interface MapTap {
  x: number;
  y: number;
  at: number;
}

/** Сколько после нажатия на карту клик в то же место считается его продолжением. */
export const GHOST_CLICK_MS = 350;
/** «То же место»: палец между двумя касаниями уезжает на десяток-другой пикселей. */
export const GHOST_CLICK_RADIUS_PX = 40;

/**
 * Клик — отголосок нажатия по карте, а не решение игрока?
 *
 * Нажатие открывает панель поверх карты, на телефоне — на весь экран. Второе касание двойного
 * нажатия приходилось уже на неё, и под пальцем оказывалось то, чего игрок ещё не видел:
 * «СНЕСТИ», «Понизить», постройка (аудит 12.2026, п. 114). За треть секунды прочесть панель
 * нельзя, поэтому такой клик гасим. Место сверяем, чтобы не мешать второму пальцу на планшете.
 *
 * Время — `timeStamp` событий, а не момент обработки: на слабом телефоне шаг игры занимает
 * сотню миллисекунд, и клик дождался бы очереди уже «после» срока.
 */
export function isGhostClick(
  tap: MapTap | null,
  click: { x: number; y: number; at: number; detail: number },
): boolean {
  if (!tap) return false;
  // detail = 0 — клавиатура или вызов из кода: к касанию карты отношения не имеет.
  if (click.detail === 0) return false;
  const passed = click.at - tap.at;
  if (passed < 0 || passed > GHOST_CLICK_MS) return false;
  return Math.hypot(click.x - tap.x, click.y - tap.y) <= GHOST_CLICK_RADIUS_PX;
}
