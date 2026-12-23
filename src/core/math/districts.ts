/**
 * Система кластеризации зданий (производственные районы)
 * Определяет группы зданий одной категории и применяет бонусы за их концентрацию
 */

import type { Building } from '../gameTypes';
import { hexDistance, offsetToCube } from './hexGeometry';
import { getBuildingCategory } from '../math/proximity';

export type DistrictType = 
  | 'electronics'    // Электронный район (полупроводники, микросхемы, компьютеры)
  | 'military'       // Военный район (оружие, турели, радары)
  | 'space'          // Космический район (ракеты, спутники, корабли)
  | 'research'       // Научный кампус (лаборатории, исследования)
  | 'energy'         // Энергетический район (электростанции)
  | 'production'     // Производственный район (заводы)
  | 'mining';        // Добывающий район (шахты)

export interface District {
  type: DistrictType;
  buildings: Building[];
  centerX: number;
  centerY: number;
  radius: number;
  bonus: number; // Множитель производства для зданий в районе
  description: string;
}

/**
 * Определить тип района по названиям зданий
 */
function determineDistrictType(buildings: Building[]): DistrictType | null {
  const categories = new Map<string, number>();
  
  for (const building of buildings) {
    const category = getBuildingCategory(building);
    if (category) {
      categories.set(category, (categories.get(category) || 0) + 1);
    }
  }
  
  // Специальные проверки для определенных типов зданий: по id (он английский) и по имени.
  const names = buildings.map(b => `${b.id} ${b.name}`.toLowerCase());
  
  // Электронный район: полупроводники, микросхемы, компьютеры, дисплеи
  const electronicsKeywords = ['semiconductor', 'circuit', 'computer', 'display', 'полупроводник', 'микросхем', 'компьютер', 'экран'];
  const electronicsCount = names.filter(n => electronicsKeywords.some(k => n.includes(k))).length;
  if (electronicsCount >= 3) return 'electronics';
  
  // Военный район
  if ((categories.get('military') || 0) >= 3) return 'military';
  
  // Космический район
  if ((categories.get('space') || 0) >= 3) return 'space';
  
  // Научный кампус
  if ((categories.get('research') || 0) >= 3) return 'research';
  
  // Энергетический район
  if ((categories.get('energy') || 0) >= 4) return 'energy';
  
  // Производственный район
  if ((categories.get('production') || 0) >= 5) return 'production';
  
  // Добывающий район
  if ((categories.get('mining') || 0) >= 4) return 'mining';
  
  return null;
}

/**
 * Вычислить бонус для района на основе количества и типа зданий
 */
/**
 * Потолок множителя по типу района. Вынесено из calculateDistrictBonus, потому что нужно
 * снаружи: «идеальный район» в достижениях — это район, чей бонус дошёл до потолка
 * (см. isDistrictMaxed). Раньше этого понятия не существовало, и достижение «Перфекционист»
 * было недостижимо (bigplan.md, пункт 11).
 */
export const DISTRICT_MAX_MULTIPLIER: Record<DistrictType, number> = {
  electronics: 1.5,    // Макс +50%
  military: 1.4,       // Макс +40%
  space: 1.6,          // Макс +60%
  research: 1.8,       // Макс +80%
  energy: 1.3,         // Макс +30%
  production: 1.3,     // Макс +30%
  mining: 1.4,         // Макс +40%
};

function calculateDistrictBonus(type: DistrictType, buildingCount: number): number {
  const baseBonus = {
    electronics: 0.05,   // +5% за здание
    military: 0.04,      // +4% за здание
    space: 0.06,         // +6% за здание
    research: 0.08,      // +8% за здание
    energy: 0.03,        // +3% за здание
    production: 0.03,    // +3% за здание
    mining: 0.04,        // +4% за здание
  };

  const bonus = baseBonus[type];
  const multiplier = 1 + bonus * (buildingCount - 2); // -2 потому что бонус начинается с 3 зданий

  // Ограничиваем максимальный бонус
  return Math.min(multiplier, DISTRICT_MAX_MULTIPLIER[type]);
}

/**
 * Район «идеальный» — его бонус упёрся в потолок для своего типа.
 * Сравнение с допуском: bonus считается через умножение, точное равенство с 1.5 ненадёжно.
 */
export function isDistrictMaxed(district: District): boolean {
  return district.bonus >= DISTRICT_MAX_MULTIPLIER[district.type] - 1e-9;
}

/**
 * Получить описание района
 */
