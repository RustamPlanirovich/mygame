import { describe, expect, it } from 'vitest';
import { createMapFrameGate, type MapView } from './mapFrameGate';

/** Экран с частотой `hz`: каждый кадр зовёт `before`, считает выведенные кадры карты. */
function run(hz: number, seconds: number, maxFps: number, before: (i: number, map: Screen) => void = () => {}) {
  const map: Screen = {
    gate: createMapFrameGate(),
    view: { x: 0, y: 0, zoom: 1, w: 800, h: 600, density: 1 },
  };
  let shown = 0;
  for (let i = 0; i < hz * seconds; i++) {
    before(i, map);
    if (map.gate.take((i * 1000) / hz, map.view, maxFps)) shown++;
  }
  return shown;
}
interface Screen {
  gate: ReturnType<typeof createMapFrameGate>;
  view: MapView;
}

describe('когда выводить кадр карты', () => {
  it('в покое — раз в секунду, а не 60', () => {
    expect(run(60, 10, 60)).toBe(10);
  });

  it('сцена меняется или камера едет — на каждом кадре обычного экрана', () => {
    expect(run(60, 5, 60, (_, map) => map.gate.sceneChanged())).toBe(300);
    expect(run(60, 5, 60, (_, map) => void map.view.x++)).toBe(300);
    expect(run(60, 5, 60, (_, map) => void (map.view.zoom *= 1.001))).toBe(300);
  });

  it('настройка игрока ограничивает частоту', () => {
    expect(run(60, 5, 30, (_, map) => void map.view.x++)).toBe(150);
    expect(run(120, 5, 60, (_, map) => void map.view.x++)).toBe(300);
    expect(run(120, 5, 120, (_, map) => void map.view.x++)).toBe(600);
  });

  it('изменение, попавшее под ограничение, не теряется, а выходит следующим кадром', () => {
    const gate = createMapFrameGate();
    const view = { x: 0, y: 0, zoom: 1, w: 800, h: 600, density: 1 };
    expect(gate.take(0, view, 30)).toBe(true);
    gate.sceneChanged();
    expect(gate.take(16, view, 30)).toBe(false);
    expect(gate.take(33, view, 30)).toBe(true);
    expect(gate.take(66, view, 30)).toBe(false);
  });

  it('новый размер выводится сразу, даже поверх ограничения', () => {
    const gate = createMapFrameGate();
    const view = { x: 0, y: 0, zoom: 1, w: 800, h: 600, density: 1 };
    gate.take(0, view, 30);
    expect(gate.take(5, { ...view, w: 801 }, 30)).toBe(true);
    expect(gate.take(10, { ...view, w: 801, density: 2 }, 30)).toBe(true);
    expect(gate.take(15, { ...view, w: 801, density: 2 }, 30)).toBe(false);
  });
});
