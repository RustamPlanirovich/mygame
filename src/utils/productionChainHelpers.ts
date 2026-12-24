/**
 * Цепочки производства: анализ графа с поля для вкладки «Цепочки».
 *
 * Сам граф (кто сколько производит и потребляет) считает чистый модуль
 * core/systems/productionGraph.ts — по клеткам поля и итогам тика. Раньше он жил здесь и
 * брал «потребление» как 1% от цены постройки каждого здания каталога (пункт 5 от Rustam):
 * все проценты, дефициты и «куда идёт» на вкладке были выдуманы. Здесь остался только
 * анализ поверх настоящих чисел: цепочки, узкие места, вывод по узлу и подсказки.
 */

import type Decimal from 'break_eternity.js';
import type { ResourceType } from '../core/gameTypes';
import { resourceLabel } from '../core/i18n/label';
import { formatNumber } from '../core/math/format';
import { formatDuration } from '../core/gameTypes.analytics';
import { UI_COLOR } from '../core/tuning/colorParams';
import type { ColorParam } from '../core/tuning/tuning';
import {
  applyLiveData,
  buildFieldGraph,
  heldText,
  isOverflowing,
  ownDeficit,
  starvedText,
  stockRunwaySeconds,
  type FieldInput,
  type GraphNode,
  type LiveInput,
  type ProductionGraph,
} from '../core/systems/productionGraph';

export type { FieldInput, FlowSource, GraphNode, LiveInput, ProductionGraph, StockInfo } from '../core/systems/productionGraph';
export { heldText, isOverflowing, starvedText, stockRunwaySeconds } from '../core/systems/productionGraph';

// ============================================================================
// ГРАФ
// ============================================================================

/**
 * Граф по полю, сверенный со стором, если передан `live`.
 *
 * Компонент зовёт шаги по отдельности (поле мемоизируется по ссылкам, сверка — раз в
 * секунду); эта обёртка — для тестов и разовых расчётов.
 */
export function buildProductionGraph(field: FieldInput, live?: LiveInput): ProductionGraph {
  const graph = buildFieldGraph(field);
  return live ? applyLiveData(graph, live) : graph;
}

// ============================================================================
// ЦЕПОЧКИ
// ============================================================================

export interface ChainPath {
  startResource: ResourceType;
  endResource: ResourceType;
  nodes: GraphNode[];
  /** Сырьё с наименьшим покрытием, если оно ниже 80%. Бывает и сбоку от пути: сплаву нужен ещё и хром. */
  bottleneck: ResourceType | null;
  /** Покрытие худшего звена 0..1: быстрее него цепочка не работает. */
  efficiency: number;
}

/** Ниже этого покрытия ресурс — узкое место: потребители заметно недополучают. */
export const BOTTLENECK_THRESHOLD = 0.8;

/*
 * Потолки обхода. Граф с поля почти всегда дерево на десяток узлов, но у поздней базы
 * рёбер много, а число простых путей растёт экспоненциально — без потолка вкладка
 * могла бы подвесить вкладку браузера на одном открытии.
 */
const MAX_CHAINS = 40;
const MAX_DFS_STEPS = 5000;

/**
 * Рёбра «из r делают s»: на поле есть здание, которое потребляет r и производит s.
 *
 * Энергия — не материал: её потребляет почти каждое здание, и через неё всё было бы
 * связано со всем (именно так прежняя версия выводила «энергия идёт в руду и сталь»).
 */
function materialEdges(graph: ProductionGraph): Map<ResourceType, ResourceType[]> {
  const producesByBuilding = new Map<string, ResourceType[]>();
  for (const [resource, node] of graph) {
    if (resource === 'energy') continue;
    for (const p of node.producers) {
      const list = producesByBuilding.get(p.key);
      if (list) list.push(resource);
      else producesByBuilding.set(p.key, [resource]);
    }
  }

  const out = new Map<ResourceType, ResourceType[]>();
  for (const [resource, node] of graph) {
    if (resource === 'energy') continue;
    const next = new Set<ResourceType>();
    for (const c of node.consumers) {
      for (const made of producesByBuilding.get(c.key) ?? []) {
        if (made !== resource) next.add(made);
      }
    }
    if (next.size > 0) out.set(resource, [...next].sort());
  }
  return out;
}

