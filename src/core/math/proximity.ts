/**
 * Утилиты для расчета близости и синергии зданий
 */

import type { Building, BuildingType } from '../gameTypes';
import { hexDistance } from './hexGeometry';
import { buildingCategory, type BuildingPassport } from '../constants/buildCategories';

export type ProximityRuleType = 'bonus' | 'penalty' | 'required' | 'incompatible';

export interface ProximityRule {
  type: ProximityRuleType;
  // Тип здания, на который действует правило
  targetBuildingType?: BuildingType | BuildingType[];
  // Категория зданий (альтернатива targetBuildingType)
  targetCategory?: 'mining' | 'energy' | 'production' | 'military' | 'research' | 'space' | 'storage';
  // Радиус действия (в клетках)
  radius: number;
  // Множитель производства (1.0 = без изменений, 1.2 = +20%, 0.8 = -20%)
  multiplier: number;
  // Минимальное количество соседних зданий для активации
  minCount?: number;
  // Максимальное количество соседних зданий (для ограничения бонусов)
  maxCount?: number;
  // Описание эффекта для UI
  description: string;
}

export interface ProximityBonus {
  source: string; // ID здания-источника бонуса
  multiplier: number; // Множитель производства
  description: string;
}

/**
 * Получить все здания в радиусе от заданной позиции
 */
export function getAdjacentBuildings(
  x: number,
  y: number,
  radius: number,
  buildings: Building[]
): Building[] {
  /*
   * Расстояние считается в шагах по сотам (bigplan.md, пункты 21, 31, 50).
   *
   * Здесь было `Math.sqrt(dx*dx + dy*dy)` — евклидово расстояние по (x, y). На гексагональных
   * картах это давало неверное соседство: клетки хранятся в
   * offset-координатах, у нечётных столбцов есть сдвиг на полряда, поэтому одинаковая разность
   * координат означает разное фактическое расстояние. Часть соседей терялась, часть
   * учитывалась ошибочно — то есть все правила близости на hex-картах работали не так.
   */
  return buildings.filter(building => {
    if (!building.coord) return false;
    const distance = hexDistance(building.coord.x, building.coord.y, x, y);
    return distance <= radius && distance > 0; // Исключаем само здание (distance > 0)
  });
}

/*
 * Здесь были getManhattanDistance и getEuclideanDistance. Оба удалены (bigplan.md, пункты 21, 31):
 * ими никто не пользовался, а на гексагональных картах любая из этих метрик по (x, y) даёт
 * неверное расстояние — оставлять их значит оставлять готовую ловушку для следующей правки.
 * Единственный правильный способ — hexDistance из core/math/hexGeometry.
 */

/** Категория соседа в правилах близости и районах. */
export type ProximityCategory = NonNullable<ProximityRule['targetCategory']>;

/** Космос отдельной вкладки строительства не имеет — узнаём его по id (ids каталога английские). */
const SPACE_ID = /rocket|space|satellite|spaceship|colony|launch/;

/**
 * Категория здания для правил близости и районов — по паспорту здания, а не по названию.
 *
 * Здесь искались подстроки «mine», «factory», «plant» в `building.name`, а имена в каталоге
 * русские: ни одно здание не попадало ни в одну категорию, и правила вида «+10 % за завод
 * рядом» и районы не срабатывали никогда. Паспортная категория та же, что у вкладок панели
 * строительства (core/constants/buildCategories), — игрок видит одну классификацию везде.
 */
export function getBuildingCategory(building: BuildingPassport): ProximityCategory | null {
  if (SPACE_ID.test(building.id)) return 'space';
  switch (buildingCategory(building)) {
    case 'energy':
      return 'energy';
    case 'mining':
      return 'mining';
    case 'processing':
      return 'production';
    case 'defense':
      return 'military';
    case 'science':
      return 'research';
    case 'storage':
      return 'storage';
    default:
      return null;
  }
}

/**
 * Проверить, соответствует ли здание правилу близости
 */
export function matchesProximityRule(building: Building, rule: ProximityRule): boolean {
  // Проверка по типу здания — по id: имена локализованы, а правила ключены id (proximityRules.ts).
  if (rule.targetBuildingType) {
    const types = Array.isArray(rule.targetBuildingType) 
      ? rule.targetBuildingType 
      : [rule.targetBuildingType];
    if (!types.includes(building.id as BuildingType)) {
      return false;
    }
  }
  
  // Проверка по категории
  if (rule.targetCategory) {
    const category = getBuildingCategory(building);
    if (category !== rule.targetCategory) {
      return false;
    }
  }
  
  return true;
}

/** Сколько соседей правило засчитает; 0 — правило не сработало (соседей меньше minCount). */
export function effectiveNeighbourCount(rule: ProximityRule, count: number): number {
  if (count < (rule.minCount || 1)) return 0;
  return Math.min(count, rule.maxCount || Infinity);
}

