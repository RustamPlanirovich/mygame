/**
 * СДЕЛАННОЕ В СПИСКЕ ПРОИЗВОДСТВА (bigplan 73).
 *
 * Здание из списка уже стоит, а пункт оставался пустым, пока игрок не вернётся поставить галочку. Теперь
 * стоящее считается сделанным само. На сервер это не пишется намеренно: после перезапуска базы здания нет, и
 * тот же список снова зовёт его построить.
 *
 * Ресурсы отмечает только игрок: запас растёт и тает, и галочка мигала бы вместе с ним.
 */

import { buildPlanTree, type PlanTreeNode, type TreeItem } from './planTree';

export interface ProgressItem extends TreeItem {
  kind: 'building' | 'resource' | 'note';
  refId: string | null;
  targetCount: number | null;
  done: boolean;
}

/** Сколько таких зданий стоит на базе. */
export type BuiltCount = (buildingId: string) => number;

/** Здание поставлено столько раз, сколько просил список; без числа — хотя бы раз. */
export const isBuilt = (item: ProgressItem, built: BuiltCount): boolean =>
  item.kind === 'building' && item.refId !== null && built(item.refId) >= Math.max(1, item.targetCount ?? 1);

export const isItemDone = (item: ProgressItem, built: BuiltCount): boolean => item.done || isBuilt(item, built);

/** Сделано / всего. */
export function planProgress(items: readonly ProgressItem[], built: BuiltCount): { done: number; total: number } {
  return { done: items.filter((item) => isItemDone(item, built)).length, total: items.length };
}

/**
 * Что делать дальше: первый несделанный пункт, но сначала — его подпланы: они и есть то, чего ему не хватает.
 * Подпланы сделанного пункта пропускаем: он в них больше не нуждается.
 */
export function nextPlanItem<T extends ProgressItem>(items: readonly T[], built: BuiltCount): T | null {
  const find = (nodes: PlanTreeNode<T>[]): T | null => {
    for (const { item, children } of nodes) {
      if (isItemDone(item, built)) continue;
      return find(children) ?? item;
    }
    return null;
  };
  return find(buildPlanTree(items));
}
