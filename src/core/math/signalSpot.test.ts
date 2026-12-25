import { describe, expect, it } from 'vitest';
import { signalSpot, type Footprint } from './signalSpot';

const size = { w: 1000, h: 700 };
const foot: Footprint = { left: 90, right: 90, up: 40, down: 140 };
/** Карточка цели: левый верхний угол. */
const goal = { left: 12, top: 12, right: 364, bottom: 300 };
/** Строка ИКАРа: низ слева. */
const icarus = { left: 12, top: 600, right: 340, bottom: 688 };
const GAP = 8;

const touches = (at: { x: number; y: number }, o: typeof goal) =>
  at.x + foot.right > o.left && at.x - foot.left < o.right && at.y + foot.down > o.top && at.y - foot.up < o.bottom;

describe('место кружка сигнала', () => {
  it('на свободном месте стоит там, где выпал', () => {
    expect(signalSpot({ x: 700, y: 300 }, size, foot, [goal, icarus], GAP)).toEqual({ x: 700, y: 300 });
  });

  it('подпись шире кружка — и она не ложится на карточку цели', () => {
    // Сам кружок (±40) мимо карточки, а подпись (±90) — на ней.
    const at = signalSpot({ x: 420, y: 100 }, size, foot, [goal], GAP);
    expect(touches(at, goal)).toBe(false);
    // Ближе всего — вправо, а не под карточку.
    expect(at).toEqual({ x: goal.right + GAP + foot.left, y: 100 });
  });

  it('снизу не накрывает строку ИКАРа', () => {
    const at = signalSpot({ x: 200, y: 520 }, size, foot, [goal, icarus], GAP);
    expect(touches(at, goal)).toBe(false);
    expect(touches(at, icarus)).toBe(false);
  });

  it('у края карты отступает внутрь целиком, с подписью', () => {
    expect(signalSpot({ x: 995, y: 699 }, size, foot, [], GAP)).toEqual({ x: 910, y: 560 });
  });

  it('обходит два препятствия сразу, а не прыгает из одного в другое', () => {
    const wall = { left: 372, top: 0, right: 600, bottom: 420 };
    const at = signalSpot({ x: 300, y: 200 }, size, foot, [goal, wall], GAP);
    expect(touches(at, goal)).toBe(false);
    expect(touches(at, wall)).toBe(false);
  });

  it('свободного места нет — остаётся у своей точки, а не пропадает', () => {
    const all = { left: 0, top: 0, right: 1000, bottom: 700 };
    expect(signalSpot({ x: 500, y: 300 }, size, foot, [all], GAP)).toEqual({ x: 500, y: 300 });
  });

  it('щель ровно по кружку: с полем не влезает — встаёт впритык', () => {
    const small: Footprint = { left: 30, right: 30, up: 30, down: 30 };
    const top = { left: 0, top: 0, right: 1000, bottom: 300 };
    const bottom = { left: 0, top: 365, right: 1000, bottom: 700 };
    const at = signalSpot({ x: 500, y: 200 }, size, small, [top, bottom], GAP);
    expect(at.x).toBe(500);
    expect(at.y).toBeGreaterThanOrEqual(330);
    expect(at.y).toBeLessThanOrEqual(335);
  });

  it('щели не хватает — перекрывает меньше всего, а не то, на что выпал', () => {
    const small: Footprint = { left: 30, right: 30, up: 30, down: 30 };
    const top = { left: 0, top: 0, right: 1000, bottom: 300 };
    const bottom = { left: 0, top: 350, right: 1000, bottom: 700 };
    const at = signalSpot({ x: 500, y: 200 }, size, small, [top, bottom], GAP);
    expect(at.x).toBe(500);
    // Щель в 50, кружок в 60: заходит на соседа на 10, а не лежит на нём целиком.
    expect(at.y).toBeGreaterThanOrEqual(320);
    expect(at.y).toBeLessThanOrEqual(330);
  });

  it('пустые плашки не мешают', () => {
    expect(signalSpot({ x: 500, y: 300 }, size, foot, [{ left: 400, top: 200, right: 400, bottom: 400 }], GAP)).toEqual({ x: 500, y: 300 });
  });
});
