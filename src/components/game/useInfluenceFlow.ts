import { useMemo } from 'react';
import { useGameStore } from '../../features/gameStore';
import { megastructureEffects } from '../../core/constants/megastructures';
import { prestigeRunMultipliers } from '../../core/constants/prestige';
import {
  baseInfluencePerSecond,
  currencyProximityMultipliers,
  poweredMultipliers,
} from '../../core/production/currencyRates';
import { aggregatePolicyEffects } from '../../core/production/policyEffects';
import { effectiveDisabledTiles } from '../../core/systems/construction';
import { policyUpkeepPerSecond, secondsUntilBroke } from '../../core/systems/influenceReserve';

/**
 * Приход и содержание влияния — те же числа, что в тике, для шапки и панели политик (аудит
 * 12.2026, п. 165). Шапка показывала голый приход без множителей и содержания: «+0.2/с», пока
 * запас таял на пять в секунду, и отключение политик выглядело бы внезапным.
 */
export function useInfluenceFlow() {
  const tiles = useGameStore((s) => s.grid.tiles);
  const levels = useGameStore((s) => s.grid.tileLevels);
  const tileDisabled = useGameStore((s) => s.grid.tileDisabled);
  const tileJobs = useGameStore((s) => s.grid.tileJobs);
  const buildings = useGameStore((s) => s.buildings);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const prestige = useGameStore((s) => s.prestige);
  const megastructures = useGameStore((s) => s.megastructures.built);
  const work = useGameStore((s) => s.energyFlow.work);
  const energyEfficiency = useGameStore((s) => s.energyEfficiency);
  const influence = useGameStore((s) => s.currency.influence);

  const { income, upkeep } = useMemo(() => {
    const effects = aggregatePolicyEffects(activePolicies);
    const multipliers = poweredMultipliers(
      currencyProximityMultipliers(buildings, effects.buildingTypeMultipliers),
      work,
      energyEfficiency,
    );
    const placed = { levels, stopped: effectiveDisabledTiles(tileDisabled, tileJobs) };
    return {
      income:
        baseInfluencePerSecond(tiles, multipliers, placed).toNumber() *
          effects.specials.influence *
          prestigeRunMultipliers(prestige).influence +
        megastructureEffects(megastructures).influencePerSecond,
      upkeep: policyUpkeepPerSecond(activePolicies),
    };
  }, [tiles, levels, tileDisabled, tileJobs, buildings, activePolicies, prestige, megastructures, work, energyEfficiency]);

  return { income, upkeep, secondsLeft: secondsUntilBroke(influence.toNumber(), income, upkeep) };
}
