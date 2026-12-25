/**
 * ГДЕ ОБОРОНА РАБОТАЕТ (bigplan 52).
 *
 * У базы и у орбитальной платформы разные боевые блоки, и каждый считает только «свои»
 * здания: базу защищают `turret_mk1` и `shield_mk1` (baseDefenseStatus.ts), платформу —
 * турели, щитовые генераторы и бронепластины платформы (platformDefense.ts). Поставить при
 * этом можно было что угодно куда угодно: «Защитная турель» на базе стояла, тянула энергию
 * и не стреляла ни разу, базовая турель на платформе — так же. Игрок видел здание в разделе
 * «Оборона» и не имел ни одного способа узнать, что оно здесь бесполезно.
 *
 * Поэтому правило одно на панель стройки, на само действие постройки и на инспектор: здание
 * обороны ставится только на ту сетку, чей бой его считает.
 *
 * Радара здесь нет сознательно: он работает на обеих сетках — на базе наводит `turret_mk1`
 * по соседству (proximityRules.ts), на платформе прибавляет урон всем её турелям.
 *
 * То же правило — для зданий, которым на платформе нечего делать (bigplan 77): очки, влияние и кредиты
 * считаются по клеткам базы, место на складе, радиус сети и соседство — тоже. «Политический Центр» брал с
 * платформы энергию и не приносил ни единицы влияния, хотя каталог обещал +0.20/с. Уже поставленные не
 * сносим: в окне здания написано, что здесь оно не действует.
 */

import { BASE_SHIELD_ID, BASE_TURRET_ID } from './baseDefenseStatus';
import { isCurrencyBuilding } from '../production/currencyRates';
import { PLATFORM_ARMOR_IDS, PLATFORM_SHIELD_IDS, PLATFORM_TURRET_IDS } from './platformDefense';

export type DefenseGrid = 'base' | 'platform';

const BASE_ONLY: ReadonlySet<string> = new Set([BASE_TURRET_ID, BASE_SHIELD_ID]);
const PLATFORM_ONLY: ReadonlySet<string> = new Set<string>([
  ...PLATFORM_TURRET_IDS,
  ...PLATFORM_SHIELD_IDS,
  ...PLATFORM_ARMOR_IDS,
]);

/** Склады, подстанция и ускорители: вместимость, сеть и соседство есть только у базы. */
const BASE_SUPPORT: ReadonlySet<string> = new Set([
  'battery_mk1',
  'energy_storage_mk1',
  'warehouse_mk1',
  'advanced_warehouse_mk1',
  'logistics_hub_mk1',
  'power_substation_mk1',
  'resource_accelerator_mk1',
  'cooling_system_mk1',
]);

const idleOnPlatform = (id: string): boolean => isCurrencyBuilding(id) || BASE_SUPPORT.has(id);

/** Единственная сетка, где здание работает; null — работает везде. */
export function defenseGridOf(buildingId: string): DefenseGrid | null {
  if (BASE_ONLY.has(buildingId) || idleOnPlatform(buildingId)) return 'base';
  if (PLATFORM_ONLY.has(buildingId)) return 'platform';
  return null;
}

/** Можно ли ставить здание на эту сетку. */
export function canPlaceOnGrid(buildingId: string, grid: DefenseGrid): boolean {
  const only = defenseGridOf(buildingId);
  return only === null || only === grid;
}

/** Почему здесь нельзя — одними словами в каталоге, на карте и в отказе. null — можно. */
export function gridRefusal(building: { id: string; name: string }, grid: DefenseGrid): string | null {
  if (canPlaceOnGrid(building.id, grid)) return null;
  if (grid === 'base') return `${building.name} работает только на орбитальной платформе.`;
  return idleOnPlatform(building.id)
    ? `${building.name} на платформе ничего не даёт — ставьте на базе.`
    : `${building.name} защищает только главную базу — на платформе ставьте оборону платформы.`;
}

/** То же про здание, которое на чужой сетке уже стоит: в старых сейвах такие остались. */
export function strayBuildingText(id: string, grid: DefenseGrid): string | null {
  if (canPlaceOnGrid(id, grid)) return null;
  if (grid === 'base') return 'Это оборона орбитальной платформы: бой базы её не учитывает. Снесите и поставьте на платформе.';
  return idleOnPlatform(id)
    ? 'На платформе это здание ничего не даёт, только тратит энергию. Снесите и поставьте на базе.'
    : 'Это оборона главной базы: бой платформы её не учитывает. Снесите и поставьте на базе.';
}
