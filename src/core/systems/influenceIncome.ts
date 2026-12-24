/**
 * ПРИХОД ВЛИЯНИЯ В СЕКУНДУ — одно число для шапки, «Политики», карточек мегаструктур и прогноза QP.
 *
 * Награда «Освободителя» обещает удвоить приток влияния, а удваивала только политические центры — доли
 * единицы в секунду рядом с тысячами от мегаструктур, то есть ничего (bigplan 73).
 */

import { megastructureEffects } from '../constants/megastructures';
import { prestigeRunMultipliers } from '../constants/prestige';
import type { GameState } from '../gameTypes';
import { baseInfluencePerSecond, currencyProximityMultipliers, poweredMultipliers } from '../production/currencyRates';
import { aggregatePolicyEffects } from '../production/policyEffects';
import { effectiveDisabledTiles } from './construction';

/** Влияние работающих мегаструктур, уже с наградой концовки. Его же начисляет шаг. */
export const megastructureInfluence = (
  built: GameState['megastructures']['built'],
  prestige: GameState['prestige'],
): number => megastructureEffects(built).influencePerSecond * prestigeRunMultipliers(prestige).influence;

export type InfluenceState = Pick<GameState, 'buildings' | 'prestige' | 'energyEfficiency'> & {
  grid: Pick<GameState['grid'], 'tiles' | 'tileLevels' | 'tileDisabled' | 'tileJobs'>;
  politics: Pick<GameState['politics'], 'activePolicies'>;
  megastructures: Pick<GameState['megastructures'], 'built'>;
  energyFlow: Pick<GameState['energyFlow'], 'work'>;
};

/** Политические центры со всеми множителями шага и мегаструктуры. */
export function influenceIncome(state: InfluenceState): number {
  const effects = aggregatePolicyEffects(state.politics.activePolicies);
  const multipliers = poweredMultipliers(
    currencyProximityMultipliers(state.buildings, effects.buildingTypeMultipliers),
    state.energyFlow.work,
    state.energyEfficiency,
  );
  const placed = {
    levels: state.grid.tileLevels,
    stopped: effectiveDisabledTiles(state.grid.tileDisabled, state.grid.tileJobs),
  };
  return (
    baseInfluencePerSecond(state.grid.tiles, multipliers, placed).toNumber() *
      effects.specials.influence *
      prestigeRunMultipliers(state.prestige).influence +
    megastructureInfluence(state.megastructures.built, state.prestige)
  );
}
