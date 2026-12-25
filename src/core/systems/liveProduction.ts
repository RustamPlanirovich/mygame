/**
 * ГРАФ ПРОИЗВОДСТВА ДЛЯ ВСЕХ, КТО ЕГО ПОКАЗЫВАЕТ: «Цепочки», аналитика, подпись «держит» в шапке.
 *
 * Аналитика и шапка считали производство второй формулой — паспорт × число зданий, без уровней,
 * режимов, остановленных клеток и энергосети, — и называли узким местом то, чего хватает (аудит
 * 12.2026, п. 168). Теперь у всех один расчёт, `productionGraph.ts`.
 *
 * Обход поля дорогой, поэтому прошлый результат живёт между вызовами; ключ — всё, из чего он
 * посчитан, и сбрасывать его руками не нужно.
 */

import { chapterPrestigeOf, isSectionOpen } from '../constants/chapters';
import type { GameState } from '../gameTypes';
import { isDepositExhausted, requiredDepositForBuilding } from './deposits';
import { energyByBuilding, energyNet } from './energyBalance';
import { baseOutputMeter, borrowGains } from './outputMeter';
import { applyLiveData, buildFieldGraph, type ProductionGraph } from './productionGraph';
import { isTradeable } from './spotMarket';
import { isStorageFull } from './storageAlarm';
import { supplyAdvice, type SupplyState } from './supplyAdvice';

export type LiveProductionState = SupplyState & Pick<
  GameState,
  'resources' | 'energyProduction' | 'energyConsumption' | 'energyDemonRent' | 'energyOther' | 'energyFlow' | 'energyEfficiency'
>;

/**
 * Клетки с выработанной жилой одной строкой. Строка, а не набор: запасы меняются каждый шаг, а
 * граф пересчитывается, только когда жила действительно кончилась.
 */
function exhaustedKey({ grid }: LiveProductionState): string {
  const reserves = grid.depositReserves;
  if (!reserves) return '';
  const exhausted: string[] = [];
  for (const key in grid.tiles) {
    if (requiredDepositForBuilding(grid.tiles[key]) && isDepositExhausted(reserves, key)) exhausted.push(key);
  }
  return exhausted.sort().join(';');
}

let cached: { deps: readonly unknown[]; field: ProductionGraph } | null = null;

/** Мощность поля: сколько здания выпустят, если им ничего не мешает. Общая для всех, менять нельзя. */
export function fieldProduction(state: LiveProductionState): ProductionGraph {
  const { grid, buildings } = state;
  const exhausted = exhaustedKey(state);
  // Меняются при постройке, сносе, улучшении, смене режима или бонусов — не на каждом шаге.
  const deps = [
    grid.tiles,
    buildings,
    grid.tileLevels,
    grid.tileEvolutionLevels,
    grid.tileSettings,
    grid.tileDisabled,
    grid.tileJobs,
    grid.deposits,
    grid.width,
    grid.height,
    exhausted,
    baseOutputMeter.version,
  ];
  if (cached && deps.every((dep, i) => dep === cached!.deps[i])) return cached.field;
  const field = buildFieldGraph({
    ...grid,
    buildings,
    exhaustedTiles: new Set(exhausted ? exhausted.split(';') : []),
    meter: baseOutputMeter,
  });
  cached = { deps, field };
  return field;
}

/** Простой клетки, который граф поля не показывает: она в нём просто отсутствует. */
export type IdleReason = 'offgrid' | 'ruined';

export interface IdleField {
  /** Мощность поля, если эту причину убрать. */
  field: ProductionGraph;
  /** Сколько клеток стоит из-за неё. */
  tiles: number;
  /** Здания этих клеток: где их больше — первыми. */
  rows: { key: string; label: string; tiles: number }[];
}

const idleFields = new WeakMap<ProductionGraph, Record<IdleReason, IdleField | null>>();

/**
 * Поле, каким оно было бы с этими клетками в работе. Шапка писала «держит: Титан», пока одиннадцать зданий
 * стояли вне энергосети: потеряно было вчетверо больше, но в сравнении причин их не было вовсе (bigplan 77).
 * Поле меняется редко — второй расчёт живёт, пока живо первое.
 */
