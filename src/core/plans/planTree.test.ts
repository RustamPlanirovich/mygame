/**
 * Дерево подпланов списка производства (bigplan.md, пункт 37).
 *
 * Главное — тотальность: сервер хранит пункты плоско со ссылкой на родителя, и любая дыра в
 * данных (родитель удалён в другой вкладке, частичный ответ) не должна прятать строку, которую
 * игрок писал руками. И дубль: второй клик по тому же ресурсу обязан найти уже добавленный
 * пункт, иначе в списке копятся одинаковые «сталь», которые закрываются по отдельности.
 */

import { describe, expect, it } from 'vitest';
import {
  MAX_SUBPLAN_DEPTH,
  buildPlanTree,
  canNestUnder,
  collectSubtreeIds,
  findResourceItem,
  itemDepth,
  type TreeItem,
} from './planTree';

const item = (id: number, parentItemId: number | null, refId: string | null = null, kind = 'resource'): TreeItem => ({
  id,
  parentItemId,
  kind,
  refId,
});

/** Пластик → нефть → сталь, плюс отдельная заметка верхнего уровня. */
const ITEMS: TreeItem[] = [
  item(1, null, 'plastic'),
  item(2, 1, 'oil'),
  item(3, 2, 'steel'),
  item(4, null, null, 'note'),
  item(5, 1, 'glass'),
];

/** Дерево в виде вложенных id — так расхождение видно в сообщении теста целиком. */
function shape(nodes: ReturnType<typeof buildPlanTree>): unknown[] {
  return nodes.map((node) => (node.children.length > 0 ? [node.item.id, shape(node.children)] : node.item.id));
}

describe('buildPlanTree', () => {
  it('раскладывает подпланы под родителей, сохраняя порядок уровня', () => {
    expect(shape(buildPlanTree(ITEMS))).toEqual([[1, [[2, [3]], 5]], 4]);
  });

  it('проставляет глубину от корня', () => {
    const [plastic] = buildPlanTree(ITEMS);
    expect(plastic.depth).toBe(0);
    expect(plastic.children[0].depth).toBe(1);
    expect(plastic.children[0].children[0].depth).toBe(2);
  });

  it('пункт с пропавшим родителем поднимается в корень, а не исчезает', () => {
    const orphaned = ITEMS.filter((i) => i.id !== 2);
    const tree = buildPlanTree(orphaned);
    expect(shape(tree)).toEqual([[1, [5]], 3, 4]);
    // Все пункты на месте — ни один не потерян.
    const count = (nodes: typeof tree): number => nodes.reduce((n, node) => n + 1 + count(node.children), 0);
    expect(count(tree)).toBe(orphaned.length);
  });

  it('цикл в ссылках не зацикливает сборку: такие пункты уходят в корень', () => {
    const cyclic = [item(1, 2, 'a'), item(2, 1, 'b'), item(3, null, 'c')];
    expect(shape(buildPlanTree(cyclic))).toEqual([1, 2, 3]);
  });
});

describe('itemDepth / canNestUnder', () => {
  it('считает глубину по цепочке родителей', () => {
    expect(itemDepth(ITEMS, 1)).toBe(0);
    expect(itemDepth(ITEMS, 3)).toBe(2);
    expect(itemDepth(ITEMS, 999)).toBe(0);
  });

  it('упирается в предел вложенности', () => {
    // Цепочка ровно до предела: 1 (глубина 0) → … → MAX+1 (глубина MAX).
    const chain = Array.from({ length: MAX_SUBPLAN_DEPTH + 1 }, (_, i) => item(i + 1, i === 0 ? null : i, `r${i}`));
    const deepest = chain[chain.length - 1].id;
    expect(itemDepth(chain, deepest)).toBe(MAX_SUBPLAN_DEPTH);
    expect(canNestUnder(chain, deepest)).toBe(false);
    expect(canNestUnder(chain, deepest - 1)).toBe(true);
  });
});

describe('findResourceItem', () => {
  it('находит уже добавленный ресурс в любой ветке списка', () => {
    expect(findResourceItem(ITEMS, 'steel')?.id).toBe(3);
    expect(findResourceItem(ITEMS, 'plastic')?.id).toBe(1);
  });

  it('не путает ресурс с заметкой или зданием с тем же id', () => {
    const mixed = [item(1, null, 'steel', 'building'), item(2, null, 'steel', 'note')];
    expect(findResourceItem(mixed, 'steel')).toBeNull();
    expect(findResourceItem(ITEMS, 'uranium')).toBeNull();
  });
});

describe('collectSubtreeIds', () => {
  it('собирает пункт со всеми подпланами — то, что сервер удалит каскадом', () => {
    expect([...collectSubtreeIds(ITEMS, 1)].sort()).toEqual([1, 2, 3, 5]);
    expect([...collectSubtreeIds(ITEMS, 2)].sort()).toEqual([2, 3]);
    expect([...collectSubtreeIds(ITEMS, 4)]).toEqual([4]);
  });

  it('находит внуков, даже когда они в списке раньше родителей', () => {
    // Закреплённый подплан сортируется выше своего родителя — порядок «родитель раньше» не гарантирован.
    const pinnedFirst = [item(3, 2, 'steel'), item(2, 1, 'oil'), item(1, null, 'plastic')];
    expect([...collectSubtreeIds(pinnedFirst, 1)].sort()).toEqual([1, 2, 3]);
    expect(shape(buildPlanTree(pinnedFirst))).toEqual([[1, [[2, [3]]]]]);
  });
});
