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
 */

import { BASE_SHIELD_ID, BASE_TURRET_ID } from './baseDefenseStatus';
import { PLATFORM_ARMOR_IDS, PLATFORM_SHIELD_IDS, PLATFORM_TURRET_IDS } from './platformDefense';

export type DefenseGrid = 'base' | 'platform';

const BASE_ONLY: ReadonlySet<string> = new Set([BASE_TURRET_ID, BASE_SHIELD_ID]);
const PLATFORM_ONLY: ReadonlySet<string> = new Set<string>([
  ...PLATFORM_TURRET_IDS,
  ...PLATFORM_SHIELD_IDS,
  ...PLATFORM_ARMOR_IDS,
]);

/** Единственная сетка, где здание работает; null — работает везде. */
export function defenseGridOf(buildingId: string): DefenseGrid | null {
  if (BASE_ONLY.has(buildingId)) return 'base';
  if (PLATFORM_ONLY.has(buildingId)) return 'platform';
  return null;
}

/** Можно ли ставить здание на эту сетку. */
export function canPlaceOnGrid(buildingId: string, grid: DefenseGrid): boolean {
  const only = defenseGridOf(buildingId);
  return only === null || only === grid;
}