/** Множитель правила при `effectiveCount` засчитанных соседях. */
export function proximityRuleMultiplier(rule: ProximityRule, effectiveCount: number): number {
  if (rule.type === 'bonus') {
    // Бонусы складываются аддитивно: 1.2 + 1.2 = 1.4 (не 1.44)
    return 1 + (rule.multiplier - 1) * effectiveCount;
  }
  if (rule.type === 'penalty') {
    // Штрафы также аддитивно, но не ниже 0
    return Math.max(0, 1 - (1 - rule.multiplier) * effectiveCount);
  }
  return 1;
}

/**
 * Правило словами. Место для числа в описании — «({count})»: каталог и инспектор показывали его как есть
 * или буквой «(N)» (bigplan 73). `count` — сколько соседей правило засчитало.
 */
export const ruleText = (rule: Pick<ProximityRule, 'description'>, count?: number): string =>
  rule.description.replace(' ({count})', count === undefined ? '' : ` — засчитано: ${count}`);

/**
 * Вычислить бонусы/штрафы от близости для конкретного здания
 */
export function calculateProximityBonus(
  building: Building,
  neighbors: Building[],
  rules?: ProximityRule[]
): ProximityBonus[] {
  if (!rules || rules.length === 0) return [];
  
  const bonuses: ProximityBonus[] = [];
  const self = building.coord;
  
  for (const rule of rules) {
    /*
     * Соседей передают на МАКСИМАЛЬНЫЙ радиус из всех правил здания, а у каждого правила свой:
     * без этой проверки «затенение вплотную» (радиус 1) считало заводы в трёх клетках.
     */
    const inRadius = self
      ? neighbors.filter(
          (n) => n.coord && hexDistance(n.coord.x, n.coord.y, self.x, self.y) <= rule.radius,
        )
      : neighbors;
    // Найти здания, соответствующие правилу
    const matchingNeighbors = inRadius.filter(n => matchesProximityRule(n, rule));
    
    // Сколько из них засчитать
    const effectiveCount = effectiveNeighbourCount(rule, matchingNeighbors.length);
    if (effectiveCount > 0) {
      bonuses.push({
        source: `proximity_rule_${rule.targetBuildingType || rule.targetCategory}`,
        multiplier: proximityRuleMultiplier(rule, effectiveCount),
        description: ruleText(rule, effectiveCount),
      });
    }
  }
  
  return bonuses;
}

/**
 * Получить общий множитель производства с учетом всех бонусов
 */
export function getTotalProximityMultiplier(bonuses: ProximityBonus[]): number {
  if (bonuses.length === 0) return 1;
  
  // Перемножаем все множители
  return bonuses.reduce((total, bonus) => total * bonus.multiplier, 1);
}

/**
 * Оценить качество размещения здания (для визуализации)
 * Возвращает: 'optimal' | 'good' | 'neutral' | 'warning' | 'critical'
 */
export function evaluatePlacementQuality(
  x: number,
  y: number,
  buildingName: string,
  buildings: Building[],
  rules?: ProximityRule[]
): { quality: string; multiplier: number; warnings: string[] } {
  if (!rules || rules.length === 0) {
    return { quality: 'neutral', multiplier: 1, warnings: [] };
  }
  
  const warnings: string[] = [];
  
  // Создаем временное здание для расчета (используем as Building для упрощения)
  const tempBuilding = {
    name: buildingName,
    coord: { x, y },
  } as Building;
  
  // Получаем соседей
  const maxRadius = Math.max(...rules.map(r => r.radius));
  const neighbors = getAdjacentBuildings(x, y, maxRadius, buildings);
  
  // Вычисляем бонусы
  const bonuses = calculateProximityBonus(tempBuilding, neighbors, rules);
  const multiplier = getTotalProximityMultiplier(bonuses);
  
  // Проверяем критичные правила
  for (const rule of rules) {
    if (rule.type === 'required') {
      const matchingNeighbors = neighbors.filter(n => matchesProximityRule(n, rule));
      if (matchingNeighbors.length === 0) {
        warnings.push(`⚠️ ${ruleText(rule)}`);
      }
    }
    
    if (rule.type === 'incompatible') {
      const matchingNeighbors = neighbors.filter(n => matchesProximityRule(n, rule));
      if (matchingNeighbors.length > 0) {
        warnings.push(`🚫 ${ruleText(rule)}`);
      }
    }
  }
  
  // Определяем качество
  let quality = 'neutral';
  if (warnings.length > 0) {
    quality = 'critical';
  } else if (multiplier >= 1.3) {
    quality = 'optimal';
  } else if (multiplier >= 1.1) {
    quality = 'good';
  } else if (multiplier <= 0.8) {
    quality = 'warning';
  }
  
  return { quality, multiplier, warnings };
}
