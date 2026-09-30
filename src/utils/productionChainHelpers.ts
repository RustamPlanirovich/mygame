/**
 * Цепочки производства: анализ графа с поля для вкладки «Цепочки».
 *
 * Сам граф (кто сколько производит и потребляет) считает чистый модуль
 * core/systems/productionGraph.ts — по клеткам поля и итогам тика. Раньше он жил здесь и
 * брал «потребление» как 1% от цены постройки каждого здания каталога (пункт 5 от Rustam):
 * все проценты, дефициты и «куда идёт» на вкладке были выдуманы. Здесь остался только
 * анализ поверх настоящих чисел: цепочки, узкие места, вывод по узлу и подсказки.
 *
 * Ниже, отдельным блоком, — дерево «из чего делается» для закреплённых чек-листов
 * (ProductionChainOverlay). Оно строится по каталогу, а не по полю: там вопрос «что нужно
 * построить», а не «сколько сейчас производится».
 */

import type Decimal from 'break_eternity.js';
import type { ResourceType, Building } from '../core/gameTypes';
import { resourceLabel } from '../core/i18n/label';
import { formatNumber } from '../core/math/format';
import { formatDuration } from '../core/gameTypes.analytics';
import { UI_COLOR } from '../core/tuning/colorParams';
import type { ColorParam } from '../core/tuning/tuning';
import {
  applyLiveData,
  buildFieldGraph,
  isOverflowing,
  stockRunwaySeconds,
  type FieldInput,
  type GraphNode,
  type LiveInput,
  type ProductionGraph,
} from '../core/systems/productionGraph';

export type { FieldInput, FlowSource, GraphNode, LiveInput, ProductionGraph, StockInfo } from '../core/systems/productionGraph';
export { isOverflowing, stockRunwaySeconds } from '../core/systems/productionGraph';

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
  /** Узел с наименьшим покрытием, если оно ниже 80%. */
  bottleneck: ResourceType | null;
  /** Среднее покрытие узлов цепочки 0..1. */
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

