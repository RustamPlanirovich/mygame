/**
 * ЧЕГО НЕ ХВАТАЕТ ТЕКУЩЕЙ ЦЕЛИ — чтобы шапка телефона показала это первым (bigplan 77).
 *
 * Цель ждала 60 углерода, а в шапке стояли руда и лёд, и сколько накопилось, видно было только через «ещё 2» и окно
 * склада — каждый раз заново. Здание берём то же, куда ведёт «Показать где»: второй таблицы шагов не заводим.
 */
import type { GameState, ResourceType } from '../gameTypes';
import { buildingCostMultiplierOf, nextCopyCost } from './buildingPrice';
import { goalLinks } from './goalLinks';
import { scenarioGoal } from './scenarioGoal';

/** Ресурсы склада, которых не хватает на здание цели, в порядке его цены. Энергии нет: её запас в шапке всегда. */
export function goalShortage(state: GameState): ResourceType[] {
  const target = goalLinks(state, scenarioGoal(state))[0]?.target;
  if (target?.to !== 'building' && target?.to !== 'deposit') return [];
  const building = state.buildings.find((b) => b.id === target.buildingId);
  if (!building) return [];
  return Object.entries(nextCopyCost(building, buildingCostMultiplierOf(state)))
    .filter(([id, need]) => id !== 'energy' && state.resources[id as ResourceType]?.amount.lt(need))
    .map(([id]) => id as ResourceType);
}
