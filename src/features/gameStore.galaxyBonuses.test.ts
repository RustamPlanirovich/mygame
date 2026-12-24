/**
 * Открытая процедурная галактика меняет числа живого шага (bigplan 73).
 *
 * Каждый вид бонуса проверяется там, где игрок его чувствует: выпуск, очки, энергия, бой, цена, склад, QP.
 * «Функция вернула 1,05» уже было — карточка и до правки показывала верное число, которого никто не читал.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLoadedSave, prestigeGainMultiplier, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { galaxyEffectsOf } from '../core/systems/galaxyBonuses';
import { DOWNGRADE_REFUND_RATE, getUpgradeCostMult } from '../core/systems/construction';
import { baseOutputMeter } from '../core/systems/outputMeter';
import { SANDBOX_MAP_ID } from '../core/constants/maps';
import { D } from '../core/math/format';
import { setTuningOverrides } from '../core/tuning/tuning';
import { createPlatformEnemy } from '../core/constants/enemies';
import { calculateShipStats } from '../core/constants/ships';
import type { PlatformEnemy, ProceduralGalaxy, ResourceType, Ship } from '../core/gameTypes';
import type { MapId } from '../core/gameTypes.maps';

const S = () => useGameStore.getState();
const set = useGameStore.setState;
const TARGET = '7,7';
let now = 1_800_000_000_000;

const galaxy = (over: { bonus?: string; resources?: Partial<Record<ResourceType, number>>; number?: number; discovered?: boolean; artifact?: boolean }): ProceduralGalaxy => ({
  seed: 1,
  galaxyNumber: over.number ?? 8,
  generated: { name: 'Узел Сигма', resourceModifiers: over.resources ?? {}, difficulty: 2, specialFeature: null },
  discovered: over.discovered ?? true,
  completed: false,
  rewards: { uniqueBonus: over.bonus, ...(over.artifact ? { artifactId: 'artifact_galaxy_8' } : {}) },
});

function scene(galaxies: ProceduralGalaxy[], building = 'steel_smelter_mk1'): void {
  S().resetGame();
  const tiles: Record<string, string> = { '6,7': 'generator_mk1', [TARGET]: building };
  const base = { ...S().grid.buffers.base, energy: '100000', ore: '1000', carbon: '1000', steel: '0' };
  set((s) => ({
    proceduralGalaxies: { ...s.proceduralGalaxies, galaxies, totalDiscovered: galaxies.length },
    grid: { ...s.grid, tiles, tileLevels: { '6,7': 1, [TARGET]: 1 }, tileJobs: {}, buffers: { base, [TARGET]: { ...base } } },
    research: { ...s.research, levels: { ...s.research.levels, storage_caps: 1e4 } },
    buildings: s.buildings.map((b) => ({ ...b, count: Object.values(tiles).filter((id) => id === b.id).length })),
    combat: { ...s.combat, nextWaveAt: now + 1e12 },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
  }));
}
const step = (n = 1, dt = 0.1) => {
  for (let i = 0; i < n; i++) {
    now += dt * 1000;
    S().tick(dt);
  }
};
const total = (res: ResourceType) =>
  Object.values(S().grid.buffers).reduce((sum, cell) => sum.add(cell?.[res] ?? 0), D(0)).toNumber();
/** Во сколько раз число изменилось с этими галактиками. */
const ratio = (galaxies: ProceduralGalaxy[], measure: () => number, building?: string): number => {
  scene([], building);
  const plain = measure();
  scene(galaxies, building);
  const here = measure();
  expect(plain).toBeGreaterThan(0);
  return here / plain;
};
const made = (res: ResourceType) => () => {
  const before = total(res);
  step(3);
  return total(res) - before;
};

