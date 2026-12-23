/**
 * СПИСКИ ПРОИЗВОДСТВА: клиентский стор (bigplan.md, пункт 37).
 *
 * Данные живут на сервере (server/plans.js), здесь — кэш на время сессии плюс оптимистичные
 * правки. Оптимистичность здесь не украшательство: отметить «построил» игрок успевает быстрее,
 * чем идёт круг до сервера, и галочка, которая появляется через 200 мс, читается как «не нажалось».
 * Поэтому UI обновляется сразу, а при отказе сервера правка откатывается и показывается ошибка.
 *
 * Отдельный стор, а не секция gameStore: это не игровое состояние. gameStore пересобирается
 * тиком 20 раз в секунду и целиком уходит в сейв с оптимистичной блокировкой ревизии —
 * заметкам там не место (см. комментарий в server/plans.js).
 */

import { create, type StoreApi } from 'zustand';
import {
  addPlanItems,
  createPlan,
  deletePlan,
  deletePlanItem,
  fetchPlans,
  humanizePlansError,
  updatePlan,
  updatePlanItem,
  type PlanItem,
  type PlanItemDraft,
  type PlanItemPatch,
  type ProductionPlan,
} from '../utils/plansApi';
import { collectSubtreeIds } from '../core/plans/planTree';

interface PlansState {
  plans: ProductionPlan[];
  loading: boolean;
  /** Загружали ли планы хотя бы раз — пустой список и «ещё не грузили» выглядят по-разному. */
  loaded: boolean;
  error: string | null;
  /** Слот, для которого загружен кэш: после переключения слота показывать прежние планы нельзя. */
  slotId: number | null;

  load: (slotId: number | null, force?: boolean) => Promise<void>;
  create: (input: {
    title: string;
    goalKind?: 'building' | 'resource' | null;
    goalRef?: string | null;
  }) => Promise<number | null>;
  rename: (planId: number, title: string) => Promise<void>;
  setPlanPinned: (planId: number, pinned: boolean) => Promise<void>;
  setPlanArchived: (planId: number, archived: boolean) => Promise<void>;
  remove: (planId: number) => Promise<void>;

  /**
   * Созданные пункты (с серверными id) или null при отказе. Пункты, а не boolean: вызывающему
   * подплана нужно знать id нового пункта, чтобы подсветить его в дереве.
   */
  addItems: (planId: number, drafts: PlanItemDraft[]) => Promise<PlanItem[] | null>;
  patchItem: (planId: number, itemId: number, patch: PlanItemPatch) => Promise<void>;
  removeItem: (planId: number, itemId: number) => Promise<void>;

  clearError: () => void;
  reset: () => void;
}

/**
 * Незакрытые пункты в порядке отображения: закреплённые сверху, затем по sort_order.
 * Сервер отдаёт уже в этом порядке, но после оптимистичной правки pinned порядок надо
 * восстановить локально — иначе пункт «прыгает» на место только после перезагрузки панели.
 */
function sortItems(items: PlanItem[]): PlanItem[] {
  return items
    .slice()
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sortOrder - b.sortOrder || a.id - b.id);
}

function sortPlans(plans: ProductionPlan[]): ProductionPlan[] {
  return plans
    .slice()
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sortOrder - b.sortOrder || a.id - b.id);
}

/** Заменить один план в списке, не задевая остальные. */
function replacePlan(
  plans: ProductionPlan[],
  planId: number,
  update: (plan: ProductionPlan) => ProductionPlan,
): ProductionPlan[] {
  return plans.map((plan) => (plan.id === planId ? update(plan) : plan));
}

/**
 * Отмена ОДНОЙ неудавшейся правки. Возвращать весь снимок списков, снятый до неё, нельзя
 * (аудит 12.2026, п. 191): пока сервер отвечал, игрок успевал отметить соседний пункт, и отказ
 * первой правки стирал вторую — на экране, но не на сервере. Возвращаем только те поля, что
 * меняла эта правка, и только если их не поменяли ещё раз.
 */
function undoFields<T extends object>(current: T, before: T, applied: Partial<T>): T {
  const next = { ...current };
  for (const key of Object.keys(applied) as (keyof T)[]) {
    if (Object.is(current[key], applied[key])) next[key] = before[key];
  }
  return next;
}

/** Правок с начала сессии: ответ на загрузку, начатую до правки, старше неё. */
let editCount = 0;

/*
 * Запрос в полёте: панель монтируется при открытии, а App грузит планы при входе — без дедупа
 * получались два одинаковых GET на каждое открытие игры.
 */
