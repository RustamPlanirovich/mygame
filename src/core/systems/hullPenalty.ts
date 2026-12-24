/**
 * РАЗБИТЫЙ КОРПУС РЕЖЕТ ВЫПУСК — один расчёт на шаг игры и на экраны (bigplan 71).
 *
 * Целый корпус — множитель 1, прочность на нуле — вычитается весь предел из редактора игры.
 */

import type { CombatState } from '../gameTypes';
import { BASE_DAMAGE_PRODUCTION_PENALTY_MAX } from '../constants/combatParams';

export function hullOutputMultiplier(combat: Pick<CombatState, 'baseHp' | 'baseMaxHp'>): number {
  if (combat.baseMaxHp.lte(0)) return 1;
  const ratio = Math.max(0, Math.min(1, Number(combat.baseHp.div(combat.baseMaxHp).toString())));
  return 1 - (1 - ratio) * BASE_DAMAGE_PRODUCTION_PENALTY_MAX.get();
}
