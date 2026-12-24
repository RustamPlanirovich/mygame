import { useMemo } from 'react';
import type { BuiltCount, ProgressItem } from '../../../core/plans/planProgress';
import { useGameStore } from '../../../features/gameStore';

/**
 * Сколько стоит зданий, названных в списке. Селектор отдаёт строку: каталог пересобирается каждый шаг игры, а
 * строка меняется, только когда что-то построили или снесли.
 */
export function useBuiltCount(items: readonly ProgressItem[]): BuiltCount {
  const ids = useMemo(() => [...new Set(items.flatMap((i) => (i.kind === 'building' && i.refId ? [i.refId] : [])))], [items]);
  const counts = useGameStore((s) => ids.map((id) => s.buildings.find((b) => b.id === id)?.count ?? 0).join(','));
  return useMemo(() => {
    const byId = new Map(counts.split(',').map((count, i) => [ids[i], Number(count)]));
    return (id) => byId.get(id) ?? 0;
  }, [counts, ids]);
}