function getDistrictDescription(type: DistrictType, bonus: number): string {
  const bonusPercent = ((bonus - 1) * 100).toFixed(0);
  
  const descriptions = {
    electronics: `🔬 Электронный район: +${bonusPercent}% к производству электроники`,
    military: `⚔️ Военный комплекс: +${bonusPercent}% к производству вооружений`,
    space: `🚀 Космопорт: +${bonusPercent}% к производству космической техники`,
    research: `🎓 Научный кампус: +${bonusPercent}% к исследованиям`,
    energy: `⚡ Энергетический узел: +${bonusPercent}% к производству энергии`,
    production: `🏭 Промышленная зона: +${bonusPercent}% к производству`,
    mining: `⛏️ Добывающий сектор: +${bonusPercent}% к добыче`,
  };
  
  return descriptions[type];
}

/**
 * Проверить, принадлежит ли здание к типу района
 */
function isBuildingInDistrict(building: Building, districtType: DistrictType): boolean {
  const category = getBuildingCategory(building);
  const name = `${building.id} ${building.name}`.toLowerCase();
  
  switch (districtType) {
    case 'electronics':
      return ['semiconductor', 'circuit', 'computer', 'display', 'полупроводник', 'микросхем', 'компьютер', 'экран']
        .some(k => name.includes(k));
    
    case 'military':
      return category === 'military';
    
    case 'space':
      return category === 'space';
    
    case 'research':
      return category === 'research';
    
    case 'energy':
      return category === 'energy';
    
    case 'production':
      return category === 'production';
    
    case 'mining':
      return category === 'mining';
    
    default:
      return false;
  }
}

/**
 * Использовать DBSCAN алгоритм для кластеризации зданий
 *
 * ЧИСЛА ВМЕСТО СТРОК (аудит 12.2026, п. 80). Сравнение «каждый с каждым» строило для каждой пары
 * по две строки `"x,y"` и по два объекта cube-координат: на тысяче зданий районы стоили 15 мс и
 * вместе с соседями давали рывок после каждой постройки. Координаты разложены в числовые массивы,
 * сам обход прежний, шаг в шаг: порядок соседей решает, кому достанется здание на границе двух
 * районов, поэтому результат совпадает со старым точно (districts.test.ts сверяет с эталоном).
 */
export function dbscan(buildings: Building[], epsilon: number, minPoints: number): Building[][] {
  const placed = buildings.filter((b) => b.coord);
  const n = placed.length;

  /*
   * Расстояние в шагах по сотам (bigplan.md, пункты 21, 31): max(|dx|, |dy|, |dz|) в
   * cube-координатах. Третья координата — минус сумма двух, хранить её незачем.
   */
  const cubeX = new Int32Array(n);
  const cubeZ = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const { x, z } = offsetToCube(placed[i].coord!.x, placed[i].coord!.y);
    cubeX[i] = x;
    cubeZ[i] = z;
  }

  /*
   * Посещённость — по КЛЕТКЕ, а не по id: в списке одна запись на клетку. Здесь стояло `visited.add(building.id)`, а у пяти
   * майнеров id один на всех: первый помечал посещёнными всех остальных, и район из одинаковых
   * зданий — «добывающий сектор из шахт» — не собирался никогда. Сосед исключался тоже по id,
   * то есть одинаковые здания не считались соседями друг другу вовсе.
   */
  const visited = new Uint8Array(n);

  /** Дописать в `out` соседей здания `i`; `skipVisited` — только ещё не разобранных. */
  const collectNeighbours = (i: number, skipVisited: boolean, out: number[]): void => {
    const x = cubeX[i];
    const z = cubeZ[i];
    for (let j = 0; j < n; j++) {
      if (j === i || (skipVisited && visited[j])) continue;
      const dx = cubeX[j] - x;
      if (dx > epsilon || dx < -epsilon) continue;
      const dz = cubeZ[j] - z;
      if (dz > epsilon || dz < -epsilon) continue;
      const dy = dx + dz;
      if (dy > epsilon || dy < -epsilon) continue;
      out.push(j);
    }
  };

  const clusters: Building[][] = [];

  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    visited[i] = 1;

    const queue: number[] = [];
    collectNeighbours(i, false, queue);
    if (queue.length < minPoints - 1) continue; // -1 потому что само здание в соседи не входит

    // Создать кластер
    const cluster: Building[] = [placed[i]];
    // Очередь читается по индексу: `shift()` сдвигал бы весь хвост на каждом шаге.
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head];
      if (visited[current]) continue;

      visited[current] = 1;
      cluster.push(placed[current]);

      const sizeBefore = queue.length;
      collectNeighbours(current, true, queue);
      // Соседей мало — здание в районе остаётся, но дальше район через него не растёт.
      if (queue.length - sizeBefore < minPoints - 1) queue.length = sizeBefore;
    }

    clusters.push(cluster);
  }

  return clusters;
}

