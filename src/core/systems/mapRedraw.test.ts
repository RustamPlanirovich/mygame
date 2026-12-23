import { describe, expect, it, vi } from 'vitest';
import { DRAW_MARGIN, visibleCells } from '../math/mapWindow';
import { createMapRedraw, type MapFrame, type MapRedraw, type MapSignatures } from './mapRedraw';

const FRAME_MS = 1000 / 60;

/** Карта без pixi: считает, сколько раз пришлось рисовать. */
function setup(signatures: () => MapSignatures = () => ({ deposits: '', bars: '' })) {
  const redraw = createMapRedraw(() => 250);
  const read = vi.fn(signatures);
  const drawn = { scene: 0, bars: 0 };
  const frame: MapFrame = {
    now: 0,
    cam: { x: -4000, y: -4000, zoom: 1 },
    viewport: { w: 1440, h: 900 },
    field: { w: 200, h: 200 },
    textures: 0,
  };
  const step = (patch: Partial<MapFrame> = {}): MapRedraw => {
    Object.assign(frame, patch, { now: frame.now + FRAME_MS });
    const what = redraw.next(frame, read);
    if (what) drawn[what]++;
    if (what === 'scene') {
      redraw.sceneDrawn(frame, visibleCells(frame.cam, frame.viewport, frame.field, DRAW_MARGIN), signatures());
    }
    return what;
  };
  return { redraw, step, drawn, read, frame };
}

describe('когда перерисовывать карту', () => {
  it('в покое — один раз при входе, и подпись сверяется 4 раза в секунду, а не каждый кадр', () => {
    const { step, drawn, read } = setup();
    for (let i = 0; i < 600; i++) step();
    expect(drawn).toEqual({ scene: 1, bars: 0 });
    expect(read.mock.calls.length).toBeGreaterThan(30);
    expect(read.mock.calls.length).toBeLessThanOrEqual(40);
  });

  it('постройка видна в ближайшем кадре', () => {
    const { step, redraw } = setup();
    step();
    expect(step()).toBeNull();
    redraw.invalidate();
    expect(step()).toBe('scene');
    expect(step()).toBeNull();
  });

  it('мигающая полоса перерисовывает только полосы и не чаще предела', () => {
    let n = 0;
    const { step, drawn } = setup(() => ({ deposits: '', bars: String(n++) }));
    for (let i = 0; i < 60; i++) step();
    expect(drawn.scene).toBe(1);
    expect(drawn.bars).toBeGreaterThanOrEqual(3);
    expect(drawn.bars).toBeLessThanOrEqual(4);
  });

  it('жила кончилась — рисуется вся сцена, один раз', () => {
    let deposits = '+';
    const { step, drawn } = setup(() => ({ deposits, bars: '' }));
    step();
    deposits = 'x';
    for (let i = 0; i < 60; i++) step();
    expect(drawn.scene).toBe(2);
  });

  it('камера вышла за нарисованное — новая сцена в том же кадре, внутри запаса — ничего', () => {
    const { step, frame } = setup();
    step();
    expect(step({ cam: { ...frame.cam, x: frame.cam.x - 100 } })).toBeNull();
    expect(step({ cam: { ...frame.cam, x: frame.cam.x - 600 } })).toBe('scene');
    expect(step()).toBeNull();
  });

  it('отдаление колесом: на каждом кадре видимое уже нарисовано, а рисовать приходится не каждый кадр', () => {
    const { step, frame, drawn } = setup();
    step({ cam: { x: -20000, y: -20000, zoom: 4 } });
    let frames = 0;
    for (let zoom = 4; zoom > 0.3; zoom *= 0.92) {
      // Точка под центром экрана стоит на месте, как в onWheel.
      const k = zoom / frame.cam.zoom;
      step({ cam: { x: 720 - (720 - frame.cam.x) * k, y: 450 - (450 - frame.cam.y) * k, zoom } });
      frames++;
    }
    expect(drawn.scene).toBeLessThan(frames * 0.6);
  });

  it('ступень масштаба, размер окна и догрузившаяся картинка — повод для сцены', () => {
    const { step, frame } = setup();
    // Масштаб едва сдвинулся: видимые клетки те же, сцену требует именно порог подробностей 0,7.
    step({ cam: { ...frame.cam, zoom: 0.72 } });
    expect(step({ cam: { ...frame.cam, zoom: 0.71 } })).toBeNull();
    expect(step({ cam: { ...frame.cam, zoom: 0.695 } })).toBe('scene');
    expect(step({ viewport: { w: 3400, h: 2400 } })).toBe('scene');
    expect(step({ textures: 1 })).toBe('scene');
    expect(step()).toBeNull();
  });
});
