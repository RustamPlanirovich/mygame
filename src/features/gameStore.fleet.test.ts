/**
 * Флот, караваны, платформы и награды в живом шаге игры (аудит 12.2026, пп. 61, 64, 147, 148, 149, 164).
 *
 * Правила боя проверены рядом с модулями (core/systems/fleetBattle, caravanBattle, platformWaves).
 * Здесь — то, что ломалось молча между модулем и стором: корабль на посту не участвовал в бою,
 * награда не доезжала до склада, буст лежал в списке и ничего не умножал.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLoadedSave, resetTickSchedule, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { D } from '../core/math/format';
import type { ActiveSignal, GalaxyId, GameState, PlatformEnemy, RandomEventType, Ship, ShipType } from '../core/gameTypes';
import { calculateShipStats } from '../core/constants/ships';
import { createPlatformEnemy } from '../core/constants/enemies';
import { EVENT_CONFIGS } from '../core/constants/randomEvents';
import { BASE_POST } from '../core/systems/fleetBattle';
import { caravanHull } from '../core/systems/caravanBattle';
import { generateSignalReward } from '../utils/signalHelpers';

const S = () => useGameStore.getState();
const set = (patch: (s: GameState) => Partial<GameState>) => useGameStore.setState(patch as never);
const START = 1_800_000_000_000;
let now = START;

/** Один и тот же «случай» в каждом прогоне: исход боя сверяется с числом, а не с удачей. */
const seedRandom = (seed: number) =>
  vi.spyOn(Math, 'random').mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });

const run = (seconds: number, dt = 1) => {
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    now += dt * 1000;
    S().tick(dt);
  }
};
const steel = () => Number(S().grid.buffers.base?.steel ?? 0);
const stock = (values: Record<string, number>) =>
  set((s) => ({
    grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])) } } },
  }));

let shipNo = 0;
const ship = (type: ShipType, over: Partial<Ship> = {}): Ship => {
  const stats = calculateShipStats(type, 1);
  return { id: `s${++shipNo}`, type, name: 'К', level: 1, experience: 0, upgradeLevel: 0, hp: stats.maxHp, ...stats, status: over.assignedTo ? 'defending' : 'idle', ...over } as Ship;
};
const fleet = (ships: Ship[], over: Partial<GameState['fleet']> = {}) => set((s) => ({ fleet: { ...s.fleet, ships, ...over } }));

/** Платформа с волной через `waveIn` секунд; `tiles` и запас энергии ставятся мимо стройки. */
function platform(galaxy: GalaxyId, tiles: Record<string, string> = {}, waveIn = 1e9): string {
  set((s) => ({ galaxies: { ...s.galaxies, unlockedGalaxies: [...new Set([...s.galaxies.unlockedGalaxies, galaxy])] } }));
  S().createPlatform(galaxy, 'Альфа');
  const id = S().galaxies.platforms.at(-1)!.id;
  patchPlatform(id, (p) => ({
    ...p,
    grid: { ...p.grid, tiles },
    resources: { ...p.resources, energy: { amount: D(1e12), max: D(1e12), production: D(0) } } as never,
    combat: { ...p.combat, nextWaveAt: now + waveIn * 1000 },
  }));
  return id;
}
type Platform = GameState['galaxies']['platforms'][number];
const patchPlatform = (id: string, patch: (p: Platform) => Platform) =>
  set((s) => ({ galaxies: { ...s.galaxies, platforms: s.galaxies.platforms.map((p) => (p.id === id ? patch(p) : p)) } }));
const platformOf = (id: string) => S().galaxies.platforms.find((p) => p.id === id);
const enemiesAt = (id: string, enemies: PlatformEnemy[]) => patchPlatform(id, (p) => ({ ...p, combat: { ...p.combat, enemies, underAttack: true } }));

/** `sets` одинаковых звеньев: четыре турели, пластина, щит; радаров не больше двух — остальные не складываются. */
const defence = (sets: number): Record<string, string> => {
  const list = [
    ...Array(4 * sets).fill('defense_turret_mk2'),
    ...Array(sets).fill('armor_plating_mk1'),
    ...Array(sets).fill('shield_generator_mk2'),
    ...Array(Math.min(2, sets)).fill('radar_station_mk1'),
  ];
  return Object.fromEntries(list.map((id, i) => [`${i % 10},${Math.floor(i / 10)}`, id]));
};

