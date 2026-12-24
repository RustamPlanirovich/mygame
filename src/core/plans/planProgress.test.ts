import { describe, expect, it } from 'vitest';
import { isItemDone, nextPlanItem, planProgress, type ProgressItem } from './planProgress';

const item = (id: number, over: Partial<ProgressItem> = {}): ProgressItem => ({
  id, kind: 'building', refId: `b${id}`, targetCount: null, done: false, parentItemId: null, ...over,
});
const built = (counts: Record<string, number>) => (id: string) => counts[id] ?? 0;

describe('сделанное в списке производства (bigplan 73)', () => {
  it('стоящее здание отмечено само, а с числом — когда поставлены все', () => {
    expect(isItemDone(item(1), built({}))).toBe(false);
    expect(isItemDone(item(1), built({ b1: 1 }))).toBe(true);
    const four = item(1, { targetCount: 4 });
    expect(isItemDone(four, built({ b1: 3 }))).toBe(false);
    expect(isItemDone(four, built({ b1: 4 }))).toBe(true);
  });

  it('ресурс и заметку отмечает только игрок', () => {
    expect(isItemDone(item(1, { kind: 'resource', refId: 'b1', targetCount: 1 }), built({ b1: 9 }))).toBe(false);
    expect(isItemDone(item(1, { kind: 'note', refId: null, done: true }), built({}))).toBe(true);
  });

  it('перезапуск снёс базу — список снова зовёт строить', () => {
    const items = [item(1), item(2)];
    expect(planProgress(items, built({ b1: 1, b2: 1 }))).toEqual({ done: 2, total: 2 });
    expect(planProgress(items, built({}))).toEqual({ done: 0, total: 2 });
  });

  it('дальше — первый несделанный, но сначала то, чего ему не хватает', () => {
    const items = [item(1), item(2), item(3, { parentItemId: 2, kind: 'resource' }), item(4, { parentItemId: 3 })];
    expect(nextPlanItem(items, built({}))?.id).toBe(1);
    expect(nextPlanItem(items, built({ b1: 1 }))?.id).toBe(4);
    expect(nextPlanItem(items, built({ b1: 1, b4: 1 }))?.id).toBe(3);
    // Пункт сделан — его подпланы больше не нужны.
    expect(nextPlanItem(items, built({ b1: 1, b2: 1 }))).toBeNull();
    expect(nextPlanItem([], built({}))).toBeNull();
  });
});
