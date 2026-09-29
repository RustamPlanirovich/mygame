/**
 * СЕТЬ СКЛАДОВ (bigplan.md, пункт 48).
 *
 * ЧТО БЫЛО. Склад был пустой коробкой: в инспекторе — только «вместимость +500», а слой
 * «Потоки» вёл все стрелки в базу, даже от шахты, стоящей вплотную к складу. Так и было
 * устроено: склад лишь поднимал лимит (recomputeCaps), а добыча лежала в одном буфере
 * клетки базы, и игрок видел, что его склады «не работают».
 *
 * ПОЧЕМУ ЗАПАС ОСТАЛСЯ ОДИН. Разнести его по буферам складов значило бы переписать стройку,
 * биржу, обрезку по лимитам, сейв и офлайн-добычу — всё, что сейчас читает буфер базы, — и
 * каждая такая правка могла молча терять прогресс. Вместо этого склад стал узлом той же сети:
 *
 * - здание сдаёт выпуск в БЛИЖАЙШИЙ склад — базу или складской модуль, в зону которого оно
 *   попадает, — и берёт входы оттуда же. Груз всё равно попадает в общий запас; меняется то,
 *   куда ведёт стрелка, и она ведёт туда, куда игрок его ждёт;
 * - содержимое склада — его ДОЛЯ общего запаса по вместимости: склад, добавивший 500 мест из
 *   1500, держит треть руды. Доли всех узлов в сумме дают ровно весь запас, а заполненность у
 *   них одинаковая — как у одного склада, разложенного по нескольким клеткам.
 *
 * Модуль чистый: тик, карта и инспектор зовут одни и те же функции, и стрелка на карте не
 * может разойтись с тем, что инспектор называет «сдают сюда».
 */

import type Decimal from 'break_eternity.js';
import type { Building, GridCoord, ResourceType } from '../gameTypes';
import { D } from '../math/format';
import { activeGridDistance } from '../math/hexGeometry';
import { isInLogisticsZone } from '../../utils/logisticsHelpers';

type CapacityMap = Partial<Record<ResourceType, Decimal>>;

/** Клетка работающего склада и его зона. */
export interface StorageNode {
  key: string;
  x: number;
  y: number;
  radius: number;
}

/** Куда здание сдаёт выпуск и откуда берёт входы. `key` — ключ клетки `"x,y"`. */
export interface StorageTarget {
  key: string;
  pos: GridCoord;
}

type StorageDef = Pick<Building, 'id' | 'logisticsRadius' | 'productionMultipliers'>;

/**
 * Склад — здание с зоной логистики, добавляющее вместимость не только энергии.
 *
 * Конденсаторы тоже поднимают лимит, но только энергии, которую не возят (она идёт по
 * энергосети), а у Логистического Центра зона есть, но хранить ему нечего. Ни тот, ни другой
 * груз не принимают.
 */
export function isStorageBuilding(def: StorageDef | null | undefined): boolean {
  if (!def?.productionMultipliers || !(def.logisticsRadius && def.logisticsRadius > 0)) return false;
  for (const r in def.productionMultipliers) {
    if (r !== 'energy') return true;
  }
  return false;
}

/**
 * Прибавка вместимости по паспорту здания (до умножения на уровень клетки).
 *
 * Старый склад давал бонус только четырём ресурсам. Для остальных — автозаполнение долей
 * базового лимита, чтобы вместимость росла для всех ресурсов (как задумано): половина у
 * Складского Модуля, целый лимит у Продвинутого Хранилища. Энергию держат конденсаторы.
 */
export function expandWarehouseProductionMultipliers(
  buildingId: string,
  productionMultipliers: CapacityMap | undefined,
  baseCaps: Record<ResourceType, Decimal>,
): CapacityMap {
  if (!productionMultipliers) return {};

  const isWarehouse = buildingId === 'warehouse_mk1' || buildingId === 'advanced_warehouse_mk1';
  if (!isWarehouse) return productionMultipliers;

  const scale = buildingId === 'advanced_warehouse_mk1' ? D(1) : D('0.5');
  const next: CapacityMap = { ...productionMultipliers };

  for (const r of Object.keys(baseCaps) as ResourceType[]) {
    if (r === 'energy') continue;
    if (next[r]) continue;
    next[r] = D(baseCaps[r]).mul(scale);
  }

  return next;
}

/**
 * Куда здание на клетке `pos` сдаёт выпуск и откуда берёт входы.
 *
 * Кандидаты — база (всегда) и склады, в зону которых клетка попадает. Зона — та же проверка,
 * что снимает штраф дальности (isInLogisticsZone): «склад обслуживает клетку» и «клетка без
 * штрафа благодаря складу» не должны расходиться. Побеждает ближайший по шагам карты; при
 * равенстве — база, между складами — меньший ключ, чтобы стрелка не прыгала между тиками.
 */
export function nearestStorage(
  pos: GridCoord,
  base: StorageTarget,
  nodes: readonly StorageNode[],
): StorageTarget {
  let best = base;
  let bestDistance = activeGridDistance(pos.x, pos.y, base.pos.x, base.pos.y);
  let bestIsBase = true;

  for (const node of nodes) {
    if (!isInLogisticsZone(node.x, node.y, pos.x, pos.y, node.radius)) continue;
    const distance = activeGridDistance(pos.x, pos.y, node.x, node.y);
    if (distance > bestDistance) continue;
    if (distance === bestDistance && (bestIsBase || node.key >= best.key)) continue;
    best = { key: node.key, pos: { x: node.x, y: node.y } };
    bestDistance = distance;
    bestIsBase = false;
  }

  return best;
}

