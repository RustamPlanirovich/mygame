import { describe, expect, it } from 'vitest';
import { EMPTY_QUEUE, STICKY_LEAD_MS, readKeys, readingMs, stepQueue, type QueueItem, type QueueState } from './noticeQueue';

const item = (key: string, over: Partial<QueueItem> = {}): QueueItem => ({ key, priority: 3, at: 0, showMs: 5_000, ...over });

/** Прогнать очередь шагами по четверти секунды: так её и двигает экран. */
function run(items: QueueItem[], ms: number, slots: number, from: QueueState = EMPTY_QUEUE, opts: { paused?: boolean; held?: string } = {}) {
  let state = stepQueue(from, items, { now: from.at || 1, slots, ...opts });
  const seen: string[][] = [[...state.visible]];
  for (let t = 250; t <= ms; t += 250) {
    state = stepQueue(state, items, { now: state.at + 250, slots, ...opts });
    seen.push([...state.visible]);
  }
  return { state, seen };
}

describe('очередь плашек', () => {
  it('срок идёт от показа: отказ, пришедший под сигналом, виден после него', () => {
    const signal = item('signal', { priority: 0, showMs: 15_000 });
    const refusal = item('refusal', { priority: 2, waitMs: 45_000 });
    const { seen, state } = run([signal, refusal], 21_000, 1);
    expect(seen[0]).toEqual(['signal']);
    expect(seen.filter((v) => v[0] === 'refusal')).toHaveLength(5_000 / 250);
    expect(state.visible).toEqual([]);
  });

  it('вытесненное важным доживает своё, а не начинает заново', () => {
    const news = item('news');
    const first = run([news], 3_000, 1).state;
    const attack = item('attack', { priority: 1, at: 1, showMs: 2_000 });
    const { seen } = run([news, attack], 6_000, 1, first);
    expect(seen[0]).toEqual(['attack']);
    expect(seen.filter((v) => v[0] === 'news')).toHaveLength(2_000 / 250);
  });

  it('не дождавшееся места уходит непоказанным и прочитанным не считается', () => {
    const { state } = run([item('long', { priority: 0, showMs: 60_000 }), item('late', { waitMs: 10_000 })], 12_000, 1);
    expect(state.done).toContain('late');
    expect(readKeys(state)).toEqual(['long']);
  });

  it('показанное хотя бы раз срок ожидания не выкидывает', () => {
    const late = item('late', { waitMs: 2_000 });
    const seenOnce = run([late], 1_500, 1).state;
    const { state } = run([late, item('top', { priority: 0, showMs: 8_000 })], 6_000, 1, seenOnce);
    expect(state.done).not.toContain('late');
    expect(state.waiting).toBe(1);
  });

  it('пока вкладку не видно, время стоит; прыжок часов не съедает срок', () => {
    const items = [item('a')];
    expect(run(items, 20_000, 1, EMPTY_QUEUE, { paused: true }).state.visible).toEqual(['a']);
    const shown = stepQueue(EMPTY_QUEUE, items, { now: 1, slots: 1 });
    expect(stepQueue(shown, items, { now: 600_001, slots: 1 }).visible).toEqual(['a']);
  });

  it('пока читают, срок не идёт', () => {
    expect(run([item('a')], 20_000, 1, EMPTY_QUEUE, { held: 'a' }).state.visible).toEqual(['a']);
  });

  it('пять одинаковых отказов — один последний', () => {
    const items = [1, 2, 3].map((n) => item(`r${n}`, { at: n, same: 'Построить нельзя' }));
    const { state } = run(items, 0, 3);
    expect(state.visible).toEqual(['r3']);
    expect(state.done).toEqual(['r1', 'r2']);
    // Новый отказ после показанного — снова виден, а прошлый не возвращается.
    const over = run(items, 6_000, 3, state).state;
    expect(over.visible).toEqual([]);
    expect(run([...items, item('r4', { at: 9, same: 'Построить нельзя' })], 0, 3, over).state.visible).toEqual(['r4']);
  });

  it('бессрочное висит, пока не закроют, но место тревоге уступает', () => {
    const answer = item('answer', { priority: 0, showMs: null });
    const noticed = run([answer], STICKY_LEAD_MS + 250, 1).state;
    expect(noticed.visible).toEqual(['answer']);
    const attack = item('attack', { priority: 1, at: 1, showMs: 3_000 });
    const { seen, state } = run([answer, attack], 5_000, 1, noticed);
    expect(seen[0]).toEqual(['attack']);
    expect(state.visible).toEqual(['answer']);
  });

  it('ушедшее из списка забывается, лишнее — счётчиком', () => {
    const { state } = run([item('a'), item('b', { at: 1 }), item('c', { at: 2 }), item('d', { at: 3 })], 0, 3);
    expect(state.visible).toEqual(['d', 'c', 'b']);
    expect(state.waiting).toBe(1);
    const after = stepQueue(state, [], { now: state.at + 250, slots: 3 });
    expect(after).toMatchObject({ visible: [], waiting: 0, done: [], shown: {} });
  });

  it('длинному тексту — больше времени, но не минуту', () => {
    expect(readingMs('Готово', 5_000)).toBe(5_000);
    expect(readingMs('я'.repeat(160), 5_000)).toBeGreaterThan(9_000);
    expect(readingMs('я'.repeat(2_000), 5_000)).toBe(14_000);
  });
});