beforeEach(() => {
  now = START;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  seedRandom(147);
  S().resetGame();
  resetTickSchedule();
  set((s) => ({
    currency: { ...s.currency, credits: D(1e9), influence: D(1e7) },
    research: { ...s.research, technologies: Object.fromEntries(Object.keys(s.research.technologies).map((k) => [k, true])) as never },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
    signalInterception: { ...s.signalInterception, activeSignal: null, activeBoosts: [], signalsEnabled: false },
    combat: { ...s.combat, nextWaveAt: now + 1e12 },
    fleet: { ...s.fleet, ships: [], autoDefend: false, autoRetreat: true },
  }));
});
afterEach(() => vi.restoreAllMocks());

describe('база с флотом', () => {
  /** Флот — шестая глава: волна полная, без скидки первого забега (bigplan 71), и после каждого resetGame. */
  const fullWave = (s: ReturnType<typeof S>) => ({
    combat: { ...s.combat, nextWaveAt: now + 1000 },
    stats: { ...s.stats, attacksDefended: 100 },
  });

  const wave = (ships: Ship[]) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    fleet(ships);
    set((s) => ({ ...fullWave(s), nanoSwarm: { ...s.nanoSwarm, total: 0 } }));
    const kills = S().stats.enemiesKilled;
    let min = 100;
    for (let i = 0; i < 40; i++) {
      run(1);
      min = Math.min(min, S().combat.baseHp.toNumber());
    }
    return { min, kills: S().stats.enemiesKilled - kills };
  };

  it('без единой турели волна роняет базу, двадцать дредноутов её удерживают — но не без урона', () => {
    expect(wave([])).toEqual({ min: 0, kills: 0 });
    now = START;
    S().resetGame();
    resetTickSchedule();
    const guarded = wave(Array.from({ length: 20 }, () => ship('dreadnought', { assignedTo: BASE_POST })));
    expect(guarded.min).toBeGreaterThan(40);
    // Турели нужны и при таком флоте: треть волны доходит до базы.
    expect(guarded.min).toBeLessThan(90);
    expect(guarded.kills).toBeGreaterThanOrEqual(5);
  });

  it('корабль на чужом посту базе не помогает', () => {
    const id = platform('galaxy_1_nebula_beginning');
    expect(wave(Array.from({ length: 20 }, () => ship('dreadnought', { assignedTo: id }))).min).toBe(0);
  });

  it('корабли на посту изнашиваются и получают опыт, а после боя чинятся сами', () => {
    wave([ship('dreadnought', { assignedTo: BASE_POST })]);
    const after = S().fleet.ships[0];
    expect(after.experience).toBeGreaterThan(0);
    fleet([{ ...after, hp: after.maxHp.mul(0.5) }]);
    run(120);
    expect(S().fleet.ships[0].hp.div(after.maxHp).toNumber()).toBeGreaterThan(0.6);
  });

  it('исход одинаков при 20, 10 и 5 шагах в секунду', () => {
    const fight = (perSecond: number) => {
      now = START;
      S().resetGame();
      resetTickSchedule();
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      fleet([ship('cruiser', { assignedTo: BASE_POST }), ship('fighter', { assignedTo: BASE_POST })], { autoRetreat: true });
      set((s) => ({ ...fullWave(s), randomEvents: { ...s.randomEvents, eventsEnabled: false } }));
      const kills = S().stats.enemiesKilled;
      run(60, 1 / perSecond);
      return { kills: S().stats.enemiesKilled - kills, xp: S().fleet.ships.reduce((sum, x) => sum + x.experience, 0) };
    };
    const twenty = fight(20);
    expect(twenty.kills).toBeGreaterThan(0);
    for (const perSecond of [10, 5]) {
      const other = fight(perSecond);
      expect(Math.abs(other.kills - twenty.kills), `${perSecond}/с`).toBeLessThanOrEqual(1);
      expect(Math.abs(other.xp - twenty.xp), `${perSecond}/с`).toBeLessThanOrEqual(3);
    }
  }, 30_000);

  it('волна, которую корабль пережил, засчитана один раз — при любом шаге игры (bigplan 72)', () => {
    for (const dt of [1, 0.2, 0.1]) {
      now += 1e6;
      S().resetGame();
      resetTickSchedule();
      seedRandom(72);
      // Один на посту, другой вылетает из резерва: бой у обоих один и тот же.
      fleet([ship('cruiser', { assignedTo: BASE_POST }), ship('cruiser')], { autoDefend: true });
      set((s) => ({ ...fullWave(s), randomEvents: { ...s.randomEvents, eventsEnabled: false } }));
      run(3, dt);
      expect(S().fleet.battlesSurvived, `шаг ${dt}`).toBe(0);
      expect(S().fleet.ships.some((x) => x.inBattle)).toBe(true);
      const called = S().fleet.ships.filter((x) => x.inBattle).length;
      set((s) => ({ combat: { ...s.combat, nextWaveAt: now + 1e12 } }));
      run(100, dt);
      expect(S().fleet.battlesSurvived, `шаг ${dt}`).toBe(called);
      expect(S().fleet.ships.some((x) => x.inBattle)).toBe(false);
    }
  });
});

