/** Прогноз волны считает флот с бонусом процедурных галактик — как сам бой (bigplan 73). */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { calculateShipStats } from '../core/constants/ships';
import { galaxyEffectsOf } from '../core/systems/galaxyBonuses';
import { waveDefenseOf } from '../core/systems/waveForecast';
import type { ProceduralGalaxy, Ship } from '../core/gameTypes';

const S = () => useGameStore.getState();
const stats = calculateShipStats('fighter', 1);
const ship = { id: 's1', type: 'fighter', name: 'К', level: 1, experience: 0, upgradeLevel: 0, hp: stats.maxHp, ...stats, status: 'defending', assignedTo: 'main_base' } as Ship;
const galaxies: ProceduralGalaxy[] = [{
  seed: 1, galaxyNumber: 8, discovered: true, completed: false,
  generated: { name: 'Узел Сигма', resourceModifiers: {}, difficulty: 2, specialFeature: null },
  rewards: { uniqueBonus: 'fleet' },
}];

beforeEach(() => S().resetGame());

describe('прогноз волны', () => {
  it('урон флота растёт вместе с бонусом галактик', () => {
    useGameStore.setState((s) => ({ fleet: { ...s.fleet, ships: [ship], autoDefend: true } }));
    const bare = waveDefenseOf(S()).fleetDps;
    expect(bare).toBeGreaterThan(0);
    useGameStore.setState((s) => ({ proceduralGalaxies: { ...s.proceduralGalaxies, galaxies } }));
    const bonus = galaxyEffectsOf(galaxies).fleet;
    expect(bonus).toBeGreaterThan(1);
    expect(waveDefenseOf(S()).fleetDps).toBeCloseTo(bare * bonus, 6);
  });
});
