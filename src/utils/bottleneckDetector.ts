/**
 * УЗКИЕ МЕСТА: каких ресурсов базе не хватает прямо сейчас и что с этим делать.
 *
 * Источник — граф производства (`core/systems/liveProduction.ts`), тот же, что у вкладки «Цепочки».
 * Раньше детектор складывал паспорт × число зданий и сравнивал расход с выпуском вслепую: он не
 * знал уровней, режимов и остановленных клеток и называл узким местом ресурс, запас которого рос
 * (аудит 12.2026, п. 168). Теперь дефицит по расчёту обязан подтвердиться складом: запас пуст
 * или тает.
 */

import type Decimal from 'break_eternity.js';
import type { Bottleneck, BottleneckSeverity } from '../core/gameTypes.analytics';
import { resourceLabel } from '../core/i18n/label';
import { formatRate } from '../core/math/format';
import { heldText, isOverflowing, ownDeficit, starvedText, stockRunwaySeconds, type GraphNode, type ProductionGraph } from '../core/systems/productionGraph';

/** На сколько секунд должно хватать запаса, чтобы беда считалась не такой срочной. */
export const RUNWAY_HIGH_SECONDS = 5 * 60;
export const RUNWAY_MEDIUM_SECONDS = 30 * 60;

/** Расхождение меньше процента — округление ставок, а не дефицит. */
const DEFICIT_NOISE = 0.01;

const SEVERITY_ORDER: Record<BottleneckSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

function severityOf(runway: number | null): BottleneckSeverity {
  if (runway === null) return 'critical';
  if (runway < RUNWAY_HIGH_SECONDS) return 'high';
  if (runway < RUNWAY_MEDIUM_SECONDS) return 'medium';
  return 'low';
}

/** Что сделать. Число зданий — по средней ставке главного производителя, уже с уровнями и режимом. */
export function bottleneckAdvice(node: GraphNode, deficit: Decimal): string {
  const name = `«${resourceLabel(node.resource)}»`;
  const maker = node.producers[0];
  const idle = node.unpowered.map((row) => `${row.label} ×${row.tiles}`).join(', ');
  const idleHint = idle ? ` Вне энергосети стоят без дела: ${idle}.` : '';

  if (!maker) {
    // Без состояния партии (supply) честно сказать можно только «никто»: совет наугад вёл к шахте без жилы.
    return `${name} на базе никто не производит.${node.supply ? ` ${node.supply}` : ''}${idleHint}`;
  }
  // Ещё одно такое же здание встанет рядом по той же причине.
  const held = heldText(node);
  if (held) return `${name}: не хватает ${formatRate(deficit)}. ${held}. Освободите этот склад.${idleHint}`;
  const starved = starvedText(node);
  if (starved) return `${name}: не хватает ${formatRate(deficit)}. ${starved}. Сначала дайте ему сырьё.${idleHint}`;
  const perTile = maker.rate.div(Math.max(1, maker.tiles));
  const more = perTile.gt(0) ? deficit.div(perTile).ceil().toNumber() : 0;
  const build =
    more > 0 && more <= 1000 ? `Поможет ещё ${more} × «${maker.label}»` : `Нужно больше зданий «${maker.label}» или выше их уровень`;
  const eater = node.consumers[0];
  const cut = eater ? ` — или меньше расхода у «${eater.label}»` : '';
  return `${name}: не хватает ${formatRate(deficit)}. ${build}${cut}.${idleHint}`;
}

/** Узкие места, худшие первыми. Энергии здесь нет: у неё своя вкладка и своё предупреждение в шапке. */
export function detectBottlenecks(graph: ProductionGraph): Bottleneck[] {
  const found: Bottleneck[] = [];
  for (const node of graph.values()) {
    if (node.resource === 'energy' || !node.stock) continue;
    // Завод без сырья — следствие: узкое место там, где сырья нет (ownDeficit).
    const deficit = ownDeficit(node);
    if (deficit.lte(node.consumption.mul(DEFICIT_NOISE))) continue;

    // Пусто — это меньше секунды расхода: остаток у нуля дрожит, и сравнение с нулём мигало бы.
    const empty = node.stock.amount.lt(node.consumption);
    const runway = empty ? null : stockRunwaySeconds(node);
    if (!empty && runway === null) continue;

    found.push({
      id: `bottleneck_${node.resource}`,
      resource: node.resource,
      severity: severityOf(runway),
      node,
      deficit,
      timeToDepletion: runway,
      recommendation: bottleneckAdvice(node, deficit),
    });
  }
  return found.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      (a.timeToDepletion ?? 0) - (b.timeToDepletion ?? 0) ||
      a.node.efficiency - b.node.efficiency ||
      a.resource.localeCompare(b.resource),
  );
}

/**
 * Что написать, когда сырья хватает всем. «Узких мест нет» при нехватке энергии или полном складе
 * читалось как «всё хорошо», а «Цепочки» в ту же минуту называли узкое место (bigplan 71).
 */
export function noBottleneckText(graph: ProductionGraph): string {
  const energy = graph.get('energy');
  if (energy) {
    const deficit = energy.consumption.sub(energy.production);
    if (deficit.gt(energy.consumption.mul(DEFICIT_NOISE))) return `Держит энергия: не хватает ${formatRate(deficit)}.`;
  }
  const full = [...graph.values()].filter((node) => node.resource !== 'energy' && isOverflowing(node));
  return full.length > 0
    ? `Сырья хватает, но склад полон: ${full.map((node) => resourceLabel(node.resource)).join(', ')}.`
    : 'Узких мест нет.';
}

const SEVERITY_PENALTY: Record<BottleneckSeverity, number> = { critical: 15, high: 10, medium: 5, low: 2 };

/** Сколько процентов узкие места снимают с оценки базы. */
export function calculateBottleneckPenalty(bottlenecks: readonly Bottleneck[]): number {
  return Math.min(100, bottlenecks.reduce((sum, b) => sum + SEVERITY_PENALTY[b.severity], 0));
}
