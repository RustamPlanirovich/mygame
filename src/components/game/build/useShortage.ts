import { useMemo } from 'react';
import type Decimal from 'break_eternity.js';
import type { GameState, ResourceType } from '../../../core/gameTypes';
import { D } from '../../../core/math/format';
import { shortageOf, type Shortage } from '../../../core/systems/placement';
import { useGameStore } from '../../../features/gameStore';

export type Cost = Partial<Record<ResourceType, Decimal>>;

const NOTHING = D(0);

/** Цена против склада базы и кошелька прямо сейчас. */
export function shortageNow(cost: Cost, credits: Decimal, state: GameState = useGameStore.getState()): Shortage {
  const { resources, currency } = state;
  return shortageOf(cost, credits, (r) => ({ held: resources[r]?.amount ?? NOTHING, cap: resources[r]?.max ?? NOTHING }), currency.credits);
}

/** Чего не хватает — без чисел: «ore,steel!,credits», «!» — на склад столько не поместится. '' — хватает. */
function lackKey(cost: Cost, credits: Decimal, state: GameState): string {
  let key = '';
  for (const [res, need] of Object.entries(cost) as Array<[ResourceType, Decimal]>) {
    const stock = state.resources[res];
    if (stock?.amount.gte(need)) continue;
    key += res + (need.gt(stock?.max ?? NOTHING) ? '!,' : ',');
  }
  return state.currency.credits.gte(credits) ? key : `${key}credits`;
}

export const canPayPrice = ({ cost, credits }: { cost: Cost; credits: Decimal }, state: GameState): boolean =>
  lackKey(cost, credits, state) === '';

/**
 * Нехватка для строки каталога; null — хватает. Строк до сотни, шагов — пять в секунду: строка перерисовывается, когда
 * меняется СОСТАВ нехватки, а не каждая единица на складе (bigplan 77). Живые числа ведёт `LackNote`.
 */
export function useShortage(cost: Cost, credits: Decimal): Shortage | null {
  const key = useGameStore((s) => lackKey(cost, credits, s));
  return useMemo(() => (key === '' ? null : shortageNow(cost, credits)), [key, cost, credits]);
}