/**
 * Обнаружить все районы на карте
 */
export function detectDistricts(buildingsWithCoords: Building[]): District[] {
  const districts: District[] = [];
  
  // Группируем здания по категориям
  const buildingsByCategory = new Map<string, Building[]>();
  
  for (const building of buildingsWithCoords) {
    const category = getBuildingCategory(building);
    if (!category) continue;
    
    if (!buildingsByCategory.has(category)) {
      buildingsByCategory.set(category, []);
    }
    buildingsByCategory.get(category)!.push(building);
  }
  
  // Кластеризуем здания каждой категории
  const epsilon = 4; // Радиус поиска соседей (клетки)
  const minPoints = 3; // Минимум зданий для формирования района
  
  for (const [, buildings] of buildingsByCategory.entries()) {
    if (buildings.length < minPoints) continue;
    
    const clusters = dbscan(buildings, epsilon, minPoints);
    
    for (const cluster of clusters) {
      const districtType = determineDistrictType(cluster);
      if (!districtType) continue;
      
      // Вычислить центр кластера
      const sumX = cluster.reduce((sum, b) => sum + (b.coord?.x || 0), 0);
      const sumY = cluster.reduce((sum, b) => sum + (b.coord?.y || 0), 0);
      const centerX = sumX / cluster.length;
      const centerY = sumY / cluster.length;
      
      // Вычислить радиус (максимальное расстояние от центра)
      /*
       * Центр кластера — среднее, то есть дробные координаты, а шаговое расстояние определено
       * только между клетками. Поэтому центр округляем до ближайшей клетки и дальше считаем
       * в шагах: район получается правильным гексагональным «диском», а не окружностью,
       * наложенной на сетку с другой геометрией.
       */
      const centerCellX = Math.round(centerX);
      const centerCellY = Math.round(centerY);
      const radius = Math.max(
        ...cluster.map(b =>
          b.coord ? hexDistance(b.coord.x, b.coord.y, centerCellX, centerCellY) : 0,
        )
      );
      
      const bonus = calculateDistrictBonus(districtType, cluster.length);
      const description = getDistrictDescription(districtType, bonus);
      
      districts.push({
        type: districtType,
        buildings: cluster,
        centerX,
        centerY,
        radius: radius + 1, // +1 для небольшого запаса
        bonus,
        description,
      });
    }
  }
  
  return districts;
}

/**
 * Получить бонус района для конкретного здания
 */
export function getDistrictBonusForBuilding(
  building: Building,
  districts: District[]
): { bonus: number; districtType: DistrictType | null } {
  return createDistrictBonusLookup(districts)(building);
}

/**
 * То же для многих зданий подряд: центры районов округлены один раз, а «подходит ли здание
 * району» запоминается по id — это свойство паспорта, у всех шахт оно одно (аудит 12.2026, п. 80).
 */
export function createDistrictBonusLookup(
  districts: District[]
): (building: Building) => { bonus: number; districtType: DistrictType | null } {
  /** Подходит ли здание (по id) району этого типа. */
  const fitsByType = new Map<DistrictType, Map<string, boolean>>();
  const zones = districts.map((district) => {
    let fits = fitsByType.get(district.type);
    if (!fits) {
      fits = new Map();
      fitsByType.set(district.type, fits);
    }
    return { district, fits, x: Math.round(district.centerX), y: Math.round(district.centerY) };
  });
  const fitsZone = (building: Building, { fits, district }: (typeof zones)[number]): boolean => {
    let known = fits.get(building.id);
    if (known === undefined) {
      known = isBuildingInDistrict(building, district.type);
      fits.set(building.id, known);
    }
    return known;
  };

  return (building) => {
    if (!building.coord) return { bonus: 1, districtType: null };
    const { x, y } = building.coord;

    // Проверяем, находится ли здание в каком-либо районе
    for (const zone of zones) {
      // Тот же шаговый метрик, что и при расчёте радиуса — иначе проверка и построение
      // района жили бы в разных геометриях.
      if (hexDistance(x, y, zone.x, zone.y) <= zone.district.radius && fitsZone(building, zone)) {
        return { bonus: zone.district.bonus, districtType: zone.district.type };
      }
    }

    return { bonus: 1, districtType: null };
  };
}