/**
 * Худшее сырьё шага `from → to`: у здания, которое из одного делает другое, бывает и второй вход.
 * Зданий на этот шаг несколько — судим по тому, которому сырья хватает лучше.
 */
function weakestInput(from: GraphNode, to: GraphNode, graph: ProductionGraph): GraphNode {
  let best: GraphNode | null = null;
  for (const maker of to.producers) {
    const eats = (node: GraphNode) => node.consumers.some((c) => c.key === maker.key);
    if (!eats(from)) continue;
    let worst = from;
    for (const node of graph.values()) {
      if (node.resource !== 'energy' && node.efficiency < worst.efficiency && eats(node)) worst = node;
    }
    if (!best || worst.efficiency > best.efficiency) best = worst;
  }
  return best ?? from;
}

/*
 * Цепочку судят по худшему звену, а не по среднему: с хромом на нуле «Хром → Сплав» называлась
 * «Удовлетворительно», а «Углерод → Сплав» — «Отлично», хотя сплава не было вовсе (bigplan 71).
 */
function makeChain(path: readonly ResourceType[], graph: ProductionGraph): ChainPath {
  const nodes = path.map((r) => graph.get(r)).filter((n): n is GraphNode => Boolean(n));
  let weakest: GraphNode | null = null;
  nodes.forEach((node, i) => {
    const next = nodes[i + 1];
    for (const link of next ? [node, weakestInput(node, next, graph)] : [node]) {
      if (!weakest || link.efficiency < weakest.efficiency) weakest = link;
    }
  });
  const worst = weakest as GraphNode | null;
  return {
    startResource: path[0],
    endResource: path[path.length - 1],
    nodes,
    bottleneck: worst && worst.efficiency < BOTTLENECK_THRESHOLD ? worst.resource : null,
    efficiency: worst?.efficiency ?? 0,
  };
}

/**
 * Цепочки от сырья к конечным продуктам по зданиям, которые реально стоят на поле.
 *
 * Сырьё — ресурс, который во что-то перерабатывается, но сам ни из чего не делается
 * (добывается). Конечный продукт — ресурс, который делается, но дальше не идёт. На каждую
 * пару «сырьё → продукт» — один путь, первый найденный: вкладке нужна картина, а не
 * перечень всех вариантов.
 */
export function findProductionChains(graph: ProductionGraph): ChainPath[] {
  const out = materialEdges(graph);
  const hasIncoming = new Set<ResourceType>();
  for (const targets of out.values()) for (const t of targets) hasIncoming.add(t);

  const starts = [...out.keys()].filter((r) => !hasIncoming.has(r)).sort();
  const chains: ChainPath[] = [];
  let steps = 0;

  for (const start of starts) {
    const seenEnds = new Set<ResourceType>();
    const path: ResourceType[] = [start];
    const onPath = new Set<ResourceType>([start]);

    const dfs = (current: ResourceType): void => {
      if (chains.length >= MAX_CHAINS || ++steps > MAX_DFS_STEPS) return;
      const next = out.get(current);
      if (!next) {
        if (path.length > 1 && !seenEnds.has(current)) {
          seenEnds.add(current);
          chains.push(makeChain(path, graph));
        }
        return;
      }
      for (const n of next) {
        if (onPath.has(n)) continue; // цикл переработки — дальше по нему не идём
        path.push(n);
        onPath.add(n);
        dfs(n);
        onPath.delete(n);
        path.pop();
      }
    };

    dfs(start);
  }

  return chains;
}

// ============================================================================
// АНАЛИЗ И ПОДСКАЗКИ
// ============================================================================

export type SuggestionTone = 'critical' | 'warning' | 'info' | 'ok';

export interface ChainSuggestion {
  tone: SuggestionTone;
  text: string;
}

