/**
 * ЧЕГО НЕ ХВАТАЕТ ТЕКУЩЕЙ ЦЕЛИ — чтобы шапка телефона показала это первым (bigplan 77).
 *
 * Цель ждала 60 углерода, а в шапке стояли руда и лёд, и сколько накопилось, видно было только через «ещё 2» и окно
 * склада — каждый раз заново. Здание — то, о котором задание: «Показать где» ведёт уже к первому делу, а цена нужна его.
 */
import type { GameState, ResourceType } from '../gameTypes';
import { buildingCostMultiplierOf, nextCopyCost } from './buildingPrice';
import { scenarioGoal, stepAim } from './scenarioGoal';

/** Ресурсы склада, которых не хватает на здание цели, в порядке его цены. Энергии нет: её запас в шапке всегда. */
export function goalShortage(state: GameState): ResourceType[] {
  const { stepId } = scenarioGoal(state);
  const buildingId = stepId && stepAim({ id: stepId, title: '' }, state).buildingId;
  const building = state.buildings.find((b) => b.id === buildingId);
  if (!building) return [];
  return Object.entries(nextCopyCost(building, buildingCostMultiplierOf(state)))
    .filter(([id, need]) => id !== 'energy' && state.resources[id as ResourceType]?.amount.lt(need))
    .map(([id]) => id as ResourceType);
}
