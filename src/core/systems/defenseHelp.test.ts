/** Обещание «+ Турель → держит до ×N» обязано сбыться, когда турель встанет (bigplan 73). */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import type { Ship } from '../gameTypes';
import { D } from '../math/format';
import { BASE_SHIELD_ID, BASE_TURRET_ID } from './baseDefenseStatus';
import { defenseLossNote, defenseOptions, idleShips, shipForPlatform } from './defenseHelp';
import { BASE_POST, assignShipTo } from './fleetBattle';
import { formatMultiplier } from '../math/format';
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

  it('на кнопке — цена и срок настоящей постройки (bigplan 77)', () => {
    const { credits, seconds } = optionOf('turret') as { credits: { toNumber(): number }; seconds: number };
    expect(credits.toNumber()).toBeGreaterThan(0);
    expect(seconds).toBeGreaterThan(1);
  });
});

describe('корабль для платформы (bigplan 77)', () => {
  const fleet = (ships: Ship[]) => useGameStore.setState((s) => ({ fleet: { ...s.fleet, ships, autoDefend: true } }));

  it('есть резерв — из него, и базу это не касается', () => {
    fleet([assignShipTo(ship('a'), BASE_POST), ship('b')]);
    expect(shipForPlatform(S())).toMatchObject({ ship: { id: 'b' }, baseHeld: null });
  });

  it('резерва нет — сильнейший с базы, и названо, сколько она удержит без него', () => {
    fleet([assignShipTo(ship('a'), BASE_POST), assignShipTo({ ...ship('b'), dps: D(900) }, BASE_POST), assignShipTo(ship('c'), 'p')]);
    const { ship: chosen, baseHeld } = shipForPlatform(S())!;
    expect(chosen.id).toBe('b');
    fleet(S().fleet.ships.map((s) => (s.id === 'b' ? assignShipTo(s, 'p') : s)));
    expect(heldPower(S())).toBeCloseTo(baseHeld!, 9);
  });

  it('все в доке или у других платформ — послать некого', () => {
    fleet([{ ...assignShipTo(ship('a'), BASE_POST), status: 'repairing' }, assignShipTo(ship('b'), 'p')]);
    expect(shipForPlatform(S())).toBeNull();
  });
});

describe('снос обороны (bigplan 77)', () => {
  it('без последних турелей волну не отбить — сказано, сколько база удержит', () => {
    base(8);
    const keys = Object.keys(S().grid.tiles);
    const note = defenseLossNote(S(), keys)!;
    base(0);
    expect(note).toContain(`Без них база держит до ${formatMultiplier(heldPower(S()))}`);
  });

  it('хватает и оставшихся, или сносят не оборону — ни слова', () => {
    base(20);
    expect(defenseLossNote(S(), ['0,0'])).toBeNull();
    useGameStore.setState((s) => ({ grid: { ...s.grid, tiles: { '0,0': 'warehouse_mk1' } } }));
    expect(defenseLossNote(S(), ['0,0'])).toBeNull();
  });
});
