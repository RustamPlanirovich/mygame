/**
 * «ЧТО МЕШАЕТ» — одна строка на причину, и у каждой кнопка туда, где её убирают (bigplan 73).
 *
 * «Цепочки» писали одно и то же три раза: советом, списком «Узкие места» и карточкой цепочки, — а «Аналитика»
 * ещё раз. Восемь экранов текста, и ни одной кнопки. Главную причину называет productionHold.ts, та же, что
 * в шапке; здесь — остальные, и её строки среди них уже нет.
 */

import type { ResourceType } from '../core/gameTypes';
import { resourceLabel } from '../core/i18n/label';
import { formatDuration } from '../core/gameTypes.analytics';
import type { GoalTarget } from '../core/systems/goalLinks';
import type { ProductionHold } from '../core/systems/productionHold';
import { isStuffed, type GraphNode, type ProductionGraph } from '../core/systems/productionGraph';
import { isTradeable } from '../core/systems/spotMarket';
import type { SupplyPlace } from '../core/systems/supplyAdvice';
import { formatRate } from '../core/math/format';
import { detectBottlenecks } from './bottleneckDetector';

/** Начало ключа строки списка (не подпись). */
const RESOURCE_KEY = 'resource_';

export interface Obstacle {
  key: string;
  tone: 'bad' | 'warn';
  text: string;
  /** Куда идти чинить: место в игре или путь добычи ресурса. null — кнопке некуда вести. */
  go: { label: string; target: GoalTarget } | { supply: SupplyPlace } | null;
}

/** Расхождение меньше процента — округление ставок, а не нехватка. */
const NOISE = 0.01;
/** Сколько полных складов назвать поимённо. */
const NAMED = 3;

const nameList = (resources: readonly ResourceType[]): string =>
  resources.slice(0, NAMED).map(resourceLabel).join(', ') + (resources.length > NAMED ? ` и ещё ${resources.length - NAMED}` : '');

const ADD_POWER = { label: 'Электростанции', target: { to: 'catalog', category: 'energy' } } as const;
const OPEN_WAREHOUSE = { label: 'Открыть склад', target: { to: 'warehouse' } } as const;

/**
 * Вне энергосети — первым: такое здание не работает вовсе, а починка самая дешёвая. Одно здание числится
 * в узле каждого своего ресурса — сводим по id, клеток у него везде одинаково.
 */
function offGrid(graph: ProductionGraph): Obstacle[] {
  const idle = new Map<string, string>();
  for (const node of graph.values()) for (const row of node.unpowered) idle.set(row.key, `${row.label} ×${row.tiles}`);
  if (idle.size === 0) return [];
  return [{
    key: 'offgrid', tone: 'bad', go: { label: 'Показать здания', target: { to: 'buildings', filter: 'stuck' } },
    text: `Вне зоны энергосети стоят без дела: ${[...idle.values()].join(', ')}. Поставьте рядом генератор или подстанцию.`,
  }];
}

function energyShort(graph: ProductionGraph): Obstacle[] {
  const node = graph.get('energy');
  if (!node) return [];
  const lack = node.consumption.sub(node.production);
  if (lack.lte(node.consumption.mul(NOISE))) return [];
  return [{
    key: 'energy', tone: 'bad', go: ADD_POWER,
    text: `Энергии не хватает ${formatRate(lack)}. Когда накопитель опустеет, упадёт выпуск всех зданий.`,
  }];
}

/** Полный склад останавливает производителей — а с ними и другие их продукты (holdByFullOutputs). */
function fullStorage(graph: ProductionGraph): Obstacle[] {
  // Полный накопитель — норма: запас на случай боя, а не потеря товара.
  const full = [...graph.values()].filter((node) => node.resource !== 'energy' && isStuffed(node));
  if (full.length === 0) return [];
  const names = new Set(full.map((node) => node.resource));
  const alsoHeld = [...graph.values()]
    .filter((other) => !names.has(other.resource) && other.held?.some((row) => names.has(row.by)))
    .map((other) => other.resource);
  // «Продайте» — только про то, что можно продать: рынок закрыт в первой главе, а отходы не берут нигде.
  const sell = full.some((node) => node.sellable);
  return [{
    key: 'storage', tone: 'warn', go: OPEN_WAREHOUSE,
    text:
      `${full.length === 1 ? 'Полный склад' : 'Полные склады'}: ${nameList(full.map((node) => node.resource))}. ` +
      `${full.length === 1 ? 'Его' : 'Их'} производители простаивают.` +
      `${alsoHeld.length > 0 ? ` Заодно не выпускают: ${nameList(alsoHeld)}.` : ''} ` +
      (sell ? 'Продайте излишек, пустите его в дело или расширьте склад.' : 'Пустите излишек в дело или расширьте склад.'),
  }];
}

function goFor(node: GraphNode): Obstacle['go'] {
  // Производителя держит чужой полный склад: второе такое же здание встанет рядом с первым.
  if (node.held) return OPEN_WAREHOUSE;
  const maker = node.producers[0];
  if (node.starved) return null;
  if (maker) return { label: 'Поставить ещё', target: { to: 'building', buildingId: maker.key } };
  // Сразу к товару, а не просто на «Рынок»: искать его там незачем.
  if (node.supplyPlace?.kind === 'spot' && isTradeable(node.resource)) {
    return { label: 'Купить', target: { to: 'market', tab: 'spot', good: node.resource } };
  }
  return node.supplyPlace ? { supply: node.supplyPlace } : null;
}

/**
 * Нет жилы — одна строка: у хрома и титана стоял один и тот же абзац на шесть строк с перечнем всех путей, а
 * кнопка рядом и так ведёт по первому из них (bigplan 77). Идти некуда — нужен весь совет.
 */
const veinText = ({ resource, supplyShort, supplyPlace, producers }: GraphNode): string | null =>
  supplyShort && supplyPlace && producers.length === 0 ? `${resourceLabel(resource)}: ${supplyShort}.` : null;

function scarce(graph: ProductionGraph): Obstacle[] {
  return detectBottlenecks(graph).map(({ resource, node, recommendation, timeToDepletion }) => ({
    key: RESOURCE_KEY + resource,
    tone: timeToDepletion === null ? 'bad' : 'warn',
    go: goFor(node),
    text: `${veinText(node) ?? recommendation}${timeToDepletion === null ? '' : ` Запаса хватит на ${formatDuration(timeToDepletion)}.`}`,
  }));
}

const isSaid = (obstacle: Obstacle, hold: ProductionHold | null): boolean => {
  if (!hold) return false;
  if (hold.kind === 'storage' || hold.kind === 'energy' || hold.kind === 'offgrid') return obstacle.key === hold.kind;
  return hold.kind === 'resource' && obstacle.key === RESOURCE_KEY + hold.resource;
};

/** Всё, что держит выпуск, кроме уже названной главной причины. */
export const productionObstacles = (graph: ProductionGraph, hold: ProductionHold | null): Obstacle[] =>
  [...offGrid(graph), ...energyShort(graph), ...scarce(graph), ...fullStorage(graph)].filter((row) => !isSaid(row, hold));