describe('«Автозащита» и платформа', () => {
  it('выключена — платформа без турелей гибнет, включена — держится, и корабли не раздваиваются', () => {
    const live = (autoDefend: boolean) => {
      const a = platform('galaxy_1_nebula_beginning', {}, 1);
      const b = platform('galaxy_1_nebula_beginning', {}, 1);
      fleet(Array.from({ length: 10 }, () => ship('dreadnought')), { autoDefend });
      let most = 0;
      for (let t = 0; t < 400; t++) {
        run(1);
        const posts = S().fleet.ships.filter((x) => x.assignedTo);
        most = Math.max(most, posts.length);
        expect(posts.length).toBeLessThanOrEqual(10);
        for (const x of posts) expect([a, b]).toContain(x.assignedTo);
      }
      return { alive: S().galaxies.platforms.length, most };
    };
    expect(live(false)).toEqual({ alive: 0, most: 0 });
    const on = live(true);
    expect(on.alive).toBe(2);
    expect(on.most).toBeGreaterThan(1);
  }, 30_000);

  it('к каравану в засаде вылетает резерв и остаётся при нём, пока засада не добита', () => {
    const id = platform('galaxy_4_uranium_depths');
    stock({ steel: 100 });
    S().buyFuel(1e5);
    S().sendCaravan(BASE_POST, id, { steel: D(10) });
    const caravan = S().intergalacticLogistics.caravans[0].id;
    fleet([ship('cruiser')], { autoDefend: true });
    vi.spyOn(Math, 'random').mockReturnValue(0.0001);
    run(1);
    expect(S().intergalacticLogistics.caravans[0].status).toBe('under_attack');
    // Дальше — ни новых засад, ни удачного отрыва: спасти может только охрана.
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    let guarded = 0;
    let seconds = 0;
    while (S().intergalacticLogistics.caravans[0]?.status === 'under_attack' && seconds < 60) {
      // Логистика шагает раз в секунду, бой — десять раз: отзывать охрану между ними нельзя.
      for (let i = 0; i < 10; i++) {
        run(0.1, 0.1);
        if (S().fleet.ships[0].assignedTo === caravan) guarded++;
      }
      seconds++;
    }
    expect(S().intergalacticLogistics.caravans[0].status).toBe('traveling');
    expect(guarded).toBeGreaterThan((seconds - 2) * 10);
    run(1);
    expect(S().fleet.ships[0]).toMatchObject({ assignedTo: undefined, status: 'idle' });
    expect(S().fleet.ships[0].experience).toBeGreaterThan(0);
  });

  it('в тишине флот — та же ссылка: шаг его не пересобирает', () => {
    platform('galaxy_1_nebula_beginning');
    fleet([ship('dreadnought', { assignedTo: BASE_POST }), ship('fighter')], { autoDefend: true });
    run(3);
    const before = S().fleet;
    run(5, 0.1);
    expect(S().fleet).toBe(before);
  });

  it('пост снесли — корабль в резерве, караван доехал — охрана тоже', () => {
    const id = platform('galaxy_1_nebula_beginning');
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    stock({ steel: 100 });
    S().buyFuel(1000);
    S().sendCaravan(BASE_POST, id, { steel: D(10) });
    const caravan = S().intergalacticLogistics.caravans[0].id;
    fleet([ship('fighter'), ship('fighter')]);
    S().assignShip(S().fleet.ships[0].id, caravan);
    S().assignShip(S().fleet.ships[1].id, id);
    expect(S().fleet.ships.map((x) => x.assignedTo)).toEqual([caravan, id]);
    run(5);
    expect(S().fleet.ships[0].assignedTo).toBe(caravan);
    run(30);
    expect(S().fleet.ships.map((x) => x.assignedTo)).toEqual([undefined, id]);
    S().removePlatform(id);
    run(1);
    expect(S().fleet.ships.map((x) => [x.assignedTo, x.status])).toEqual([[undefined, 'idle'], [undefined, 'idle']]);
  });
});