beforeEach(() => {
  now += 1e7;
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(() => {
  setTuningOverrides({});
  vi.restoreAllMocks();
  S().resetGame();
});

describe('шаг игры', () => {
  it('производство базы и отдельный ресурс умножают выпуск, а показанная ставка — та же', () => {
    const list = [galaxy({ bonus: 'production', resources: { steel: 1.5, ore: 1.5 } })];
    const fx = galaxyEffectsOf(list);
    expect(fx.production).toBeGreaterThan(1.04);
    expect(ratio(list, made('steel'))).toBeCloseTo(fx.production * fx.byResource.steel!, 4);
    // «Цепочки», «Аналитика» и шапка читают измеритель шага — множитель галактики уже в нём.
    const shown = () => {
      step(20);
      return baseOutputMeter.speed * (baseOutputMeter.gains.get(`${TARGET}|steel`) ?? 1);
    };
    expect(ratio(list, shown)).toBeCloseTo(fx.production * fx.byResource.steel!, 4);
    // Чужой ресурс не ускоряется.
    expect(ratio([galaxy({ resources: { titanium: 1.5 } })], made('steel'))).toBeCloseTo(1, 6);
  });

  it('исследования и выработка станций', () => {
    const research = [galaxy({ bonus: 'research' })];
    expect(ratio(research, () => {
      const before = S().currency.researchPoints;
      step(3);
      return S().currency.researchPoints.sub(before).toNumber();
    }, 'research_center_mk1')).toBeCloseTo(galaxyEffectsOf(research).research, 4);
    const energy = [galaxy({ resources: { energy: 1.5 } })];
    expect(ratio(energy, () => (step(), S().energyProduction.toNumber()))).toBeCloseTo(galaxyEffectsOf(energy).byResource.energy!, 4);
  });

  it('расход энергии ниже на обещанную долю', () => {
    const list = [galaxy({ bonus: 'energy_saving' })];
    expect(ratio(list, () => (step(), S().energyConsumption.toNumber()))).toBeCloseTo(galaxyEffectsOf(list).energyConsumption, 4);
  });

  it('склад базы больше — и в шаге, и сразу после загрузки', () => {
    const list = [galaxy({ bonus: 'storage' })];
    expect(ratio(list, () => (step(), S().resources.steel.max.toNumber()))).toBeCloseTo(galaxyEffectsOf(list).storage, 6);
    const max = S().resources.steel.max.toNumber();
    applyLoadedSave(JSON.parse(JSON.stringify(serializeGame(S()))));
    expect(S().resources.steel.max.toNumber()).toBeCloseTo(max, 6);
  });

  it('прибавка галактики жилу не расходует', () => {
    const drained = (galaxies: ProceduralGalaxy[]) => {
      const miner = S().buildings.find((b) => b.production?.ore)!.id;
      scene(galaxies, miner);
      set((s) => ({ grid: { ...s.grid, deposits: { [TARGET]: 'ore' } as never, depositReserves: { [TARGET]: { left: '1000000', total: '1000000' } } } }));
      step(10);
      return 1e6 - Number(S().grid.depositReserves![TARGET].left);
    };
    const plain = drained([]);
    expect(plain).toBeGreaterThan(0);
    expect(drained([galaxy({ resources: { ore: 1.7 } })])).toBeCloseTo(plain, 6);
  });
});

describe('цена улучшения', () => {
  const list = [galaxy({ bonus: 'upgrade_cost' })];
  const finish = () => {
    set((s) => ({ grid: { ...s.grid, tileJobs: Object.fromEntries(Object.entries(s.grid.tileJobs ?? {}).map(([k, j]) => [k, { ...j, startedAt: 1 }])) } }));
    S().tick(0);
  };
  const rich = () =>
    set((s) => ({ currency: { ...s.currency, credits: D(1e9) }, grid: { ...s.grid, tileDisabled: { [TARGET]: true }, buffers: { base: { ...s.grid.buffers.base, ore: '50000', carbon: '50000', energy: '50000' } } } }));
  const paid = () => {
    rich();
    S().tick(0);
    const before = total('ore');
    S().upgradeBuildingAt({ x: 7, y: 7 });
    const cost = before - total('ore');
    finish();
    expect(S().grid.tileLevels![TARGET]).toBe(2);
    return cost;
  };

  it('ниже на обещанную долю, а понижение и снос отдают долю уплаченного, не больше', () => {
    expect(ratio(list, paid)).toBeCloseTo(galaxyEffectsOf(list).upgradeCost, 6);
    // Последняя сцена — с галактикой: понизить обратно.
    scene(list);
    const cost = paid();
    const before = total('ore');
    S().downgradeBuildingAt({ x: 7, y: 7 });
    S().tick(0);
    expect(total('ore') - before).toBeCloseTo(cost * DOWNGRADE_REFUND_RATE.get(), 4);

    const demolish = (level: number) => {
      scene(list);
      rich();
      set((s) => ({ grid: { ...s.grid, tileLevels: { ...s.grid.tileLevels, [TARGET]: level } } }));
      S().tick(0);
      const start = total('ore');
      S().removeBuildingAt({ x: 7, y: 7 });
      return total('ore') - start;
    };
    expect(demolish(2) - demolish(1)).toBeCloseTo(cost * DOWNGRADE_REFUND_RATE.get(), 4);
  });

  it('новая партия скидку прежней не наследует', () => {
    const plain = (scene([]), paid());
    scene(list);
    step();
    expect(getUpgradeCostMult()).toBeLessThan(1);
    // Ещё до первого шага: каталог новой партии виден сразу.
    S().resetGame();
    expect(getUpgradeCostMult()).toBe(1);
    scene([]);
    expect(paid()).toBeCloseTo(plain, 6);
  });
});

describe('Quantum Points', () => {
  it('прирост умножается на бонус, в песочнице остаётся нулём', () => {
    const list = [galaxy({ bonus: 'quantum_points' })];
    expect(ratio(list, () => prestigeGainMultiplier(S()))).toBeCloseTo(galaxyEffectsOf(list).quantumPoints, 9);
    set((s) => ({ maps: { ...s.maps, currentMapId: SANDBOX_MAP_ID as MapId } }));
    expect(prestigeGainMultiplier(S())).toBe(0);
  });
});

describe('бой', () => {
  /** Урон по стойкому врагу у платформы за секунду: стреляют либо её турели, либо приписанный корабль. */
  const damage = (galaxies: ProceduralGalaxy[], who: 'turret' | 'ship'): number => {
    S().resetGame();
    set((s) => ({
      currency: { ...s.currency, credits: D(1e9), influence: D(1e7) },
      research: { ...s.research, technologies: Object.fromEntries(Object.keys(s.research.technologies).map((k) => [k, true])) as never },
      randomEvents: { ...s.randomEvents, eventsEnabled: false },
      combat: { ...s.combat, nextWaveAt: now + 1e12 },
      proceduralGalaxies: { ...s.proceduralGalaxies, galaxies },
    }));
    S().createPlatform('galaxy_1_nebula_beginning', 'Альфа');
    const enemy = { ...createPlatformEnemy('scout', 1), hp: D(1e9), maxHp: D(1e9), armor: D(0), dps: D(0) } as PlatformEnemy;
    set((s) => ({
      galaxies: {
        ...s.galaxies,
        platforms: s.galaxies.platforms.map((p) => ({
          ...p,
          grid: { ...p.grid, tiles: (who === 'turret' ? { '0,0': 'defense_turret_mk2' } : {}) as Record<string, string> },
          resources: { ...p.resources, energy: { amount: D(1e12), max: D(1e12), production: D(0) } } as never,
          combat: { ...p.combat, enemies: [enemy], underAttack: true, nextWaveAt: now + 1e12 },
        })),
      },
    }));
    if (who === 'ship') {
      const stats = calculateShipStats('fighter', 1);
      const post = S().galaxies.platforms[0].id;
      const ship = { id: 's1', type: 'fighter', name: 'К', level: 1, experience: 0, upgradeLevel: 0, hp: stats.maxHp, ...stats, status: 'defending', assignedTo: post } as Ship;
      set((s) => ({ fleet: { ...s.fleet, ships: [ship], autoDefend: false } }));
    }
    step(5);
    return 1e9 - S().galaxies.platforms[0].combat.enemies[0].hp.toNumber();
  };

  it.each([['turret', 'platforms'], ['ship', 'fleet']] as const)('%s бьёт сильнее на бонус «%s» — и только на него', (who, kind) => {
    const plain = damage([], who);
    expect(plain).toBeGreaterThan(0);
    const list = [galaxy({ bonus: kind })];
    expect(damage(list, who) / plain).toBeCloseTo(galaxyEffectsOf(list)[kind], 3);
    expect(damage([galaxy({ bonus: kind === 'fleet' ? 'platforms' : 'fleet' })], who) / plain).toBeCloseTo(1, 6);
  });
});

describe('идущие партии', () => {
  it('галактики, открытые до правки, начинают действовать сами', () => {
    const old = galaxy({ bonus: 'Общее производство +5%', resources: { steel: 1.4, ore: 0.7 } });
    scene([old]);
    const save = JSON.parse(JSON.stringify(serializeGame(S())));
    S().resetGame();
    applyLoadedSave(save);
    const before = total('steel');
    step(3);
    const here = total('steel') - before;
    scene([]);
    const plain = made('steel')();
    const fx = galaxyEffectsOf([old]);
    expect(here / plain).toBeCloseTo(fx.production * fx.byResource.steel!, 3);
    expect(fx.byResource.steel).toBeGreaterThan(1.2);
  });

  it('бонус переживает престиж и вознесение: список галактик не сбрасывается', () => {
    scene([galaxy({ bonus: 'research' })]);
    S().performAscension();
    expect(S().proceduralGalaxies.galaxies).toHaveLength(1);
  });
});

describe('исследование', () => {
  const closed = (artifact: boolean) => {
    scene([galaxy({ bonus: 'production', discovered: false, artifact })]);
    set((s) => ({ ascension: { ...s.ascension, unlocks: { ...s.ascension.unlocks, proceduralGalaxies: true } } }));
  };

  it('обещанный артефакт приходит наверняка, а сообщение называет прибавку', () => {
    closed(true); // бросок — 0,5: по прежнему правилу (5–20 %) артефакта не было бы
    S().exploreProceduralGalaxy(8);
    expect(S().artifacts.discovered).toHaveLength(1);
    expect(S().galaxies.notifications.map((n) => n.message).join()).toContain('Производство базы: +4,5%');
    closed(false);
    S().exploreProceduralGalaxy(8);
    expect(S().artifacts.discovered).toHaveLength(0);
    expect(S().proceduralGalaxies.galaxies[0].discovered).toBe(true);
  });

  it('в песочнице галактик не ищут и не исследуют: бонус остался бы в обычной игре', () => {
    for (const mapId of [SANDBOX_MAP_ID, 'map_crash_site'] as MapId[]) {
      closed(false);
      set((s) => ({ maps: { ...s.maps, currentMapId: mapId }, currency: { ...s.currency, credits: D(1e12) } }));
      S().exploreProceduralGalaxy(8);
      const open = mapId !== SANDBOX_MAP_ID;
      expect(S().proceduralGalaxies.galaxies[0].discovered, mapId).toBe(open);
      S().generateProceduralGalaxy();
      expect(S().proceduralGalaxies.galaxies.length, mapId).toBe(open ? 2 : 1);
    }
  });
});
