import { useMemo } from 'react';
import { useGameStore } from '../../features/gameStore';
import { influenceIncome } from '../../core/systems/influenceIncome';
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

  const income = useMemo(
    () => influenceIncome({
      grid: { tiles, tileLevels: levels, tileDisabled, tileJobs },
      buildings,
      politics: { activePolicies },
      prestige,
      megastructures: { built: megastructures },
      energyFlow: { work },
      energyEfficiency,
    }),
    [tiles, levels, tileDisabled, tileJobs, buildings, activePolicies, prestige, megastructures, work, energyEfficiency],
  );
  const upkeep = useMemo(() => policyUpkeepPerSecond(activePolicies), [activePolicies]);

  return { income, upkeep, secondsLeft: secondsUntilBroke(influence.toNumber(), income, upkeep) };
}
