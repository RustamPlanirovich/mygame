/** Обещание «+ Турель → держит до ×N» обязано сбыться, когда турель встанет (bigplan 73). */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import type { Ship } from '../gameTypes';
import { D } from '../math/format';
import { BASE_SHIELD_ID, BASE_TURRET_ID } from './baseDefenseStatus';
import { defenseOptions, idleShips } from './defenseHelp';
import { BASE_POST, assignShipTo } from './fleetBattle';
import { heldPower, waveEnergyShare } from './waveForecast';

const S = () => useGameStore.getState();
const optionOf = (kind: string) => defenseOptions(S(), heldPower(S())).find((o) => o.kind === kind);

const ship = (id: string): Ship =>
  ({
    id, type: 'cruiser', name: id, level: 1, upgradeLevel: 0, experience: 0, status: 'idle',
    hp: D(500), maxHp: D(500), dps: D(200), armor: D(10), speed: 0.4,
  }) as Ship;

const base = (turrets: number) =>
  useGameStore.setState((s) => ({
    grid: { ...s.grid, tiles: Object.fromEntries(Array.from({ length: turrets }, (_, i) => [`${i},0`, BASE_TURRET_ID])) as never },
    resources: { ...s.resources, energy: { ...s.resources.energy, amount: D(1e6) } },
    // Вкладка «Оборона» открыта: вторая глава.
    prestige: { ...s.prestige, prestigeCount: 1 },
  }));

beforeEach(() => {
  S().resetGame();
  base(1);
});

describe('чем помочь обороне', () => {
  it('число у турели — то самое, что покажет «Бой», когда она встанет', () => {
    const promised = optionOf('turret')!.held;
    expect(promised).toBeGreaterThan(heldPower(S()));
    base(2);
    expect(heldPower(S())).toBeCloseTo(promised, 9);
  });

  it('щит тоже считается, и состояние игры при этом не меняется', () => {
    const before = S().grid.tiles;
    expect(optionOf('shield')).toMatchObject({ buildingId: BASE_SHIELD_ID });
    expect(S().grid.tiles).toBe(before);
    expect(Object.keys(before)).toHaveLength(1);
  });

  it('корабли предлагаются, только когда сами не прилетят', () => {
    const fleet = (autoDefend: boolean, ships: Ship[]) => useGameStore.setState((s) => ({ fleet: { ...s.fleet, ships, autoDefend } }));
    fleet(true, [ship('a')]);
    expect(idleShips(S().fleet)).toEqual([]);
    expect(optionOf('fleet')).toBeUndefined();

    fleet(false, [ship('a'), assignShipTo(ship('b'), 'platform-1'), { ...ship('c'), status: 'repairing' }]);
    expect(idleShips(S().fleet).map((s) => s.id)).toEqual(['a']);
    const promised = optionOf('fleet')!.held;
    expect(promised).toBeGreaterThan(heldPower(S()));
    fleet(false, S().fleet.ships.map((s) => (s.id === 'a' ? assignShipTo(s, BASE_POST) : s)));
    expect(heldPower(S())).toBeCloseTo(promised, 9);
    expect(optionOf('fleet')).toBeUndefined();
  });

  it('закрытое здание не предлагают', () => {
    S().resetGame();
    expect(optionOf('turret')).toBeUndefined();
  });

  it('пустой накопитель без прихода: вторая турель не помощь, и её не советуют', () => {
    useGameStore.setState((s) => ({ resources: { ...s.resources, energy: { ...s.resources.energy, amount: D(0) } } }));
    expect(waveEnergyShare(S())).toBe(0);
    expect(optionOf('turret')).toBeUndefined();
  });
});
