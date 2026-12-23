import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  GHOST_CLICK_MS,
  isGhostClick,
  pinchCamera,
  pointerToScene,
  startPinch,
  type MapCamera,
} from './mapPointer';
import { hexCenter, pixelToHex } from './hexLayout';

/** Как это делает карта: точка события → сцена → мир → клетка. */
function cellAt(clientX: number, clientY: number, dpr: number, cam: MapCamera, css: { w: number; h: number }) {
  // Сцена pixi (`renderer.width`) от плотности не зависит — физических пикселей больше только у канваса.
  const scene = { w: Math.floor(css.w), h: Math.floor(css.h) };
  expect(Math.round(scene.w * dpr)).toBeGreaterThanOrEqual(scene.w);
  const p = pointerToScene(clientX, clientY, { left: 0, top: 70, width: css.w, height: css.h }, scene);
  return pixelToHex((p.x - cam.x) / cam.zoom, (p.y - cam.y) / cam.zoom);
}

describe('pointerToScene', () => {
  const cam = { x: -120, y: 35, zoom: 1.3 };
  // Центр и точки у граней: 0,9 апофемы — ещё внутри своей клетки.
  const spots = [[0, 0], ...Array.from({ length: 6 }, (_, k) => {
    const a = Math.PI / 6 + (k * Math.PI) / 3;
    return [Math.cos(a) * 28 * 0.866 * 0.9, Math.sin(a) * 28 * 0.866 * 0.9];
  })];

  for (const [dpr, css] of [
    [1, { w: 1600, h: 830 }],
    [1.5, { w: 1066.67, h: 553.33 }],
    [2, { w: 1440, h: 830 }],
    [3, { w: 390, h: 774 }],
  ] as const) {
    it(`клетка под курсором верна при плотности ${dpr}`, () => {
      for (const [cx, cy] of [[3, 3], [9, 9], [14, 5]]) {
        const c = hexCenter(cx, cy);
        for (const [dx, dy] of spots) {
          const clientX = cam.x + (c.px + dx) * cam.zoom;
          const clientY = 70 + cam.y + (c.py + dy) * cam.zoom;
          expect(cellAt(clientX, clientY, dpr, cam, css)).toEqual({ x: cx, y: cy });
        }
      }
    });
  }

  it('не делит на ноль, пока канвас ещё без размера', () => {
    expect(pointerToScene(10, 10, { left: 0, top: 0, width: 0, height: 0 }, { w: 1, h: 1 })).toEqual({ x: 0, y: 0 });
  });
});

describe('щипок', () => {
  const limits = { min: 0.3, max: 4 };
  const cam = { x: 40, y: -20, zoom: 1 };
  const a = { x: 100, y: 300 };
  const b = { x: 200, y: 300 };

  it('пальцы разошлись вдвое — масштаб вдвое, точка под серединой на месте', () => {
    const start = startPinch(a, b, cam);
    const next = pinchCamera(start, { x: 50, y: 300 }, { x: 250, y: 300 }, limits);
    expect(next.zoom).toBeCloseTo(2);
    const before = { x: (150 - cam.x) / cam.zoom, y: (300 - cam.y) / cam.zoom };
    expect((150 - next.x) / next.zoom).toBeCloseTo(before.x);
    expect((300 - next.y) / next.zoom).toBeCloseTo(before.y);
  });

  it('два пальца едут вместе — карта едет за ними, масштаб прежний', () => {
    const next = pinchCamera(startPinch(a, b, cam), { x: 130, y: 260 }, { x: 230, y: 260 }, limits);
    expect(next).toEqual({ zoom: 1, x: cam.x + 30, y: cam.y - 40 });
  });

  it('упор в предел не теряет обратный ход: вернули пальцы — вернулась камера', () => {
    const start = startPinch(a, b, cam);
    expect(pinchCamera(start, { x: -900, y: 300 }, { x: 1200, y: 300 }, limits).zoom).toBe(4);
    expect(pinchCamera(start, a, b, limits)).toEqual(cam);
  });

  it('пальцы в одной точке не дают бесконечного масштаба', () => {
    const next = pinchCamera(startPinch(a, a, cam), a, b, limits);
    expect(Number.isFinite(next.x) && Number.isFinite(next.zoom)).toBe(true);
    expect(next.zoom).toBeLessThanOrEqual(4);
  });
});

describe('isGhostClick', () => {
  const tap = { x: 200, y: 400, at: 1000 };

  it('второе касание двойного нажатия гасится', () => {
    expect(isGhostClick(tap, { x: 212, y: 395, at: 1180, detail: 1 })).toBe(true);
    expect(isGhostClick(tap, { x: 200, y: 400, at: 1000 + GHOST_CLICK_MS, detail: 1 })).toBe(true);
  });

  it('обычный клик по открывшейся панели проходит', () => {
    // Позже срока — игрок успел прочесть панель.
    expect(isGhostClick(tap, { x: 200, y: 400, at: 1000 + GHOST_CLICK_MS + 1, detail: 1 })).toBe(false);
    // Другое место — второй палец на планшете или мышь по панели сбоку.
    expect(isGhostClick(tap, { x: 700, y: 400, at: 1100, detail: 1 })).toBe(false);
    // Клавиатура (detail = 0) и клик без нажатия по карте.
    expect(isGhostClick(tap, { x: 200, y: 400, at: 1100, detail: 0 })).toBe(false);
    expect(isGhostClick(null, { x: 200, y: 400, at: 1100, detail: 1 })).toBe(false);
  });
});

/*
 * Сторож на п. 7: `app.canvas.width` — физические пиксели, и стоит подставить его в пересчёт точки,
 * как на Retina и телефонах клики снова уедут. На плотности 1 разницы нет, поэтому глазами при
 * обычной проверке этого не видно.
 */
describe('FactoryGrid не считает координаты в физических пикселях', () => {
  it('размеры канваса нигде не берутся из app.canvas', () => {
    const file = fileURLToPath(new URL('../../components/game/FactoryGrid.tsx', import.meta.url));
    expect(readFileSync(file, 'utf8')).not.toMatch(/\bcanvas\.(width|height)\b/);
  });
});

/*
 * Сторож на п. 202: на телефоне карта вписывается мельче 0,7, и значок жилы под порогом мелких
 * подписей новичок не видел вовсе — ставить добытчик было некуда. На мониторе это незаметно.
 */
describe('FactoryGrid показывает жилы на телефоне', () => {
  it('значок жилы не ждёт масштаба мелких подписей', () => {
    const file = fileURLToPath(new URL('../../components/game/FactoryGrid.tsx', import.meta.url));
    const gate = readFileSync(file, 'utf8').match(/const dep = grid\.deposits\?\.\[k\];\s*if \(([^)]*)\)/);
    expect(gate?.[1]).toBe('dep && showText');
  });
});