/**
 * Маршрутизатор на один тик: запоминает ответ по клетке. Тик спрашивает о каждой перевозке, а
 * у здания их по одной на ресурс; без складов ответ всегда база, и ничего не считается.
 */
export function createStorageRouter(
  base: StorageTarget,
  nodes: readonly StorageNode[],
): (tileKey: string, pos: GridCoord) => StorageTarget {
  if (nodes.length === 0) return () => base;
  const memo = new Map<string, StorageTarget>();
  return (tileKey, pos) => {
    let target = memo.get(tileKey);
    if (!target) {
      target = nearestStorage(pos, base, nodes);
      memo.set(tileKey, target);
    }
    return target;
  };
}

/**
 * Суммарная прибавка вместимости от всех клеток — тот же счёт, что в recomputeCaps:
 * паспорт × уровень клетки, по всем поставленным зданиям (стройка и остановка лимит не
 * снимают — так считает recomputeCaps, и доли должны сходиться с ним).
 */
export function totalCapacityAdds(
  tiles: Record<string, string>,
  tileLevels: Record<string, number>,
  buildingsById: Map<string, Pick<Building, 'id' | 'productionMultipliers'>>,
  baseCaps: Record<ResourceType, Decimal>,
): CapacityMap {
  const total: CapacityMap = {};
  const expanded = new Map<string, CapacityMap>();
  for (const key in tiles) {
    const def = buildingsById.get(tiles[key]);
    if (!def?.productionMultipliers) continue;
    let adds = expanded.get(def.id);
    if (!adds) {
      adds = expandWarehouseProductionMultipliers(def.id, def.productionMultipliers, baseCaps);
      expanded.set(def.id, adds);
    }
    const level = tileLevels[key] || 1;
    for (const r in adds) {
      const rType = r as ResourceType;
      const add = D(adds[rType]!).mul(level);
      total[rType] = total[rType] ? total[rType]!.add(add) : add;
    }
  }
  return total;
}

export interface StorageShareRow {
  resource: ResourceType;
  /** Сколько общего запаса приходится на этот склад. */
  amount: Decimal;
  /** Сколько мест этот склад держит — с учётом множителей вместимости, как итоговый лимит. */
  capacity: Decimal;
}

export interface StorageShareInput {
  /** Прибавка этой клетки: паспорт × уровень. */
  own: CapacityMap;
  /** Прибавка всех клеток, включая эту (totalCapacityAdds). */
  total: CapacityMap;
  /** Паспортный лимит базы без зданий. */
  baseCaps: Partial<Record<ResourceType, Decimal>>;
  /** Общий запас и итоговый лимит ресурса — то, что показывает верхняя панель. */
  stock: (resource: ResourceType) => { amount: Decimal; max: Decimal } | undefined;
}

/**
 * Доля склада в общем запасе по каждому ресурсу, которому он добавляет место.
 *
 * Лимит = (база + Σ прибавок) × множитель вместимости, поэтому доля клетки — её прибавка к
 * этой сумме, и множитель в ней сокращается: у склада та же заполненность, что у всей сети.
 * Энергия пропущена — склады её не держат.
 */
export function storageShare(input: StorageShareInput): StorageShareRow[] {
  const rows: StorageShareRow[] = [];
  for (const r in input.own) {
    const resource = r as ResourceType;
    if (resource === 'energy') continue;
    const own = input.own[resource];
    if (!own || own.lte(0)) continue;
    const stock = input.stock(resource);
    if (!stock) continue;
    const pool = D(input.baseCaps[resource] ?? 0).add(input.total[resource] ?? 0);
    if (pool.lte(0)) continue;
    const fraction = own.div(pool).min(1);
    const capacity = stock.max.mul(fraction);
    rows.push({
      resource,
      capacity,
      amount: stock.amount.max(0).mul(fraction).min(capacity),
    });
  }
  return rows;
}

/**
 * Сколько зданий обслуживает склад: сдают сюда выпуск и берут отсюда входы. Считается той же
 * маршрутизацией, что рисует стрелки. Энергия не в счёт — её не возят.
 */
export function storageClients(
  target: string,
  tiles: Record<string, string>,
  buildingsById: Map<string, Pick<Building, 'production' | 'consumption'>>,
  route: (tileKey: string, pos: GridCoord) => StorageTarget,
): { producers: number; consumers: number } {
  let producers = 0;
  let consumers = 0;
  for (const key in tiles) {
    if (key === target) continue;
    const def = buildingsById.get(tiles[key]);
    if (!def) continue;
    const produces = hasCargo(def.production);
    const consumes = hasCargo(def.consumption);
    if (!produces && !consumes) continue;
    const pos = parseKey(key);
    if (!pos || route(key, pos).key !== target) continue;
    if (produces) producers++;
    if (consumes) consumers++;
  }
  return { producers, consumers };
}

function hasCargo(rates: Partial<Record<ResourceType, unknown>> | undefined): boolean {
  if (!rates) return false;
  for (const r in rates) {
    if (r !== 'energy') return true;
  }
  return false;
}

/** Разбор ключа клетки. Локальный, чтобы модуль не зависел от стора. */
function parseKey(key: string): GridCoord | null {
  const comma = key.indexOf(',');
  if (comma <= 0) return null;
  const x = +key.slice(0, comma);
  const y = +key.slice(comma + 1);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}