export interface ChainAnalysis {
  chains: ChainPath[];
  /** Ресурсы с покрытием ниже BOTTLENECK_THRESHOLD, худшие первыми. */
  bottlenecks: ResourceType[];
  suggestions: ChainSuggestion[];
  /** Среднее покрытие по всем потребляемым ресурсам; 1 — если никто ничего не потребляет. */
  efficiency: number;
}

/** «1.20/с» — единица всегда рядом с числом: голое «1.2» на вкладке читалось как штуки. */
export function formatPerSecond(value: Decimal): string {
  return `${formatNumber(value)}/с`;
}

/** Баланс со знаком: «+1.20/с», «−3.00/с» (типографский минус, как в верхней строке). */
export function formatBalance(balance: Decimal): string {
  return balance.gte(0) ? `+${formatPerSecond(balance)}` : `−${formatPerSecond(balance.abs())}`;
}

/** Совпадают ли производство и потребление с точностью до процента от большего из них. */
function isBalanced(node: GraphNode): boolean {
  const scale = node.production.max(node.consumption);
  return node.balance.abs().lte(scale.mul(0.01));
}

/**
 * Узкие места — по всем узлам графа, а не только по найденным цепочкам.
 *
 * Прежде список брался из цепочек, и энергия (она в цепочки не входит, см. materialEdges)
 * никогда не попадала в узкие места — хотя именно её дефицит режет выпуск всей базы.
 *
 * Чей завод сам стоит без сырья, тот не узкое место, а следствие: иначе один пропавший хром красил бы
 * весь список до конца цепочки (bigplan 73).
 */
function findBottlenecks(graph: ProductionGraph): ResourceType[] {
  return [...graph.values()]
    .filter((n) => n.consumption.gt(0) && ownDeficit(n).gt(n.consumption.mul(1 - BOTTLENECK_THRESHOLD)))
    .sort((a, b) => a.efficiency - b.efficiency || a.resource.localeCompare(b.resource))
    .map((n) => n.resource);
}

/** Почему стоят производители этого ресурса, без точки в конце; null — работают. */
export const idleText = (node: GraphNode): string | null =>
  [heldText(node), starvedText(node)].filter(Boolean).join('; ') || null;

function deficitSuggestion(node: GraphNode): ChainSuggestion {
  const need = node.consumption.sub(node.production);
  let text =
    `${resourceLabel(node.resource)}: производится ${formatPerSecond(node.production)}, ` +
    `нужно ${formatPerSecond(node.consumption)} — не хватает ${formatPerSecond(need)}.`;
  const runway = stockRunwaySeconds(node);
  if (runway !== null) {
    text += ` Запаса хватит на ${formatDuration(runway)}.`;
  } else if (node.stock && node.stock.amount.gt(0)) {
    text += ' Склад пока не убывает — часть потребителей простаивает.';
  }
  if (node.resource === 'energy') {
    text += ' Когда накопитель опустеет, упадёт выпуск всех зданий.';
  }
  const idle = idleText(node);
  if (idle) text += ` ${idle}.`;
  else if (node.supply) text += ` ${node.supply}`;
  return { tone: node.efficiency < 0.5 ? 'critical' : 'warning', text };
}

/** Полный склад останавливает производителей — а с ними и другие их продукты (holdByFullOutputs). */
function overflowSuggestion(node: GraphNode, graph: ProductionGraph): ChainSuggestion {
  if (node.resource === 'energy') {
    return {
      tone: 'info',
      text: `Накопитель энергии полон: излишек ${formatPerSecond(node.balance)} теряется. Можно ставить новых потребителей.`,
    };
  }
  const alsoHeld = [...graph.values()]
    .filter((other) => other.held?.some((row) => row.by === node.resource))
    .map((other) => resourceLabel(other.resource));
  return {
    tone: alsoHeld.length > 0 ? 'warning' : 'info',
    text:
      `Склад «${resourceLabel(node.resource)}» полон: производители простаивают, пока не освободится место.` +
      `${alsoHeld.length > 0 ? ` Заодно они не выпускают: ${alsoHeld.join(', ')}.` : ''} ` +
      // «Продайте» — только про то, что можно продать: раздел закрыт в первой главе, а отходы не берут нигде.
      (node.sellable
        ? 'Продайте его на «Рынке» во вкладке «Спот», пустите в переработку или расширьте склад.'
        : 'Пустите его в переработку или расширьте склад.'),
  };
}