describe('приказы кораблям', () => {
  it('пустое назначение — резерв, ремонт за ресурсы оставляет на посту, «в док» возвращает на пост', () => {
    fleet([ship('fighter', { assignedTo: BASE_POST })]);
    const id = S().fleet.ships[0].id;
    S().assignShip(id, '');
    expect(S().fleet.ships[0]).toMatchObject({ assignedTo: undefined, status: 'idle' });
    S().assignShip(id, BASE_POST);
    const hurt = S().fleet.ships[0];
    fleet([{ ...hurt, hp: hurt.maxHp.mul(0.5) }]);
    S().retreatShip(id);
    expect(S().fleet.ships[0]).toMatchObject({ assignedTo: BASE_POST, status: 'repairing' });
    stock({ steel: 1000, weapon: 100, jet_engine: 100 });
    run(0.1, 0.1);
    S().repairShip(id);
    expect(S().fleet.ships[0]).toMatchObject({ assignedTo: BASE_POST, status: 'defending' });
    expect(S().fleet.ships[0].hp.eq(hurt.maxHp)).toBe(true);
    S().toggleAutoRetreat();
    expect(S().fleet.autoRetreat).toBe(false);
  });
});

describe('60 караванов сразу', () => {
  /** Сколько из шестидесяти дошло. Своя платформа на каждый прогон, волны к ней не летят. */
  const send = (galaxy: GalaxyId, defense: number): number => {
    const id = platform(galaxy);
    S().buyFuel(1e6);
    set((s) => ({ intergalacticLogistics: { ...s.intergalacticLogistics, upgrades: { ...s.intergalacticLogistics.upgrades, defense } } }));
    for (let i = 0; i < 60; i++) {
      stock({ steel: 100 });
      S().sendCaravan(BASE_POST, id, { steel: D(1) });
    }
    expect(S().intergalacticLogistics.caravans).toHaveLength(60);
    const before = S().stats.caravansDelivered;
    for (let t = 0; t < 400 && S().intergalacticLogistics.caravans.length > 0; t++) run(1);
    expect(S().intergalacticLogistics.caravans).toHaveLength(0);
    return S().stats.caravansDelivered - before;
  };

  it.each<[GalaxyId, number]>([
    ['galaxy_2_gas_giants', 5],
    ['galaxy_4_uranium_depths', 9],
    ['galaxy_7_ancient_ruins', 15],
  ])('%s: с «Защитой» %i-го уровня доходит около 80–90 %%', (galaxy, level) => {
    const guarded = send(galaxy, level);
    const bare = send(galaxy, 0);
    expect(guarded).toBeGreaterThanOrEqual(46);
    expect(bare).toBeLessThanOrEqual(guarded - 6);
  });

  it('отрицательный груз не уезжает и склад не пополняет', () => {
    const id = platform('galaxy_1_nebula_beginning');
    stock({ ore: 100, steel: 100 });
    S().buyFuel(1000);
    const before = { ...S().grid.buffers.base };
    S().sendCaravan(BASE_POST, id, { ore: D(-50) });
    S().sendCaravan(BASE_POST, id, { ore: D(-50), steel: D(60) });
    expect(S().intergalacticLogistics.caravans).toEqual([]);
    expect(S().grid.buffers.base).toEqual(before);
  });

  it('груз больше вместимости не уезжает и не списывается, улучшение её поднимает', () => {
    const id = platform('galaxy_1_nebula_beginning');
    S().buyFuel(1e6);
    set((s) => ({ resources: { ...s.resources, ore: { ...s.resources.ore, max: D(1e6) } } }));
    stock({ ore: 100_000 });
    S().sendCaravan(BASE_POST, id, { ore: D(23_000) });
    expect(S().intergalacticLogistics.caravans).toHaveLength(0);
    expect(Number(S().grid.buffers.base.ore)).toBe(100_000);
    S().upgradeCaravanSystem('capacity');
    S().sendCaravan(BASE_POST, id, { ore: D(23_000) });
    expect(S().intergalacticLogistics.caravans).toHaveLength(1);
  });
});

