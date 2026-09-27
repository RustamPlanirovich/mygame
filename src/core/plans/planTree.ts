/**
 * ДЕРЕВО ПУНКТОВ СПИСКА: ПОДПЛАНЫ (bigplan.md, пункт 37).
 *
 * Пункт-ресурс раскрывается в «что нужно», и клик по ресурсу оттуда добавляет ПОДПЛАН —
 * вложенный пункт под текущим («не знаю, где делается нефть → нажал → под пластиком появилась
 * нефть со своей расшифровкой»). Сервер хранит пункты плоско, со ссылкой parent_item_id;
 * здесь — сборка дерева и правила вложения, которые обязаны совпадать у клиента и сервера.
 *
 * Модуль ЧИСТЫЙ и не знает ни про стор, ни про API: работает с любым пунктом, у которого есть
 * id и ссылка на родителя. Тесты — planTree.test.ts.
 */

/**
 * Сколько уровней вложенности допускается под пунктом верхнего уровня: корень — глубина 0,
 * самый глубокий подплан — MAX_SUBPLAN_DEPTH. Типичная длинная цепочка «компьютер ← микросхема
 * ← полупроводники ← кремний ← песок» — это ровно четыре шага; глубже панель шириной 400px
 * превращается в лесенку, которую нельзя прочитать. Тот же предел проверяет server/plans.js.
 */
export const MAX_SUBPLAN_DEPTH = 4;

/** Минимум, который нужен дереву от пункта. */
export interface TreeItem {
  id: number;
  parentItemId: number | null;
  kind: string;
  refId: string | null;
}

export interface PlanTreeNode<T extends TreeItem> {
  item: T;
  /** 0 — пункт верхнего уровня. */
  depth: number;
  children: PlanTreeNode<T>[];
}

/**
 * Собрать дерево из плоского списка, сохранив порядок входа внутри каждого уровня (стор уже
 * отсортировал пункты: закреплённые сверху, дальше sort_order).
 *
 * Функция тотальна: пункт, чей родитель не найден (удалён в другой вкладке, пришёл
 * частичный ответ), становится корнем, а не пропадает — потерять строку, которую игрок писал
 * руками, хуже, чем показать её не на своём месте. Цикл в ссылках сервер создать не даёт
 * (родитель всегда существует раньше ребёнка, а PATCH родителя не меняет), но если он
 * всё-таки придёт в данных, его пункты тоже поднимаются в корень, а не зацикливают отрисовку.
 */
export function buildPlanTree<T extends TreeItem>(items: readonly T[]): PlanTreeNode<T>[] {
  const byId = new Map<number, T>();
  for (const item of items) byId.set(item.id, item);

  /** Доходит ли цепочка родителей до корня без цикла и без дыр. */
  const reachesRoot = (item: T): boolean => {
    const seen = new Set<number>([item.id]);
    let current = item;
    while (current.parentItemId !== null) {
      const parent = byId.get(current.parentItemId);
      if (!parent || seen.has(parent.id)) return false;
      seen.add(parent.id);
      current = parent;
    }
    return true;
  };

  const childrenOf = new Map<number, T[]>();
  const roots: T[] = [];
  for (const item of items) {
    const parentId = item.parentItemId;
    if (parentId === null || !byId.has(parentId) || !reachesRoot(item)) {
      roots.push(item);
      continue;
    }
    const list = childrenOf.get(parentId);
    if (list) list.push(item);
    else childrenOf.set(parentId, [item]);
  }

  const toNode = (item: T, depth: number): PlanTreeNode<T> => ({
    item,
    depth,
    children: (childrenOf.get(item.id) ?? []).map((child) => toNode(child, depth + 1)),
  });

  return roots.map((item) => toNode(item, 0));
}

/** Глубина пункта в дереве (0 — верхний уровень). Неизвестный пункт — тоже 0. */
export function itemDepth(items: readonly TreeItem[], itemId: number): number {
  const byId = new Map(items.map((item) => [item.id, item]));
  let depth = 0;
  let current = byId.get(itemId);
  const seen = new Set<number>();
  while (current && current.parentItemId !== null && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = byId.get(current.parentItemId);
    if (!parent) break;
    depth += 1;
    current = parent;
  }
  return depth;
}

/** Можно ли вложить подплан под этот пункт — не упёрлись ли в MAX_SUBPLAN_DEPTH. */
export function canNestUnder(items: readonly TreeItem[], parentId: number): boolean {
  return itemDepth(items, parentId) < MAX_SUBPLAN_DEPTH;
}

/**
 * Пункт-ресурс с этим id где угодно в списке.
 *
 * Дубль ищем по ВСЕМУ списку, а не только среди детей текущего пункта: сталь нужна и
 * нефтезаводу, и нефтяной вышке, и второй подплан «сталь» в соседней ветке — это та же
 * работа, записанная дважды, и отметка «сделано» в одной ветке не закрыла бы другую. Заодно
 * это обрывает циклы: клик по «стали» внутри подплана стали подсвечивает предка, а не
 * вкладывает сталь в сталь.
 */
export function findResourceItem<T extends TreeItem>(items: readonly T[], resource: string): T | null {
  return items.find((item) => item.kind === 'resource' && item.refId === resource) ?? null;
}

/** id пункта и всех его подпланов — то, что уходит из списка вместе с ним (ON DELETE CASCADE). */
export function collectSubtreeIds(items: readonly TreeItem[], rootId: number): Set<number> {
  const out = new Set<number>([rootId]);
  // Несколько проходов вместо рекурсии: порядок пунктов произвольный, а дерево неглубокое.
  let grew = true;
  while (grew) {
    grew = false;
    for (const item of items) {
      if (item.parentItemId !== null && out.has(item.parentItemId) && !out.has(item.id)) {
        out.add(item.id);
        grew = true;
      }
    }
  }
  return out;
}
