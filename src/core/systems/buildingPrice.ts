/**
 * ЦЕНА СЛЕДУЮЩЕЙ КОПИИ ЗДАНИЯ и её множитель.
 *
 * Жили в `gameStore.ts`, и ядро их не видело: ИКАР советовал «вторую турель», не зная, что она не
 * влезает в накопитель (bigplan 71). Стор берёт цену отсюда же — двух формул быть не должно.
 */

import type Decimal from 'break_eternity.js';
import type { Building, GameState, ResourceType } from '../gameTypes';
import { prestigeRunMultipliers } from '../constants/prestige';
import { D } from '../math/format';
import { aggregatePolicyEffects } from '../production/policyEffects';
import { mapEffectsOf } from './mapBonuses';

/** Постоянная на весь забег часть цены: скидка престижа и планеты. По ней же считается возврат за снос. */
export const runCostMultiplierOf = (state: Pick<GameState, 'prestige' | 'maps'>): number =>
  prestigeRunMultipliers(state.prestige).buildingCost * mapEffectsOf(state.maps.currentMapId).buildingCost;

/**
 * Множитель цены постройки: политики × скидка престижа («Квантовое Строительство», bigplan 59) × планета.
 * Одна функция на цену в панели, списание и советника — иначе показанное разойдётся со списанным.
 */
export function buildingCostMultiplierOf(state: Pick<GameState, 'politics' | 'prestige' | 'maps'>): number {
  return aggregatePolicyEffects(state.politics.activePolicies).buildingCost * runCostMultiplierOf(state);
}

/** Ресурсы за следующую копию при таком множителе. */
export function nextCopyCost(
  building: Pick<Building, 'baseCost' | 'costFactor' | 'count'>,
  multiplier: number,
): Partial<Record<ResourceType, Decimal>> {
  const cost: Partial<Record<ResourceType, Decimal>> = {};
  for (const [res, amount] of Object.entries(building.baseCost)) {
    cost[res as ResourceType] = D(amount).mul(Math.pow(building.costFactor, building.count)).mul(D(multiplier));
  }
  return cost;
}