describe('платформы поздних галактик', () => {
  const hour = (galaxy: GalaxyId, sets: number, defenseLevel: number) => {
    const id = platform(galaxy, defence(sets), 120);
    for (let i = 0; i < defenseLevel; i++) S().upgradePlatform(id, 'defense');
    for (let t = 0; t < 1800 && platformOf(id); t++) run(2, 2);
    const alive = platformOf(id) !== undefined;
    if (alive) S().removePlatform(id);
    return alive;
  };

  it.each<[GalaxyId, number]>([
    ['galaxy_5_metal_asteroids', 2],
    ['galaxy_6_energy_nebula', 3],
    ['galaxy_7_ancient_ruins', 6],
  ])('%s: оборона из справки (%i звеньев и «Защита» 5) держит час, пустая — нет', (galaxy, sets) => {
    expect(hour(galaxy, sets, 5)).toBe(true);
    expect(hour(galaxy, 0, 5)).toBe(false);
  }, 60_000);

  it('«Укрепление обороны» действует и на платформе: урон турелей ×2, по платформе — вдвое меньше', () => {
    const second = (policies: string[]) => {
      set((s) => ({ politics: { ...s.politics, activePolicies: policies as never } }));
      const id = platform('galaxy_2_gas_giants', { '0,0': 'defense_turret_mk1' });
      const enemy = createPlatformEnemy('brute', 5);
      const strong = { ...enemy, hp: D(1e6), maxHp: D(1e6), dps: D(100) };
      enemiesAt(id, [strong]);
      const shield = platformOf(id)!.shieldHp;
      run(0.1, 0.1);
      const after = platformOf(id)!;
      return { dealt: 1e6 - after.combat.enemies[0].hp.toNumber(), taken: shield.sub(after.shieldHp).toNumber() };
    };
    const plain = second([]);
    const fortified = second(['defense_reinforcement']);
    expect(fortified.dealt / plain.dealt).toBeCloseTo(2, 3);
    expect(plain.taken).toBeGreaterThan(5);
    expect(fortified.taken).toBeLessThan(plain.taken * 0.6);
  });
});

describe('награды доходят (п. 64)', () => {
  it('ресурсы с врага платформы ложатся в буфер базы, излишек — кредитами', () => {
    const id = platform('galaxy_1_nebula_beginning', { '0,0': 'defense_turret_mk2' });
    const loot = (amount: number): PlatformEnemy => ({ ...createPlatformEnemy('scout', 1), hp: D(1), loot: { credits: 777, resources: { steel: amount } } as never });
    stock({ steel: 0 });
    run(0.1, 0.1);
    const had = steel();
    const credits = S().currency.credits;
    enemiesAt(id, [loot(5)]);
    run(0.1, 0.1);
    expect(steel() - had).toBeCloseTo(5, 6);
    expect(S().currency.credits.sub(credits).toNumber()).toBeGreaterThanOrEqual(777);
    // Следующий шаг не должен вернуть склад назад: зеркало перетиралось именно так.
    run(1);
    expect(steel()).toBeGreaterThanOrEqual(had + 5);

    const before = S().currency.credits;
    enemiesAt(id, [loot(1e6)]);
    run(0.1, 0.1);
    expect(steel()).toBeLessThanOrEqual(S().resources.steel.max.toNumber() + 1);
    expect(S().currency.credits.sub(before).toNumber()).toBeGreaterThan(10_000);
  });

  /** Ближайшее событие — заданного типа: остальные выключены из жеребьёвки. */
  const fire = (type: RandomEventType) => {
    const weights = Object.values(EVENT_CONFIGS).map((c) => [c, c.weight] as const);
    const only = weights.map(([c]) => vi.spyOn(c, 'weight', 'get').mockReturnValue(c.type === type ? 1 : 0));
    set((s) => ({ randomEvents: { ...s.randomEvents, eventsEnabled: true, nextEventAt: now } }));
    run(0.1, 0.1);
    for (const spy of only) spy.mockRestore();
    set((s) => ({ randomEvents: { ...s.randomEvents, eventsEnabled: false } }));
    expect(S().randomEvents.eventHistory[0].type).toBe(type);
  };

  it('«Открыта случайная технология» её действительно открывает', () => {
    set((s) => ({ research: { ...s.research, technologies: Object.fromEntries(Object.keys(s.research.technologies).map((k) => [k, false])) as never } }));
    const opened = () => Object.values(S().research.technologies).filter(Boolean).length;
    const before = opened();
    fire('synergy_discovery');
    expect(opened()).toBe(before + 1);
    run(1);
    expect(opened()).toBe(before + 1);
  });

  it('«Космическая аномалия» умножает выпуск, а не только пишет об этом', () => {
    fire('cosmic_anomaly');
    const boosts = S().signalInterception.activeBoosts;
    expect(boosts).toHaveLength(1);
    expect(boosts[0].multiplier).toBeGreaterThan(1);
  });
});