export function idleField(state: LiveProductionState, reason: IdleReason): IdleField | null {
  const field = fieldProduction(state);
  let known = idleFields.get(field);
  if (!known) idleFields.set(field, (known = { offgrid: buildIdle(state, field, 'offgrid'), ruined: buildIdle(state, field, 'ruined') }));
  return known[reason];
}

function buildIdle(state: LiveProductionState, field: ProductionGraph, reason: IdleReason): IdleField | null {
  const { grid, buildings } = state;
  const exhausted = exhaustedKey(state);
  const counts = new Map<string, { key: string; label: string; tiles: number }>();
  if (reason === 'offgrid') {
    // Одно здание числится в узле каждого своего ресурса, клеток у него везде одинаково.
    for (const node of field.values()) for (const { key, label, tiles } of node.unpowered) counts.set(key, { key, label, tiles });
  } else {
    for (const key of exhausted ? exhausted.split(';') : []) {
      const building = buildings.find((b) => b.id === grid.tiles[key]);
      if (!building || grid.tileDisabled?.[key] || grid.tileJobs?.[key]) continue;
      const row = counts.get(building.id);
      if (row) row.tiles += 1;
      else counts.set(building.id, { key: building.id, label: building.name, tiles: 1 });
    }
  }
  if (counts.size === 0) return null;
  const rows = [...counts.values()].sort((a, b) => b.tiles - a.tiles || a.label.localeCompare(b.label, 'ru'));
  return {
    tiles: rows.reduce((sum, row) => sum + row.tiles, 0),
    rows,
    field: buildFieldGraph({
      ...grid,
      buildings,
      // Без размера поля покрытие не проверяется: все клетки считаются запитанными.
      ...(reason === 'offgrid' ? { width: undefined, height: undefined } : {}),
      exhaustedTiles: new Set(reason === 'offgrid' && exhausted ? exhausted.split(';') : []),
      meter: borrowGains(baseOutputMeter, grid.tiles),
    }),
  };
}

export interface FieldPower {
  /** Доля энергосети, 0..1. */
  efficiency: number;
  /** Здания, которые дают энергию. */
  stations: ReadonlySet<string>;
  /** Доля мощности каждого здания, если сеть работает на `efficiency`. */
  powerOf: (efficiency: number) => (key: string) => number;
}

/**
 * Какую долю мощности зданиям даёт энергосеть. Станцию нехватка не режет, зато полный накопитель
 * убавляет её вместе с топливом (energyBalance.generation): без этого газ на складе считался бы
 * съеденным целиком.
 */
export function fieldPower(state: LiveProductionState): FieldPower {
  const stations = new Set(state.buildings.filter((b) => b.production?.energy?.gt(0)).map((b) => b.id));
  const made = state.energyProduction.toNumber();
  const stock = state.resources.energy;
  let generation = 1;
  if (made > 0 && stock && isStorageFull(stock)) {
    const spare = energyNet(state).toNumber();
    if (spare > 0) generation = Math.max(0, 1 - spare / made);
  }
  return {
    efficiency: Math.max(0, Math.min(1, state.energyEfficiency)),
    stations,
    powerOf: (efficiency) => (key) => (stations.has(key) ? generation : efficiency),
  };
}

/** Ставки поля, сверенные с тем, что сейчас на складе и в энергосети. */
export function liveProductionGraph(state: LiveProductionState): ProductionGraph {
  const { efficiency, powerOf } = fieldPower(state);
  const graph = applyLiveData(fieldProduction(state), {
    resources: state.resources,
    energyProduction: state.energyProduction,
    energyConsumption: state.energyConsumption,
    energyDemonRent: state.energyDemonRent,
    energyOther: state.energyOther,
    energyRows: energyByBuilding(state.grid.tiles, state.energyFlow?.tiles ?? {}, state.buildings),
    power: powerOf(efficiency),
  });
  // Совет ищут только для того, что тратят, но не делают: таких узлов единицы.
  const isMarketOpen = isSectionOpen('market', chapterPrestigeOf(state), state.scenario);
  for (const node of graph.values()) {
    node.sellable = isMarketOpen && isTradeable(node.resource);
    if (node.resource === 'energy' || node.producers.length > 0 || node.consumption.lte(0)) continue;
    const { text, place, short } = supplyAdvice(node.resource, state);
    node.supply = text;
    node.supplyShort = short;
    node.supplyPlace = place ?? undefined;
  }
  return graph;
}
