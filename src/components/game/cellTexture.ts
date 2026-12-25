/**
 * ЗАЛИВКА, ГРАНЬ И ШТРИХОВКА КЛЕТКИ — СПРАЙТАМИ (bigplan 77).
 *
 * Каждая залитая сота была отдельным многоугольником: на большой базе их сотни, и каждую перерисовку сцены pixi заново
 * резал их на треугольники. Форма у всех одна, меняются цвет и прозрачность, — а это у спрайта и есть tint и alpha.
 * Рисуем белым один раз, дальше сота стоит столько же, сколько значок.
 */
import * as PIXI from 'pixi.js';
import { HEX_SIZE, hexPolygonPoints } from '../../core/math/hexLayout';

/** Пикселей текстуры на единицу карты: при самом близком масштабе грань остаётся резкой. */
const DENSITY = 4;
/** Поле вокруг соты, чтобы край грани не срезало сглаживанием. */
const PAD = 2;
/** Толщина грани здания в единицах карты. */
const RING_WIDTH = 1.5;

export type CellShape = 'fill' | 'ring' | 'hatch';

const cache = new Map<CellShape, { canvas: HTMLCanvasElement; texture: PIXI.Texture }>();

const makeTexture = (canvas: HTMLCanvasElement): PIXI.Texture =>
  new PIXI.Texture({ source: new PIXI.CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' }) });

function draw(shape: CellShape): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const side = Math.ceil((HEX_SIZE + PAD) * 2 * DENSITY);
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  const mid = side / 2;
  if (shape === 'hatch') {
    const d = HEX_SIZE * 0.3 * DENSITY;
    ctx.lineWidth = 2 * DENSITY;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mid - d, mid + d);
    ctx.lineTo(mid + d, mid - d);
    ctx.stroke();
    return canvas;
  }
  const radius = shape === 'ring' ? HEX_SIZE - RING_WIDTH / 2 : HEX_SIZE;
  const points = hexPolygonPoints(mid, mid, radius * DENSITY);
  ctx.beginPath();
  for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  if (shape === 'fill') ctx.fill();
  else {
    ctx.lineWidth = RING_WIDTH * DENSITY;
    ctx.stroke();
  }
  return canvas;
}

/** Текстура клетки. Карта уничтожает её вместе с собой — холст остаётся, и новую собираем из него же. */
export function getCellTexture(shape: CellShape): PIXI.Texture {
  let hit = cache.get(shape);
  if (!hit) {
    const canvas = draw(shape);
    hit = { canvas, texture: makeTexture(canvas) };
    cache.set(shape, hit);
  } else if (hit.texture.destroyed) {
    hit.texture = makeTexture(hit.canvas);
  }
  return hit.texture;
}

/** Масштаб спрайта, при котором текстура ложится ровно на клетку. */
export const CELL_TEXTURE_SCALE = 1 / DENSITY;
