import { describe, expect, it } from 'vitest';
import {
  FLOW_WINDOW_MS,
  createFlowWindow,
  flowEdges,
  flowWidth,
  isInputStarved,
  pickFlows,
  recordTransports,
  type FlowEdge,
} from './flowMap';

const ore = (amount: number) => ({ from: { x: 1, y: 1 }, to: { x: 2, y: 1 }, resource: 'ore', amount });

describe('скользящее окно потоков', () => {
  it('рывки перевозок складываются в ровный объём в секунду', () => {
    const w = createFlowWindow();
    // Три перевозки по 3 единицы за три секунды — это 3 ед./с, а не мигающая стрелка.
    recordTransports(w, [ore(3)], 1000);
    recordTransports(w, [ore(3)], 2000);
    recordTransports(w, [ore(3)], 3000);
    const [edge] = flowEdges(w, 3500);
    expect(edge.perSecond).toBeCloseTo(9 / (FLOW_WINDOW_MS / 1000));
  });

  it('старые отсчёты выпадают, и ребро без них исчезает', () => {
    const w = createFlowWindow();
    recordTransports(w, [ore(5)], 1000);
    expect(flowEdges(w, 1000 + FLOW_WINDOW_MS - 1)).toHaveLength(1);
    expect(flowEdges(w, 1000 + FLOW_WINDOW_MS + 1)).toHaveLength(0);
    // Снесённое здание не оставляет стрелки и в следующий раз.
    expect(w.size).toBe(0);
  });

  it('разные ресурсы по одному маршруту — разные рёбра; перевозка в себя — не ребро', () => {
    const w = createFlowWindow();
    recordTransports(
      w,
      [ore(1), { ...ore(1), resource: 'ice' }, { from: { x: 3, y: 3 }, to: { x: 3, y: 3 }, resource: 'ore', amount: 1 }],
      1000,
    );
    expect(flowEdges(w, 1500).map((e) => e.resource).sort()).toEqual(['ice', 'ore']);
  });

  it('мусор в объёме не ломает окно', () => {
    const w = createFlowWindow();
    recordTransports(w, [ore(Number.NaN), { ...ore(0) }, { ...ore(-1) }, { ...ore(2), amount: '2' }], 1000);
    const edges = flowEdges(w, 1500);
    expect(edges).toHaveLength(1);
    expect(edges[0].perSecond).toBeGreaterThan(0);
  });
});

describe('вид стрелки', () => {
  it('толщина растёт с объёмом, но логарифмом и с потолком', () => {
    expect(flowWidth(0)).toBe(0);
    expect(flowWidth(1)).toBeLessThan(flowWidth(10));
    expect(flowWidth(1e9)).toBe(6);
  });

  it('дефицит — меньше секунды работы в буфере, и только у того, кому ресурс нужен', () => {
    expect(isInputStarved(0.5, 1)).toBe(true);
    expect(isInputStarved(1, 1)).toBe(false);
    expect(isInputStarved(0, 0)).toBe(false);
  });
});

describe('какие стрелки рисовать', () => {
  const center = (x: number, y: number) => ({ px: x * 10, py: y * 10 });
  const edge = (x: number, perSecond: number): FlowEdge => ({
    fromKey: `${x},0`,
    toKey: `${x},1`,
    from: { x, y: 0 },
    to: { x, y: 1 },
    resource: 'ore',
    perSecond,
  });
  const screen = { left: 0, top: 0, right: 100, bottom: 100 };

  it('тысяча перевозок при пределе в тысячу видна целиком', () => {
    const all = Array.from({ length: 1000 }, (_, i) => edge(i % 10, 1));
    expect(pickFlows(all, center, screen, 1000)).toEqual({ shown: all, hidden: 0 });
  });

  it('за экраном не рисуется и в «не поместилось» не считается', () => {
    const { shown, hidden } = pickFlows([edge(5, 1), edge(50, 9)], center, screen, 1);
    expect(shown.map((e) => e.from.x)).toEqual([5]);
    expect(hidden).toBe(0);
  });

  it('стрелка через весь экран видна, хотя оба её конца за краем', () => {
    const through: FlowEdge = { ...edge(0, 1), from: { x: -5, y: 5 }, to: { x: 50, y: 5 } };
    expect(pickFlows([through], center, screen, 5).shown).toHaveLength(1);
  });

  it('не поместились — остаются самые крупные, и сказано, сколько скрыто', () => {
    const { shown, hidden } = pickFlows([edge(1, 1), edge(2, 7), edge(3, 3), edge(4, 5)], center, screen, 2);
    expect(shown.map((e) => e.perSecond)).toEqual([7, 5]);
    expect(hidden).toBe(2);
  });
});