function generateSuggestions(
  graph: ProductionGraph,
  bottlenecks: readonly ResourceType[],
  chains: readonly ChainPath[],
): ChainSuggestion[] {
  const suggestions: ChainSuggestion[] = [];

  /*
   * Вне энергосети — первым: такое здание не работает вовсе, и это самая дешёвая починка.
   * Одно здание числится в узле каждого своего ресурса — сводим по id, клеток у него везде
   * одинаково.
   */
  const unpowered = new Map<string, { label: string; tiles: number }>();
  for (const node of graph.values()) {
    for (const row of node.unpowered) unpowered.set(row.key, { label: row.label, tiles: row.tiles });
  }
  if (unpowered.size > 0) {
    const list = [...unpowered.values()].map((r) => `${r.label} ×${r.tiles}`).join(', ');
    suggestions.push({
      tone: 'warning',
      text: `Вне зоны энергосети стоят без дела: ${list}. Поставьте рядом генератор или подстанцию.`,
    });
  }

  for (const resource of bottlenecks) {
    const node = graph.get(resource);
    if (node) suggestions.push(deficitSuggestion(node));
  }

  for (const chain of chains) {
    if (chain.efficiency < 0.6 && chain.nodes.length > 2) {
      suggestions.push({
        tone: 'warning',
        text:
          `Цепочка ${resourceLabel(chain.startResource)} → ${resourceLabel(chain.endResource)} ` +
          `работает на ${(chain.efficiency * 100).toFixed(0)}%${chain.bottleneck ? `: держит «${resourceLabel(chain.bottleneck)}»` : ''}.`,
      });
    }
  }

  for (const node of graph.values()) {
    if (isOverflowing(node)) suggestions.push(overflowSuggestion(node, graph));
  }

  const consumed = [...graph.values()].filter((n) => n.consumption.gt(0));
  if (consumed.length > 0 && bottlenecks.length === 0) {
    const covered = consumed.filter((n) => n.efficiency >= 0.99).length;
    suggestions.push({
      tone: 'ok',
      text: `Потребители обеспечены: ${covered} из ${consumed.length} потребляемых ресурсов закрыты полностью.`,
    });
  }

  return suggestions;
}

export function analyzeProductionChains(graph: ProductionGraph): ChainAnalysis {
  const chains = findProductionChains(graph);
  const bottlenecks = findBottlenecks(graph);

  const consumed = [...graph.values()].filter((n) => n.consumption.gt(0));
  const efficiency =
    consumed.length > 0 ? consumed.reduce((sum, n) => sum + n.efficiency, 0) / consumed.length : 1;

  return {
    chains,
    bottlenecks,
    suggestions: generateSuggestions(graph, bottlenecks, chains),
    efficiency,
  };
}

// ============================================================================
// ВЫВОД ПО УЗЛУ
// ============================================================================

export type VerdictTone = 'bad' | 'warn' | 'good' | 'info' | 'muted';

/**
 * Один короткий вывод вместо трёх чисел, которые игрок должен сопоставлять сам.
 *
 * Расчёт сверяется с фактом склада: «дефицит» при складе, который не убывает, — это не
 * дефицит, а простаивающие потребители (выходы полны или нет сырья), и сказать надо
 * именно это. Ровно такое противоречие — «дефицит» при полном накопителе — и было
 * исходной жалобой.
 */
