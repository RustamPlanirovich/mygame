/**
 * ТЕХНОЛОГИИ, ПО КОТОРЫМ ПРОВЕРЯЕТСЯ ДОСТУП К МЕГАСТРУКТУРЕ.
 *
 * Политика «Мегапроекты» заменяет собой ТОЛЬКО техгейт этой мегаструктуры: кредиты, очки
 * исследований, влияние и ресурсы canBuildMegastructure проверяет по-настоящему, а сама
 * технология остаётся неисследованной — доступ пропадает вместе с политикой.
 *
 * Отдельной функцией, потому что правило знал только стор: панель политику не учитывала и
 * кнопку «Построить» не показывала — 600 влияния уходили впустую (аудит 12.2026, п. 164).
 */

import { MEGASTRUCTURES } from '../constants/megastructures';
import { aggregatePolicyEffects } from '../production/policyEffects';
import type { MegastructureId, PolicyId } from '../gameTypes';

export function megastructureTechnologies(
  megastructureId: MegastructureId,
  technologies: Record<string, boolean>,
  activePolicies: readonly PolicyId[],
): Record<string, boolean> {
  if (!aggregatePolicyEffects(activePolicies).specialEffects.has('unlock_megastructures')) return technologies;
  return { ...technologies, [MEGASTRUCTURES[megastructureId].requiredTechnology]: true };
}
