/**
 * Вспомогательные функции для работы с близостью в игровом стейте
 */

import type { Building, GridCoord, ProximityRule } from '../core/gameTypes';
import { 
  getAdjacentBuildings, 
  calculateProximityBonus, 
  effectiveNeighbourCount,
  getTotalProximityMultiplier,
  matchesProximityRule,
  proximityRuleMultiplier,
  evaluatePlacementQuality 
} from '../core/math/proximity';
import { createDistrictBonusLookup, detectDistricts } from '../core/math/districts';
import { createHexCellIndex } from '../core/math/hexCellIndex';

// Кэш для proximity вычислений
let proximityCache: {
  tilesRef: Record<string, string>;
  tilesCount: number;
  /** Здания, из которых посчитан результат. */
  buildingsRef: Building[];
  result: Building[];
} | null = null;

/*
 * Здания — тоже часть ключа. Раньше кэш сбрасывался только по клеткам и отдавал копии зданий
 * со старыми определениями: после правки каталога из редактора игры (core/tuning) тик жил бы
 * по прежним ставкам до первой постройки, а после улучшения — со старым уровнем.
 *
 * Результат тоже считается «своим» входом: тик записывает его обратно в state.buildings и на
 * следующем шаге передаёт сюда же. Сравнение только со входом промахивалось бы каждый тик.
 */
function buildingsChanged(buildings: Building[]): boolean {
  if (!proximityCache) return true;
  return proximityCache.buildingsRef !== buildings && proximityCache.result !== buildings;
}

/**
 * ОПТИМИЗАЦИЯ: Быстрая проверка изменений без JSON.stringify
 * Проверяем по ссылке и количеству элементов
 */
function tilesChanged(tiles: Record<string, string>): boolean {
  if (!proximityCache) return true;
  if (proximityCache.tilesRef === tiles) return false;
  
  // Быстрая проверка по количеству
  const count = Object.keys(tiles).length;
  if (proximityCache.tilesCount !== count) return true;
  
  // Ссылка изменилась, но количество то же - считаем что изменилось
  // (Zustand создаёт новый объект при любом изменении)
  return true;
}

/**
 * Парсинг ключа тайла в координаты
 */
export function parseTileKey(key: string): GridCoord | null {
  const match = key.match(/^(-?\d+),(-?\d+)$/);
  if (!match) return null;
  return { x: parseInt(match[1]), y: parseInt(match[2]) };
}

/**
 * Создание ключа тайла из координат
 */
export function makeTileKey(x: number, y: number): string {
  return `${x},${y}`;
}

/**
 * Получить список всех зданий с их координатами из сетки
 */
export function getBuildingsWithCoordinates(
  buildings: Building[],
  tiles: Record<string, string>
): Building[] {
  const buildingsMap = new Map(buildings.map(b => [b.id, b]));
  const result: Building[] = [];
  
  for (const [tileKey, buildingId] of Object.entries(tiles)) {
    const building = buildingsMap.get(buildingId);
    if (!building) continue;
    
    const coord = parseTileKey(tileKey);
    if (!coord) continue;
    
    // Создаем копию здания с координатами
    result.push({
      ...building,
      coord,
    });
  }
  
  return result;
}

/**
 * Обновить множители близости для всех зданий на сетке
 * Теперь также учитывает бонусы от производственных районов
 * ОПТИМИЗАЦИЯ: Кэширует результаты если сетка не изменилась
 */
export function updateAllProximityMultipliers(
  buildings: Building[],
  tiles: Record<string, string>
): Building[] {
  // ОПТИМИЗАЦИЯ: Быстрая проверка без JSON.stringify
  if (!tilesChanged(tiles) && !buildingsChanged(buildings)) {
    return proximityCache!.result;
  }
  
  // Получаем здания с координатами
  const buildingsWithCoords = getBuildingsWithCoordinates(buildings, tiles);

  // Обнаруживаем районы
  const districts = detectDistricts(buildingsWithCoords);

  /*
   * СОСЕДИ — ПОИСКОМ ПО КЛЕТКАМ (аудит 12.2026, п. 80). Раньше для каждого здания перебирались все
   * остальные, и вместе с районами это давало рывок после каждой постройки: шаг 31 → 165 мс на
   * тысяче зданий. Множителю нужны не сами соседи, а их число, поэтому на правило заводится
   * таблица «какие здания каталога подходят», а клетки в радиусе берутся из индекса.
   */
  const indexById = new Map(buildings.map((b, i) => [b.id, i]));
  const cells = createHexCellIndex();
  for (const { id, coord } of buildingsWithCoords) cells.set(coord!.x, coord!.y, indexById.get(id)!);

  const matchesOf = new Map<ProximityRule, Uint8Array>();
  const matchesFor = (rule: ProximityRule): Uint8Array => {
    let matches = matchesOf.get(rule);
    if (!matches) {
      matches = Uint8Array.from(buildings, (b) => (matchesProximityRule(b, rule) ? 1 : 0));
      matchesOf.set(rule, matches);
    }
    return matches;
  };

  const districtBonusOf = createDistrictBonusLookup(districts);

  // Сумма и число множителей по зданию каталога: игроку и тику нужен средний по всем его клеткам.
  const totals = new Map<string, { sum: number; count: number }>();

  for (const building of buildingsWithCoords) {
    const { x, y } = building.coord!;

    // Бонусы от близости
    let proximityMultiplier = 1;
    for (const rule of building.proximityRules ?? []) {
      const count = effectiveNeighbourCount(rule, cells.countAround(x, y, rule.radius, matchesFor(rule)));
      if (count > 0) proximityMultiplier *= proximityRuleMultiplier(rule, count);
    }

    // Бонусы от районов
    const multiplier = proximityMultiplier * districtBonusOf(building).bonus;

    const total = totals.get(building.id);
    if (total) {
      total.sum += multiplier;
      total.count++;
    } else {
      totals.set(building.id, { sum: multiplier, count: 1 });
    }
  }

  // Возвращаем обновленные здания
  const updatedBuildings = buildings.map((b) => {
    const total = totals.get(b.id);
    return { ...b, proximityMultiplier: total ? total.sum / total.count : 1 };
  });

  // Сохраняем в кэш
  proximityCache = {
    tilesRef: tiles,
    tilesCount: Object.keys(tiles).length,
    buildingsRef: buildings,
    result: updatedBuildings,
  };
  
  return updatedBuildings;
}

/**
 * Получить множитель близости для конкретного тайла
 */
export function getProximityMultiplierForTile(
  x: number,
  y: number,
  building: Building,
  tiles: Record<string, string>,
  buildings: Building[]
): number {
  if (!building.proximityRules || building.proximityRules.length === 0) {
    return 1;
  }
  
  const buildingsWithCoords = getBuildingsWithCoordinates(buildings, tiles);
  const maxRadius = Math.max(...building.proximityRules.map(r => r.radius));
  const neighbors = getAdjacentBuildings(x, y, maxRadius, buildingsWithCoords);
  const bonuses = calculateProximityBonus(
    { ...building, coord: { x, y } },
    neighbors,
    building.proximityRules
  );
  
  return getTotalProximityMultiplier(bonuses);
}

export { evaluatePlacementQuality, detectDistricts };
export type { District, DistrictType } from '../core/math/districts';
