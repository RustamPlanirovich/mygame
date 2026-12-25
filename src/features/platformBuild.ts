/**
 * ПОСТРОИТЬ ПЛАТФОРМУ — один вопрос из «Платформ» и из карточки галактики (bigplan 77).
 *
 * Платформа в соседней галактике требовала сделать ту активной: бонусы молча уходили с базы, и вернуть их надо было
 * не забыть. Галактику постройки теперь называют прямо, активная не меняется.
 */
import type { CostLine } from '../core/systems/shipCost';
import { costLines } from '../core/systems/shipCost';
import { GALAXIES } from '../core/constants/galaxies';
import type { GalaxyId } from '../core/gameTypes';
import { D } from '../core/math/format';
import { buildDurationSeconds } from '../core/systems/construction';
import { fleetRoster } from '../core/systems/fleetBattle';
import { galaxyPlainName } from '../core/systems/galaxyTexts';
import { NEW_PLATFORM_HULL, PLATFORM_CREDIT_COST, PLATFORM_INFLUENCE_COST } from '../core/systems/platformCost';
import { PLATFORM_TURRET_IDS } from '../core/systems/platformDefense';
import { platformBattleContext, turretsForNewPlatform } from '../core/systems/platformSafety';
import { canAffordTurret, newPlatformMessage, nextPlatformName, type NewPlatformFacts } from '../core/systems/platformTexts';
import { PLATFORM_FIRST_WAVE_SECONDS, PLATFORM_WAVE_INTERVAL_SECONDS } from '../core/systems/platformWaves';
import { askConfirm } from './confirmStore';
import { calculateCost, calculateCreditCost, useGameStore } from './gameStore';
import { goToPlatform } from './platformNavigation';

/** Цена первой турели и что от неё есть; кредиты — из того, что останется после самой платформы. */
export function firstTurretLines(): CostLine[] {
  const { buildings, resources, currency } = useGameStore.getState();
  const turret = buildings.find((b) => b.id === PLATFORM_TURRET_IDS[0]);
  if (!turret) return [];
  const rest = currency.credits.sub(PLATFORM_CREDIT_COST.get()).max(0);
  return costLines({ ...calculateCost(turret), credits: calculateCreditCost(turret) }, (id) =>
    id === 'credits' ? rest : resources[id as keyof typeof resources]?.amount,
  );
}

function newPlatformFacts(galaxyId: GalaxyId): NewPlatformFacts | null {
  const { buildings, fleet, politics, proceduralGalaxies } = useGameStore.getState();
  const turret = buildings.find((b) => b.id === PLATFORM_TURRET_IDS[0]);
  if (!turret) return null;
  const short = firstTurretLines().filter((line) => line.short);
  return {
    credits: PLATFORM_CREDIT_COST.get(),
    influence: PLATFORM_INFLUENCE_COST.get(),
    firstWaveSeconds: PLATFORM_FIRST_WAVE_SECONDS.get(),
    waveIntervalSeconds: PLATFORM_WAVE_INTERVAL_SECONDS.get(),
    turret: {
      missing: Object.fromEntries(short.filter(({ id }) => id !== 'credits').map(({ id, need, have }) => [id, need.sub(have)])),
      missingCredits: short.filter(({ id }) => id === 'credits').reduce((sum, { need, have }) => sum.add(need.sub(have)), D(0)),
      buildSeconds: buildDurationSeconds(turret, turret.count),
    },
    turretsNeeded: turretsForNewPlatform(
      galaxyId,
      platformBattleContext(buildings, fleet, politics.activePolicies, proceduralGalaxies.galaxies),
      NEW_PLATFORM_HULL,
    ),
    reserve: { ships: fleetRoster(fleet.ships).reserve.length, autoDefend: fleet.autoDefend },
  };
}

export async function askAndBuildPlatform(galaxyId: GalaxyId): Promise<void> {
  const facts = newPlatformFacts(galaxyId);
  if (!facts) return;
  const agreed = await askConfirm({
    title: `Платформа в «${galaxyPlainName(GALAXIES[galaxyId].name)}»?`,
    message: newPlatformMessage(facts),
    confirmText: 'Построить',
    type: canAffordTurret(facts) ? 'confirm' : 'warning',
  });
  if (!agreed) return;
  const { galaxies, createPlatform } = useGameStore.getState();
  const known = new Set(galaxies.platforms.map((p) => p.id));
  createPlatform(galaxyId, nextPlatformName(galaxies.platforms, galaxies.lostPlatforms));
  // До первой волны две минуты: сразу показываем пустую платформу, а не список, где её ещё надо найти.
  const built = useGameStore.getState().galaxies.platforms.find((p) => !known.has(p.id));
  if (built) goToPlatform(built.id);
}
