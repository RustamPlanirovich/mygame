/**
 * КОРОТКО О ЗДАНИЯХ ОДНОГО ВИДА: уровни, выпуск и режимы — строка списка «Здания» (bigplan 77).
 *
 * Список называл только число зданий: кого пора поднимать, по нему было не решить, а кто работает в «Форсаже» и
 * портит счастье — не узнать нигде, кроме каждой клетки по очереди.
 */
import type { ResourceType } from '../gameTypes';
import type { BuildingMode } from '../gameTypes.buildings';
import { resourceLabel } from '../i18n/label';
import { D, formatNumber } from '../math/format';
import { paceText } from './buildingOutput';
import type { FlowSource, ProductionGraph } from './productionGraph';

type Output = { resource: ResourceType; rate: FlowSource['rate'] };

/** Что выпускает каждый вид зданий прямо сейчас: больше — первым. */
export function outputsByBuilding(graph: ProductionGraph): Map<string, Output[]> {
  const out = new Map<string, Output[]>();
  for (const node of graph.values()) {
    for (const { key, rate } of node.producers) {
      if (!rate.gt(0)) continue;
      const rows = out.get(key);
      if (rows) rows.push({ resource: node.resource, rate });
      else out.set(key, [{ resource: node.resource, rate }]);
    }
  }
  for (const rows of out.values()) rows.sort((a, b) => b.rate.cmp(a.rate));
  return out;
}

const NAMED = 2;

/** «ур. 2–18 · Руда +12.3/с»; '' — сказать нечего: уровня нет, и выпуска тоже. */
export function rosterLine(levels: readonly number[], outputs: readonly Output[] = []): string {
  let low = Infinity;
  let high = 0;
  for (const level of levels) {
    low = Math.min(low, level);
    high = Math.max(high, level);
  }
  const parts = high === 0 ? [] : [low === high ? `ур. ${low}` : `ур. ${low}–${high}`];
  for (const { resource, rate } of outputs.slice(0, NAMED)) {
    parts.push(resource === 'energy' ? `+${formatNumber(D(rate))} ⚡/с` : `${resourceLabel(resource)} +${paceText(D(rate))}`);
  }
  return parts.join(' · ');
}

/** «форсаж ×6 · экономия ×2»; обычный режим не называем: он у всех, о ком не сказано. */
export function modesLine(count: Record<BuildingMode, number>): string {
  return [
    count.overclock > 0 ? `форсаж ×${count.overclock}` : '',
    count.economy > 0 ? `экономия ×${count.economy}` : '',
  ].filter(Boolean).join(' · ');
}
