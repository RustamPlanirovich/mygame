/** Списки производства: отказ одной правки не трогает соседние (аудит 12.2026, п. 191). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanItem, ProductionPlan } from '../utils/plansApi';

const api = vi.hoisted(() => ({
  fetchPlans: vi.fn(),
  updatePlan: vi.fn(),
  updatePlanItem: vi.fn(),
  deletePlanItem: vi.fn(),
}));
vi.mock('../utils/plansApi', async (original) => ({ ...(await original<object>()), ...api }));

import { usePlansStore } from './plansStore';

const item = (id: number, patch: Partial<PlanItem> = {}): PlanItem => ({
  id, kind: 'note', refId: null, text: `п${id}`, targetCount: null, done: false, doneAt: null,
  pinned: false, sortOrder: id, parentItemId: null, ...patch,
});
const plan = (id: number, items: PlanItem[] = []): ProductionPlan => ({
  id, slotId: 1, title: `список ${id}`, goalKind: null, goalRef: null, pinned: false,
  archived: false, sortOrder: id, items,
});
const store = () => usePlansStore.getState();
const doneIds = () => store().plans.flatMap((p) => p.items).filter((i) => i.done).map((i) => i.id);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(async () => {
  vi.resetAllMocks();
  store().reset();
  api.fetchPlans.mockResolvedValue({ ok: true, data: [plan(1, [item(1), item(2), item(3)]), plan(2)] });
  await store().load(1);
});

describe('отказ сервера', () => {
  it('отмена одной галочки не снимает соседнюю, поставленную позже', async () => {
    const first = deferred<{ ok: boolean; error?: string }>();
    api.updatePlanItem.mockImplementation((id: number) =>
      id === 1 ? first.promise : Promise.resolve({ ok: true, data: item(2, { done: true, doneAt: 'x' }) }));
    const failing = store().patchItem(1, 1, { done: true });
    await store().patchItem(1, 2, { done: true });
    first.resolve({ ok: false, error: 'CONNECTION_ERROR' });
    await failing;
    expect(doneIds()).toEqual([2]);
    expect(store().error).toBe('Нет связи с сервером');
  });

  it('неудавшееся переименование не отменяет архив соседнего списка', async () => {
    const rename = deferred<{ ok: boolean; error?: string }>();
    api.updatePlan.mockImplementation((id: number) => (id === 1 ? rename.promise : Promise.resolve({ ok: true })));
    const failing = store().rename(1, 'новое');
    await store().setPlanArchived(2, true);
    rename.resolve({ ok: false, error: 'INTERNAL' });
    await failing;
    expect(store().plans.map((p) => [p.title, p.archived])).toEqual([['список 1', false], ['список 2', true]]);
  });

  it('пункт, удалённый в другой вкладке, исчезает, а не возвращается снятым', async () => {
    api.updatePlanItem.mockResolvedValue({ ok: false, error: 'ITEM_NOT_FOUND' });
    await store().patchItem(1, 1, { done: true });
    expect(store().plans[0].items.map((i) => i.id)).toEqual([2, 3]);
  });

  it('неудавшееся удаление возвращает пункт на место и не теряет соседних правок', async () => {
    const removal = deferred<{ ok: boolean; error?: string }>();
    api.deletePlanItem.mockReturnValue(removal.promise);
    api.updatePlanItem.mockResolvedValue({ ok: true, data: item(3, { done: true, doneAt: 'x' }) });
    const failing = store().removeItem(1, 2);
    await store().patchItem(1, 3, { done: true });
    removal.resolve({ ok: false, error: 'INTERNAL' });
    await failing;
    expect(store().plans[0].items.map((i) => i.id)).toEqual([1, 2, 3]);
    expect(doneIds()).toEqual([3]);
  });
});

describe('загрузка', () => {
  it('принудительная загрузка показывает правки из другой вкладки', async () => {
    api.fetchPlans.mockResolvedValue({ ok: true, data: [plan(7)] });
    await store().load(1);
    expect(store().plans).toHaveLength(2);
    await store().load(1, true);
    expect(store().plans.map((p) => p.id)).toEqual([7]);
  });

  it('ответ, начатый до правки игрока, её не затирает', async () => {
    const slow = deferred<{ ok: boolean; data: ProductionPlan[] }>();
    api.fetchPlans.mockReturnValue(slow.promise);
    api.updatePlanItem.mockResolvedValue({ ok: true, data: item(1, { done: true, doneAt: 'x' }) });
    const loading = store().load(1, true);
    await store().patchItem(1, 1, { done: true });
    slow.resolve({ ok: true, data: [plan(1, [item(1)])] });
    await loading;
    expect(doneIds()).toEqual([1]);
    expect(store().loading).toBe(false);
  });

  it('при смене слота прежние списки не показываются', () => {
    api.fetchPlans.mockReturnValue(new Promise(() => {}));
    void store().load(2);
    expect(store().plans).toEqual([]);
    expect(store().loaded).toBe(false);
  });
});