describe('сигналы (п. 61)', () => {
  const mine = () => {
    set((s) => ({
      grid: { ...s.grid, tiles: { '10,10': 'solar_panel_mk1', '11,10': 'miner_mk1' }, deposits: { '11,10': 'ore' } as never, depositReserves: {}, tileJobs: {} },
      buildings: s.buildings.map((b) => ({ ...b, count: b.id === 'solar_panel_mk1' || b.id === 'miner_mk1' ? 1 : 0 })),
      resources: { ...s.resources, ore: { ...s.resources.ore, max: D(1e9) } },
    }));
    stock({ energy: 500 });
    run(5, 0.1);
  };
  const ore = () => Object.values(S().grid.buffers).reduce((sum, cell) => sum + Number(cell.ore ?? 0), 0);
  const mined = () => {
    const before = ore();
    run(10, 0.1);
    return ore() - before;
  };
  const signal = (type: ActiveSignal['type'], over: Partial<ActiveSignal> = {}): ActiveSignal =>
    ({ id: `sig_${type}`, type, position: { x: 0.5, y: 0.5 }, spawnedAt: now, expiresAt: now + 15_000, duration: 15_000, reward: generateSignalReward(type, {}, 1), claimed: false, ...over }) as ActiveSignal;
  const put = (activeSignal: ActiveSignal) => set((s) => ({ signalInterception: { ...s.signalInterception, activeSignal } }));

  it('«Производство ×7» действует семь раз и проходит', () => {
    mine();
    const plain = mined();
    expect(plain).toBeGreaterThan(0);
    put(signal('production_boost'));
    S().claimSignal('sig_production_boost');
    expect(mined() / plain).toBeCloseTo(7, 1);
    run(21, 0.1);
    expect(mined() / plain).toBeCloseTo(1, 1);
  });

  it('взятый сигнал закрывается сразу, и закрытая вкладка не блокирует следующие', () => {
    put(signal('research_burst'));
    S().claimSignal('sig_research_burst');
    expect(S().signalInterception.activeSignal).toBeNull();
    // Сейв, записанный до правки между кликом и таймером: взятый сигнал висел вечно.
    put(signal('research_burst', { claimed: true, expiresAt: now + 1e9 }));
    S().updateSignals();
    expect(S().signalInterception.activeSignal).toBeNull();
  });
});

describe('старые сейвы', () => {
  it('флот, караван под атакой и враги у платформы открываются и играются', () => {
    const id = platform('galaxy_5_metal_asteroids', defence(3), 3600);
    fleet([ship('dreadnought', { assignedTo: id }), ship('fighter')]);
    stock({ steel: 100 });
    S().buyFuel(1e5);
    S().sendCaravan(BASE_POST, id, { steel: D(50) });
    const save = JSON.parse(JSON.stringify(serializeGame(S())));
    // Как писала прежняя версия: ни новых полей, ни новой шкалы прочности, враг — по старой формуле.
    delete save.fleet.autoRetreat;
    for (const s of save.fleet.ships) delete s.onCall;
    const caravan = save.intergalacticLogistics.caravans[0];
    delete caravan.maxDefense;
    const raider = { ...createPlatformEnemy('pirate_raider', 9), hp: D('5000'), maxHp: D('5000'), dps: D('114') };
    const old = JSON.parse(JSON.stringify(raider));
    Object.assign(caravan, { defense: '10', status: 'under_attack', underAttackBy: [old] });
    const hunter = createPlatformEnemy('void_hunter', 12);
    const strong = JSON.parse(JSON.stringify({ ...hunter, hp: D(22_000), maxHp: D(22_000), dps: D(5_000) }));
    save.galaxies.platforms[0].combat.enemies = [strong];

    applyLoadedSave(save);
    expect(S().fleet.autoRetreat).toBe(true);
    expect(S().fleet.ships.map((s) => s.assignedTo)).toEqual([id, undefined]);
    expect(platformOf(id)!.combat.enemies[0].maxHp.toNumber()).toBeLessThan(5_000);
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    run(1);
    expect(S().intergalacticLogistics.caravans[0].maxDefense!.toNumber()).toBe(caravanHull(0));
    run(60);
    expect(platformOf(id)).toBeDefined();
    expect(S().fleet.ships).toHaveLength(2);
  });
});