function makeChain(path: readonly ResourceType[], graph: ProductionGraph): ChainPath {
  const nodes = path.map((r) => graph.get(r)).filter((n): n is GraphNode => Boolean(n));
  let weakest: GraphNode | null = null;
  let total = 0;
  for (const node of nodes) {
    total += node.efficiency;
    if (!weakest || node.efficiency < weakest.efficiency) weakest = node;
  }
  return {
    startResource: path[0],
    endResource: path[path.length - 1],
    nodes,
    bottleneck: weakest && weakest.efficiency < BOTTLENECK_THRESHOLD ? weakest.resource : null,
    efficiency: nodes.length > 0 ? total / nodes.length : 0,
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
 */
function findBottlenecks(graph: ProductionGraph): ResourceType[] {
  return [...graph.values()]
    .filter((n) => n.consumption.gt(0) && n.efficiency < BOTTLENECK_THRESHOLD)
    .sort((a, b) => a.efficiency - b.efficiency || a.resource.localeCompare(b.resource))
    .map((n) => n.resource);
}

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
  return { tone: node.efficiency < 0.5 ? 'critical' : 'warning', text };
}

function overflowSuggestion(node: GraphNode): ChainSuggestion {
  if (node.resource === 'energy') {
    return {
      tone: 'info',
      text: `Накопитель энергии полон: излишек ${formatPerSecond(node.balance)} теряется. Можно ставить новых потребителей.`,
    };
  }
  return {
    tone: 'info',
    text:
      `Склад «${resourceLabel(node.resource)}» полон: излишек ${formatPerSecond(node.balance)} теряется. ` +
      'Продайте его, пустите в переработку или расширьте склад.',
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
          `работает на ${(chain.efficiency * 100).toFixed(0)}%: подтяните промежуточные звенья.`,
      });
    }
  }

  for (const node of graph.values()) {
    if (isOverflowing(node)) suggestions.push(overflowSuggestion(node));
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
      text: `Дефицит: не хватает ${need}, потребители получают ${(node.efficiency * 100).toFixed(0)}% нужного. Добавьте производство или снимите часть потребителей.`,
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

/** Словесный статус цепочки по её среднему покрытию. */
export function getChainStatus(chain: ChainPath): { label: string; color: string } {
  const color = getEfficiencyColor(chain.efficiency);
  if (chain.efficiency >= 0.9) return { label: 'Отлично', color };
  if (chain.efficiency >= 0.7) return { label: 'Хорошо', color };
  if (chain.efficiency >= 0.5) return { label: 'Удовлетворительно', color };
  return { label: 'Плохо', color };
}

// ============================================================================
// ДЕРЕВО «ИЗ ЧЕГО ДЕЛАЕТСЯ» ДЛЯ ЗАКРЕПЛЁННЫХ ЧЕК-ЛИСТОВ (по каталогу, без чисел)
// ============================================================================


/**
 * Информация о шаге в производственной цепочке
 */
export interface ProductionChainStep {
  resource: ResourceType;
  buildings: string[]; // ID зданий, которые производят этот ресурс
  isProducing: boolean; // Производится ли сейчас
  inputs?: ProductionChainStep[]; // Требуемые входные ресурсы
}

/**
 * Строит полную производственную цепочку для ресурса
 * Показывает какие здания и материалы нужны для производства
 */
export function getResourceProductionChain(
  targetResource: ResourceType,
  buildings: Building[]
): ProductionChainStep | null {
  const visited = new Set<ResourceType>();

  function buildChainRecursive(resource: ResourceType): ProductionChainStep | null {
    // Предотвращаем циклы
    if (visited.has(resource)) {
      return null;
    }
    visited.add(resource);

    // Находим здания, которые производят этот ресурс
    const producers = buildings.filter(b => 
      b.production && resource in b.production
    );

    const producerIds = producers.map(b => b.id);
    const isProducing = producers.some(b => b.count > 0);

    // Если это базовый ресурс (добывается, а не производится)
    if (producers.length === 0) {
      return {
        resource,
        buildings: [],
        isProducing: false,
        inputs: undefined,
      };
    }

    // Находим все входные ресурсы для производителей
    const inputResources = new Set<ResourceType>();
    for (const producer of producers) {
      if (producer.consumption) {
        for (const inputRes of Object.keys(producer.consumption)) {
          inputResources.add(inputRes as ResourceType);
        }
      }
      // Также учитываем стоимость строительства как "входные ресурсы"
      if (producer.baseCost) {
        for (const costRes of Object.keys(producer.baseCost)) {
          if (costRes !== 'energy') { // Энергию не считаем материалом
            inputResources.add(costRes as ResourceType);
          }
        }
      }
    }

    // Рекурсивно строим цепочки для входных ресурсов
    const inputs: ProductionChainStep[] = [];
    for (const inputRes of inputResources) {
      const inputChain = buildChainRecursive(inputRes);
      if (inputChain) {
        inputs.push(inputChain);
      }
    }

    visited.delete(resource);

    return {
      resource,
      buildings: producerIds,
      isProducing,
      inputs: inputs.length > 0 ? inputs : undefined,
    };
  }

  return buildChainRecursive(targetResource);
}

/**
 * Собирает плоский список всех ресурсов и зданий в цепочке
 */
export function flattenProductionChain(
  chain: ProductionChainStep | null
): Array<{ resource: ResourceType; buildings: string[]; isProducing: boolean; level: number }> {
  if (!chain) return [];

  const result: Array<{ resource: ResourceType; buildings: string[]; isProducing: boolean; level: number }> = [];
  const visited = new Set<ResourceType>();

  function traverse(step: ProductionChainStep, level: number) {
    if (visited.has(step.resource)) return;
    visited.add(step.resource);

    result.push({
      resource: step.resource,
      buildings: step.buildings,
      isProducing: step.isProducing,
      level,
    });

    if (step.inputs) {
      for (const input of step.inputs) {
        traverse(input, level + 1);
      }
    }
  }

  traverse(chain, 0);
  return result;
}
