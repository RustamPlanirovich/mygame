/**
 * РАЗБОР ЗДАНИЙ НА ВЫРАБОТАННОЙ ЖИЛЕ — одна сумма и одно действие на карточку и на список «Здания» (bigplan 77).
 * Без вопроса: работать такое здание уже не будет.
 */
import { planDemolition } from '../core/systems/demolition';
import { RUIN_REFUND_MAX, RUIN_REFUND_MIN } from '../core/systems/deposits';
import { activeGridOf } from '../core/systems/activeGrid';
import { formatRefundRange } from '../core/systems/confirmTexts';
import { demolitionCostOf, demolitionOptionsOf, useGameStore } from './gameStore';

/** «Сталь 75–150, кредиты 300–600»: долю бросает кубик при разборе. '' — вернётся ничего. */
export function ruinRefundText(keys: string[]): string {
  const state = useGameStore.getState();
  const plan = (ruinRefundRate: number) => planDemolition(
    keys, activeGridOf(state).grid.tiles, state.buildings, demolitionCostOf,
    { ...demolitionOptionsOf(state), ruinRefundRate },
  );
  return formatRefundRange(plan(RUIN_REFUND_MIN), plan(RUIN_REFUND_MAX));
}

export function clearRuins(keys: string[]): void {
  useGameStore.getState().removeBuildingsAt(keys.map((key) => {
    const [x, y] = key.split(',').map(Number);
    return { x, y };
  }));
}