let inflight: Promise<void> | null = null;

type PlanFields = { title?: string; pinned?: boolean; archived?: boolean };

/** Правка полей списка: сразу на экран, при отказе назад — только её собственные поля. */
async function patchPlan(
  set: StoreApi<PlansState>['setState'],
  get: StoreApi<PlansState>['getState'],
  planId: number,
  patch: PlanFields,
): Promise<void> {
  const before = get().plans.find((plan) => plan.id === planId);
  if (!before) return;
  editCount += 1;
  set((state) => ({
    plans: sortPlans(replacePlan(state.plans, planId, (plan) => ({ ...plan, ...patch }))),
    error: null,
  }));

  const result = await updatePlan(planId, patch);
  if (result.ok) return;
  set((state) => ({
    plans: result.error === 'PLAN_NOT_FOUND'
      ? state.plans.filter((plan) => plan.id !== planId)
      : sortPlans(replacePlan(state.plans, planId, (plan) => undoFields(plan, before, patch))),
    error: humanizePlansError(result.error),
  }));
}

export const usePlansStore = create<PlansState>((set, get) => ({
  plans: [],
  loading: false,
  loaded: false,
  error: null,
  slotId: null,

  load: async (slotId, force = false) => {
    const state = get();
    if (inflight && state.slotId === slotId) return inflight;
    if (!force && state.loaded && state.slotId === slotId) return;

    // Другой слот — другие списки: до ответа сервера показывать прежние нельзя.
    const sameSlot = state.slotId === slotId;
    set({ loading: true, error: null, slotId, ...(sameSlot ? {} : { plans: [], loaded: false }) });
    const refreshing = sameSlot && state.loaded;
    const editsBefore = editCount;
    const promise = fetchPlans(slotId).then((result) => {
      // Пока шёл запрос, слот могли переключить — тогда ответ уже неактуален.
      if (get().slotId !== slotId) return;
      // Обновление начато до правки игрока: в ответе её ещё нет, и галочка погасла бы.
      if (result.ok && refreshing && editCount !== editsBefore) {
        set({ loading: false });
        return;
      }
      if (!result.ok) {
        set({ loading: false, error: humanizePlansError(result.error) });
        return;
      }
      set({
        plans: sortPlans(result.data ?? []).map((plan) => ({ ...plan, items: sortItems(plan.items) })),
        loading: false,
        loaded: true,
      });
    });

    const tracked: Promise<void> = promise.finally(() => {
      // Запрос прежнего слота не должен снимать отметку с запроса нового.
      if (inflight === tracked) inflight = null;
    });
    inflight = tracked;
    return tracked;
  },

  create: async ({ title, goalKind = null, goalRef = null }) => {
    const result = await createPlan({ title, slotId: get().slotId, goalKind, goalRef });
    if (!result.ok || !result.data) {
      set({ error: humanizePlansError(result.error) });
      return null;
    }
    editCount += 1;
    // Ответ сервера, а не локальная сборка: id и sort_order знает только он.
    set((state) => ({
      plans: sortPlans([...state.plans, { ...result.data!, items: [] }]),
      error: null,
      loaded: true,
    }));
    return result.data.id;
  },

  rename: (planId, title) => patchPlan(set, get, planId, { title }),
  setPlanPinned: (planId, pinned) => patchPlan(set, get, planId, { pinned }),
  setPlanArchived: (planId, archived) => patchPlan(set, get, planId, { archived }),

  remove: async (planId) => {
    const before = get().plans.find((plan) => plan.id === planId);
    editCount += 1;
    set({ plans: get().plans.filter((plan) => plan.id !== planId), error: null });

    const result = await deletePlan(planId);
    // 404 значит «уже удалён» — откатывать нечего, список и так верен.
    if (!result.ok && result.error !== 'PLAN_NOT_FOUND') {
      set((state) => ({
        plans: before && !state.plans.some((plan) => plan.id === planId)
          ? sortPlans([...state.plans, before])
          : state.plans,
        error: humanizePlansError(result.error),
      }));
    }
  },

  addItems: async (planId, drafts) => {
    if (drafts.length === 0) return null;

    /*
     * Пункты добавляем ПО ОТВЕТУ сервера, без оптимистичного черновика: у нового пункта есть
     * серверные id и sort_order, а без id его нельзя ни отметить, ни удалить — то есть
     * «мгновенный» пункт был бы мёртвым до ответа. Запрос один, задержка одна.
     */
    const result = await addPlanItems(planId, drafts);
    if (!result.ok || !result.data) {
      set({ error: humanizePlansError(result.error) });
      return null;
    }

    const created = result.data;
    editCount += 1;
    set((state) => ({
      plans: replacePlan(state.plans, planId, (plan) => ({
        ...plan,
        items: sortItems([...plan.items, ...created]),
      })),
      error: null,
    }));
    return created;
  },

  patchItem: async (planId, itemId, patch) => {
    const before = get().plans.find((plan) => plan.id === planId)?.items.find((item) => item.id === itemId);
    if (!before) return;
    // doneAt ставит сервер; локально показываем «сейчас», чтобы подпись не пустовала.
    const applied: Partial<PlanItem> = patch.done === undefined
      ? patch
      : { ...patch, doneAt: patch.done ? new Date().toISOString() : null };
    const updateItems = (update: (items: PlanItem[]) => PlanItem[], error: string | null) =>
      set((state) => ({
        plans: replacePlan(state.plans, planId, (plan) => ({ ...plan, items: sortItems(update(plan.items)) })),
        error,
      }));

    editCount += 1;
    updateItems((items) => items.map((item) => (item.id === itemId ? { ...item, ...applied } : item)), null);

    const result = await updatePlanItem(itemId, patch);
    if (!result.ok) {
      const error = humanizePlansError(result.error);
      // Удалён в другой вкладке: вернуть галочку некуда — убираем пункт вместе с подпланами.
      if (result.error === 'ITEM_NOT_FOUND') {
        updateItems((items) => {
          const gone = collectSubtreeIds(items, itemId);
          return items.filter((item) => !gone.has(item.id));
        }, error);
      } else {
        updateItems(
          (items) => items.map((item) => (item.id === itemId ? undoFields(item, before, applied) : item)),
          error,
        );
      }
      return;
    }
    // Ответ сервера — источник правды по done_at и обрезке текста.
    const saved = result.data;
    if (!saved) return;
    set((state) => ({
      plans: replacePlan(state.plans, planId, (plan) => ({
        ...plan,
        items: sortItems(plan.items.map((item) => (item.id === itemId ? saved : item))),
      })),
    }));
  },

  removeItem: async (planId, itemId) => {
    let removedItems: PlanItem[] = [];
    editCount += 1;
    set({
      plans: replacePlan(get().plans, planId, (plan) => {
        /*
         * Вместе с подпланами: сервер удалит их каскадом (ON DELETE CASCADE по parent_item_id),
         * и если убрать локально только сам пункт, его дети до перезагрузки висели бы в корне
         * списка — а отметка или удаление любого из них отвечали бы «пункт уже удалён».
         */
        const removed = collectSubtreeIds(plan.items, itemId);
        removedItems = plan.items.filter((item) => removed.has(item.id));
        return { ...plan, items: plan.items.filter((item) => !removed.has(item.id)) };
      }),
      error: null,
    });

    const result = await deletePlanItem(itemId);
    if (!result.ok && result.error !== 'ITEM_NOT_FOUND') {
      set((state) => ({
        plans: replacePlan(state.plans, planId, (plan) => {
          const present = new Set(plan.items.map((item) => item.id));
          return { ...plan, items: sortItems([...plan.items, ...removedItems.filter((item) => !present.has(item.id))]) };
        }),
        error: humanizePlansError(result.error),
      }));
    }
  },

  clearError: () => set((state) => (state.error === null ? state : { error: null })),

  /** Выход из аккаунта и смена слота: чужие планы показывать нельзя. */
  reset: () => set({ plans: [], loaded: false, loading: false, error: null, slotId: null }),
}));

/** Активные (не архивные) списки. */
export function selectActivePlans(state: PlansState): ProductionPlan[] {
  return state.plans.filter((plan) => !plan.archived);
}

/**
 * Счётчик для кнопки в быстрой панели: сколько ЗАКРЕПЛЁННЫХ пунктов ещё не сделано.
 * Именно закреплённых — иначе бейдж горел бы всегда и перестал что-либо значить.
 */
export function selectPinnedOpenCount(state: PlansState): number {
  let count = 0;
  for (const plan of state.plans) {
    if (plan.archived) continue;
    for (const item of plan.items) {
      if (item.pinned && !item.done) count += 1;
    }
  }
  return count;
}

/** Сделано / всего по одному списку — для прогресс-полоски в заголовке. */
export function planProgress(plan: ProductionPlan): { done: number; total: number } {
  let done = 0;
  for (const item of plan.items) {
    if (item.done) done += 1;
  }
  return { done, total: plan.items.length };
}