export function nodeVerdict(node: GraphNode): { tone: VerdictTone; text: string } {
  const hasConsumption = node.consumption.gt(0);
  const idle = idleText(node);

  // Причина известна точно — она важнее любых процентов (bigplan 71, 73).
  if (idle && node.efficiency < 0.99) {
    const cure = !node.held ? 'Дайте сырьё — выпуск пойдёт снова.' : node.starved ? '' : 'Освободите место — выпуск пойдёт снова.';
    return { tone: node.production.gt(0) ? 'warn' : 'bad', text: `${idle}. ${cure}`.trim() };
  }
  if (hasConsumption && node.efficiency < 0.99) {
    const need = formatPerSecond(node.consumption.sub(node.production));
    const runway = stockRunwaySeconds(node);
    if (runway !== null) {
      return {
        tone: 'bad',
        text: `Дефицит ${need}: запас тает, его хватит на ${formatDuration(runway)}. Добавьте производство или снимите часть потребителей.`,
      };
    }
    if (node.stock && node.stock.amount.gt(0)) {
      return {
        tone: 'warn',
        text: `По расчёту не хватает ${need}, но склад сейчас не убывает — часть потребителей простаивает (выходы заполнены или нет сырья).`,
      };
    }
    return {
      tone: 'bad',
      text: `Дефицит: не хватает ${need}, потребители получают ${(node.efficiency * 100).toFixed(0)}% нужного. ${node.supply ?? 'Добавьте производство или снимите часть потребителей.'}`,
    };
  }

  if (hasConsumption && isBalanced(node)) {
    return { tone: 'good', text: 'Производство и потребление совпадают — запас не растёт и не тает.' };
  }
  if (hasConsumption) {
    return { tone: 'info', text: `Профицит ${formatBalance(node.balance)} сверх нужд потребителей.` };
  }
  if (node.production.gt(0)) {
    return { tone: 'muted', text: 'Ресурс никто не потребляет — весь объём идёт на склад.' };
  }
  return { tone: 'muted', text: 'Сейчас не производится и не потребляется.' };
}

// ============================================================================
// СВЯЗИ И ОФОРМЛЕНИЕ
// ============================================================================

/**
 * Из каких ресурсов делается данный и во что он идёт — по зданиям на поле.
 *
 * Энергия в списки не попадает: она не материал, её ест почти каждое здание. У самой
 * энергии `outputs` всегда пуст — она уходит в ЗДАНИЯ, а не в ресурсы, и вкладка
 * показывает её потребителей (`node.consumers`), а не «руду и сталь».
 */
export function getRelatedResources(
  resource: ResourceType,
  graph: ProductionGraph,
): { inputs: ResourceType[]; outputs: ResourceType[] } {
  const node = graph.get(resource);
  if (!node) return { inputs: [], outputs: [] };

  const producerKeys = new Set(node.producers.map((p) => p.key));
  const consumerKeys = new Set(node.consumers.map((c) => c.key));
  const inputs: ResourceType[] = [];
  const outputs: ResourceType[] = [];

  for (const [other, otherNode] of graph) {
    if (other === resource || other === 'energy') continue;
    if (otherNode.consumers.some((c) => producerKeys.has(c.key))) inputs.push(other);
    if (resource !== 'energy' && otherNode.producers.some((p) => consumerKeys.has(p.key))) outputs.push(other);
  }

  return { inputs, outputs };
}

/**
 * Цвет покрытия потребности. Ступени палитры (core/tuning/colorParams.ts), а не hex: цвета правит
 * администратор. Отдаём #rrggbb действующей правки — потребители дописывают к нему
 * hex-прозрачность (`${color}20`).
 */
function efficiencyParam(efficiency: number): ColorParam {
  if (efficiency >= 0.9) return UI_COLOR.mint[300];
  if (efficiency >= 0.7) return UI_COLOR.amber[300];
  if (efficiency >= 0.5) return UI_COLOR.amber[400];
  return UI_COLOR.rose[400];
}

export function getEfficiencyColor(efficiency: number): string {
  return efficiencyParam(efficiency).get();
}

/** Словесный статус цепочки по её худшему звену. */
export function getChainStatus(chain: ChainPath): { label: string; color: string } {
  const color = getEfficiencyColor(chain.efficiency);
  if (chain.efficiency >= 0.9) return { label: 'Отлично', color };
  if (chain.efficiency >= 0.7) return { label: 'Хорошо', color };
  if (chain.efficiency >= 0.5) return { label: 'Удовлетворительно', color };
  return { label: 'Плохо', color };
}
