/**
 * Партия, в которой заполнено КАЖДОЕ поле `GameState` (аудит 12.2026, п. 125).
 *
 * Нужна тесту gameStore.saveRoundtrip.test.ts: потери при загрузке каждый раз выглядели
 * одинаково — поле есть в состоянии и даже пишется в сейв, а загрузчик про него не знает.
 * Заметить это можно только на партии, где у поля НЕ начальное значение.
 *
 * `full<T>()` требует и необязательные поля, поэтому новое поле в типе — ошибка компиляции
 * здесь: его придётся либо заполнить, либо вписать в список временных в самом тесте.
 */
import { D } from '../core/math/format';
import { MARKET_RESOURCES } from '../core/constants/market';
import { useGameStore } from './gameStore';
import { TRADEABLE } from '../core/systems/baseMarket';
import type { LoadedGameState } from './gameSave';
import type {
  ActiveBoost,
  ActiveSignal,
  Artifact,
  ArtifactEffect,
  Caravan,
  Contract,
  DailyReward,
  Enemy,
  GameEnding,
  GridState,
  MasteryCounters,
  LostPlatform,
  Notification,
  PlatformCombatState,
  PlatformEnemy,
  PlayerStats,
  PrestigeState,
  ProceduralGalaxy,
  RandomEvent,
  ResourceState,
  ResourceType,
  Ship,
  SignalReward,
  SpacePlatform,
  TimeBasedReward,
  TradeResourceType,
  TradingOrder,
} from '../core/gameTypes';
import type { GeneratedMapData } from '../core/gameTypes.maps';
import type { HappinessFactor } from '../core/gameTypes.culture';
import type { Quest } from '../core/gameTypes.tutorial';
import type { TileBuildingSettings } from '../core/gameTypes.buildings';
import type { TileJob } from '../core/systems/construction';
import type { BuildingRule } from '../core/systems/buildingRules';
import type { Job } from '../core/systems/jobs';
import type { TraderDeal } from '../core/constants/npcTrader';

/** Требует ВСЕ поля, включая необязательные. */
const full = <T extends object>(value: Required<T>): T => value as T;

const byTrade = <V>(value: (resource: TradeResourceType, index: number) => V): Record<TradeResourceType, V> =>
  Object.fromEntries(TRADEABLE.map((r, i) => [r, value(r, i)])) as Record<TradeResourceType, V>;

/** Та же карта ключей, что в состоянии, но с другими значениями. */
const mapAll = <K extends string, V>(src: Record<K, unknown>, value: (index: number) => V): Record<K, V> =>
  Object.fromEntries(Object.keys(src).map((k, i) => [k, value(i)])) as Record<K, V>;

const PLATFORM_ID = 'platform_full';

/**
 * @param now момент «сейчас»: сроки в сейве абсолютные, и просроченное тик снял бы сам.
 */
export function fullGameState(now: number): LoadedGameState {
  const s = useGameStore.getState();
  const soon = now + 3_600_000;

  const enemy = full<PlatformEnemy>({
    id: 'pe1', type: 'swarm', level: 4, name: 'Рой', maxHp: D(90), hp: D(41), distance: 33, speed: 2,
    damageType: 'mixed', dps: D(7), armor: D(3), shieldPierce: 0.2, armorPierce: 0.3, isBoss: true,
    loot: { credits: 55, resources: { ore: 4 } },
  });

  // Меньше любого базового склада, у каждого ресурса своё число: перепутанные местами видны.
  const amounts = Object.keys(s.resources).map((_, i) => 0.5 + i / 1000);
  const resources = Object.fromEntries(
    Object.entries(s.resources).map(([k, v], i) => [
      k,
      { ...v, amount: D(amounts[i]), production: D(-1 - i) } satisfies ResourceState,
    ]),
  ) as Record<ResourceType, ResourceState>;
  // Остаток сверх склада (стартовые ресурсы планеты, «Квантовая Память»).
  resources.steel = full<ResourceState>({ amount: D(5000), max: D(5000), production: D(3), reserve: D(5000) });
  const baseBuffer = Object.fromEntries(
    Object.entries(resources).map(([k, v]) => [k, v.amount.toString()]),
  ) as Partial<Record<ResourceType, string>>;

  const settings = full<Omit<TileBuildingSettings, 'enabled' | 'conditions'>>({
    tileKey: '3,3',
    buildingId: 'iron_mine',
    mode: 'economy',
    autoSell: [{ enabled: true, resource: 'ore', threshold: 60, keepAmount: '3', minPrice: '2' }],
    rules: [
      full<BuildingRule>({
        id: 'r1', name: 'Стоп по энергии', enabled: true, match: 'any',
        triggers: [{ id: 't1', metric: 'energy_coverage', op: 'lt', value: 50 }],
        action: { type: 'disable' },
      }),
    ],
  });

  const makeGrid = (tiles: Record<string, string>, extra: Partial<GridState>): GridState =>
    full<GridState>({
      width: 20,
      height: 20,
      basePos: { x: 9, y: 9 },
      selected: { x: 3, y: 3 },
      tiles,
      tileLevels: Object.fromEntries(Object.keys(tiles).map((k, i) => [k, i + 2])),
      tileEvolutionLevels: Object.fromEntries(Object.keys(tiles).map((k, i) => [k, i + 1])),
      tileDisabled: { '4,3': true },
      tileJobs: {
        '4,4': full<TileJob>({
          kind: 'upgrade', buildingId: 'smelter_mk1', startedAt: now, duration: 9_000_000,
          targetLevel: 5, paidCost: { ore: '11' }, paidCredits: '22',
        }),
      },
      tilePaidCredits: { '3,3': '250' },
      tileUpgradeCredits: { '3,3': '125' },
      deposits: { '3,3': 'ore', '7,7': 'uranium' },
      depositReserves: { '3,3': { left: '123', total: '456' }, '7,7': { left: '0', total: '999' } },
      buffers: { base: { ...baseBuffer }, '3,3': { ore: '8' } },
      activeTransports: [],
      lastDtSeconds: 0.25,
      selectedBuildId: null,
      highlightedBuildingId: null,
      marketPolicy: { '3,3': { ore: { import: true, export: true } } },
      tileSettings: { '3,3': settings },
      cameraX: 11,
      cameraY: 12,
      cameraZoom: 1.7,
      cameraCenter: { px: 512.5, py: 384.25 },
      ...extra,
    });

  const grid = makeGrid({ '3,3': 'iron_mine', '4,3': 'generator_mk1', '4,4': 'smelter_mk1' }, {});
  const platformTiles = { '2,2': 'generator_mk1' };

  const platform = full<Omit<SpacePlatform, 'status'>>({
    id: PLATFORM_ID,
    galaxyId: 'galaxy_2_gas_giants',
    name: 'Орбита-7',
    grid: makeGrid(platformTiles, { width: 10, height: 10, basePos: null, buffers: { base: { ore: '6' } } }),
    buildings: [],
    resources: Object.fromEntries(
      Object.entries(s.resources).map(([k, v], i) => [k, { amount: D(i + 1), max: v.max.mul(2), production: D(i) }]),
    ) as Record<ResourceType, ResourceState>,
    maxHp: D(2100), hp: D(1900), armor: D(55), maxArmor: D(66),
    shieldMaxHp: D(310), shieldHp: D(210), shieldRegenRate: D(8),
    upgrades: { defense: 1, mining: 2, storage: 3 },
    fuelGrace: 123, combat: full<PlatformCombatState>({
      underAttack: true, waveEndsAt: soon, nextWaveAt: soon + 5, enemies: [enemy],
      damagePerSecond: D(9), shieldRegenPerSecond: D(4), turretCount: 2, radarCount: 1,
    }),
  });

  const placed = [...Object.values(grid.tiles), ...Object.values(platformTiles)];
  const reward = { credits: D(5), researchPoints: D(6), influence: D(7) };

  const dailyReward = full<DailyReward>({
    day: 3,
    rewards: { ...reward, resources: { ore: D(8) }, artifact: 'artifact_x' },
    claimed: true,
  });
  const container = full<TimeBasedReward>({
    id: 'c1', name: 'Контейнер', availableAt: now - 5,
    rewards: { credits: D(5), researchPoints: D(6), resources: { ice: D(9) } }, collected: false,
  });
  const signalReward = full<SignalReward>({
    type: 'boost', resources: { ore: D(2) }, credits: D(3), researchPoints: D(4),
    productionMultiplier: 2, boostDuration: 30, energyCost: 0.5, artifact: 'artifact_y', darkMatter: D(5),
  });
  const mastery = mapAll<keyof MasteryCounters, number>(s.stats.mastery, (i) => i + 3);
  const stats = full<PlayerStats>({
    totalPlayTime: 5000,
    sessionsCount: 12,
    // Текущий сеанс пуст: сериализация вливает его длину в totalPlayTime.
    currentSessionStart: now,
    lifetimeResourcesProduced: { ore: D('1e40') },
    lifetimeResourcesSpent: { ore: D('1e39') },
    lifetimeCreditsEarned: D(901),
    lifetimeCreditsSpent: D(902),
    contractsCompleted: 3, enemiesKilled: 4, bossKills: 5, attacksDefended: 6, platformDefenseStreak: 10,
    caravansDelivered: 7, rareEventRewards: 8, chainReactionsSurvived: 9,
    mastery,
    uniquePoliciesActivated: ['eco_friendly', 'war_economy'],
  });

  return {
    resources,
    buildings: s.buildings.map((b) => ({ ...b, count: placed.filter((id) => id === b.id).length })),
    currency: { credits: D('1.5e30'), researchPoints: D(1234), influence: D(567) },
    market: {
      prices: byTrade((_, i) => D(10 + i)),
      event: { id: 'war', name: 'Война', multiplier: 1.4, affected: 'ore' },
      nextUpdateAt: soon,
      history: Object.fromEntries(MARKET_RESOURCES.map((r, i) => [r, [3 + i, 3.5 + i]])),
      contracts: [
        full<Omit<Contract, 'analysis'>>({
          id: 'k1', title: 'Поставка', description: 'Сто руды', requirements: { ore: D(100) },
          rewards: reward, speedBonus: reward, expiresAt: soon, acceptedAt: now - 60_000, tier: 'epic',
        }),
      ],
      orders: [
        full<TradingOrder>({
          id: 'o1', resource: 'ore', type: 'buy', targetPrice: D(2), amount: D(50), collateral: D(100),
          placedAt: now - 1000, expiresAt: soon, boughtAmount: D(7), boughtCredits: D(14),
        }),
      ],
    },
    combat: {
      baseMaxHp: D(1200), baseHp: D(1100), shieldMaxHp: D(300), shieldHp: D(200),
      enemies: [full<Enemy>({ id: 'e1', type: 'brute', maxHp: D(60), hp: D(50), distance: 44, speed: 3, order: 7, power: 2.5 })],
      nextWaveAt: soon, waveEndsAt: soon + 1, nextSpawnAt: soon + 2, lastDamageAt: now - 7,
      threat: 37, wave: { power: 2.5, hullLost: 14, soft: true },
      lastWave: { power: 2.4, lostShare: 0.2, threatBefore: 40, threatAfter: 37, credits: D(120) },
      baseRegenPerSecond: D(1.5), defenseEnergyNeedPerSecond: D(2), defenseEnergyUsedPerSecond: D(3),
      defenseFireRatio: D(0.4), baseDamageTakenPerSecond: D(5), shieldEnergyNeedPerSecond: D(6),
      shieldEnergyUsedPerSecond: D(7), shieldRegenPerSecond: D(8), shieldAbsorbedPerSecond: D(9),
      enemyPressurePerSecond: D(10), enemyPressurePotentialPerSecond: D(11),
    },
    grid,
    research: {
      levels: { ...mapAll(s.research.levels, (i) => i + 1), sector_expansion: 1 },
      technologies: mapAll(s.research.technologies, () => true),
    },
    demons: {
      active: mapAll(s.demons.active, () => true),
      rentPaid: s.demons.rentPaid,
      oracleRecommendationId: null,
      oracleRecommendationRoiSeconds: null,
      brokerExcludeFromAutoSell: byTrade(() => true),
    },
    meta: { lifetimeEnergyProduced: D('1e25'), blueprints: D(4) },
    expedition: { active: true, kind: 'recon', endsAt: soon, reward: { ore: '15' }, lastReport: 'Отчёт', foundArtifactId: 'ancient_1', anomaly: true },
    // Доли роя держит normalizeNanoAllocation: в сумме единица.
    nanoSwarm: { total: 230, allocation: { attack: 0.5, repair: 0.25, boost: 0.25 } },
    ship: {
      installed: { hull: 'hull_mk2', engine: 'engine_mk2', cargo: 'cargo_mk2' },
      unlocked: mapAll(s.ship.unlocked, () => true),
    },
    starChart: { levels: { subspace: 2, anomaly: 3 } },
    aegis: { levels: mapAll(s.aegis.levels, (i) => i + 1) },
    productionMatrix: { levels: mapAll(s.productionMatrix.levels, (i) => i + 1) },
    politics: {
      activePolicies: ['eco_friendly', 'backup_energy'],
      maxActivePolicies: 5,
      lastActivated: { eco_friendly: now - 100 },
    },
    galaxies: {
      currentGalaxyId: 'galaxy_2_gas_giants',
      unlockedGalaxies: ['galaxy_1_nebula_beginning', 'galaxy_2_gas_giants'],
      platforms: [platform],
      autoTransportEnabled: true,
      autoFuelEnabled: true,
      fuelReserve: D(77),
      notifications: [
        full<Notification>({
          id: 'n1', type: 'warning', title: 'Заголовок', message: 'Текст', timestamp: now - 3,
          platformId: PLATFORM_ID, section: 'galaxies', tile: '4,5', routine: true, read: true,
          link: { to: 'market', tab: 'spot', good: 'steel', amount: '5' },
        }),
      ],
      activePlatformId: PLATFORM_ID,
      lostPlatforms: [
        full<LostPlatform>({
          id: 'platform_lost', name: 'Платформа 2', galaxyId: 'galaxy_2_gas_giants', at: now - 700, turrets: 2, powered: false,
        }),
      ],
    },
    fleet: {
      ships: [
        full<Ship>({
          id: 's1', type: 'cruiser', name: 'Крейсер', level: 3, maxHp: D(400), hp: D(350), dps: D(20), armor: D(5),
          speed: 6, assignedTo: PLATFORM_ID, onCall: true, homePost: 'main_base', inBattle: true, status: 'defending', experience: 17.5, upgradeLevel: 2,
        }),
      ],
      autoDefend: false,
      autoRetreat: false,
      battlesSurvived: 4,
      buildQueue: [full<Job>({ id: 'j1', kind: 'ship', target: 'fighter', startedAt: now, duration: 9_000_000, pausedAt: now })],
    },
    pollution: {
      wasteAmount: D(31), radioactiveWasteAmount: D(32), efficiencyMultiplier: 0.9,
      pollutionZones: [{ x: 1, y: 2, radius: 3, intensity: 0.5 }],
    },
    intergalacticLogistics: {
      lastTrip: { fromId: 'main_base', toId: PLATFORM_ID, cargo: { gasoline: D(300) } },
      olderTrips: [{ fromId: PLATFORM_ID, toId: 'main_base', cargo: { ore: D(12) } }],
      caravans: [
        full<Caravan>({
          id: 'cv1', fromId: PLATFORM_ID, toId: 'main_base', fromGalaxyId: 'galaxy_2_gas_giants',
          toGalaxyId: 'galaxy_1_nebula_beginning', cargo: { ore: D(9) }, status: 'under_attack', progress: 0.5,
          departureTime: now - 100, arrivalTime: soon, fuelCost: D(3), fuelPaid: D(2), riskLevel: 0.3,
          defense: D(15), maxDefense: D(300), underAttackBy: [enemy], escortShips: ['s1'],
        }),
      ],
      upgrades: { speed: 1, capacity: 2, defense: 3 },
      autoSendToMainBase: true,
      autoRoutes: [
        { id: 'ar1', fromId: PLATFORM_ID, toId: 'main_base', resource: 'ore', triggerAmount: D(10), sendAmount: D(5), enabled: true },
      ],
    },
    randomEvents: {
      activeEvents: [
        full<RandomEvent>({
          id: 're1', type: 'power_surge', title: 'Всплеск', description: 'Описание', icon: 'i', timestamp: now - 50,
          effects: {
            buildingDamage: { targetCoords: [{ x: 1, y: 1 }], damagePercent: 5, affectedBuildings: ['iron_mine'] },
            resourceGain: { ore: D(3) }, researchPointsGain: D(4),
            productionMultiplier: { duration: 10, multiplier: 1.5, affectedResources: ['ore'] },
            energyLoss: D(5), resourceLoss: { ice: D(6) }, unlockRandomTechnology: true,
          },
          choices: [{ id: 'c', label: 'Да', description: 'Согласиться', outcome: 'ok' }],
          status: 'pending', expiresAt: soon,
        }),
      ],
      eventHistory: [{ type: 'meteor_shower', timestamp: now - 500, title: 'Метеоры', details: 'Собрано 120 руды.' }],
      nextEventAt: soon, eventsEnabled: false, eventFrequencyMultiplier: 1.3,
    },
    achievements: { unlocked: { first_steps: now - 10 }, recentlyUnlocked: [{ achievementId: 'first_steps', unlockedAt: now - 10 }] },
    megastructures: {
      funds: { ring_world: { credits: D(12_345), researchPoints: D(77), influence: D(9), steel: D(4_000) } },
      built: { dyson_sphere: { completedAt: now - 1, buildProgress: 100, active: true } },
      constructionQueue: [{ megastructureId: 'ring_world', startedAt: now, duration: 9_000_000 }],
    },
    endgame: {
      endings: {
        liberator: full<GameEnding>({
          id: 'liberator', name: 'Освободитель', description: 'Описание', epilogue: 'Эпилог',
          requirements: { galaxiesControlled: 3, megastructuresBuilt: ['ring_world'], specialCondition: 'x' },
          unlocked: true, achievedAt: now - 2,
        }),
      },
      currentEndingProgress: { liberator: 80 },
      victoryAchieved: true,
      victoryEndingId: 'liberator',
    },
    prestige: full<PrestigeState>({
      lifetimeQuantumPoints: 70, availableQuantumPoints: 20, prestigeCount: 4,
      upgrades: { quantum_production: 3 }, blueprints: ['steel_mill_mk2'], paidChapters: [1, 2, 3, 4],
      paidGalaxies: ['galaxy_2_gas_giants'],
      runPeakValuePerSec: D(44),
      runStart: { credits: D(11_000), influence: D(500), researchPoints: D(1_000), technologies: true },
      stats: {
        totalPlaytime: 100, totalCreditsEarned: D(200), totalResearchPoints: D(300), maxBuildingsBuilt: 40,
        endingsAchieved: ['liberator'],
      },
      fastModeEnabled: true,
    }),
    ascension: {
      ascensionCount: 2, ascensionPoints: 3, lifetimeAscensionPoints: 4,
      // Правила игры, а не прогресс: при загрузке берутся из констант (decAscension).
      requirements: s.ascension.requirements,
      multipliers: { qpGain: 2, globalProduction: 1.2, researchSpeed: 1.4, startingCredits: 20_000 },
      upgrades: { quantum_boost: 2, production_ascension: 1 },
      unlocks: { infiniteResearch: true, buildingEvolution: true, proceduralGalaxies: true },
      stats: { totalAscensionTime: 10, fastestAscension: 11, totalQuantumPointsEarned: 12 },
    },
    repeatableResearch: {
      researches: { neural_networks: 3 },
      funds: { matter_compression: { ore: D('12345.5') }, quantum_computing: { quantumPoints: D(7) } },
      totalLevelsThisAscension: 3,
      stats: { neural_networks: { totalLevels: 3, highestLevel: 3, totalSpent: { credits: 10 } } },
      history: [{ ascensionNumber: 1, timestamp: now - 1, researches: { neural_networks: 2 }, totalLevels: 2 }],
    },
    proceduralGalaxies: {
      galaxies: [
        full<ProceduralGalaxy>({
          seed: 5, galaxyNumber: 8, discovered: true, completed: true,
          generated: { name: 'X-8', resourceModifiers: { ore: 1.2 }, difficulty: 3, specialFeature: 'quasar' },
          rewards: { uniqueBonus: 'bonus', artifactId: 'a1' },
        }),
      ],
      currentSeed: 777, totalDiscovered: 1,
    },
    artifacts: {
      discovered: [
        full<Artifact>({
          id: 'a1', name: 'Осколок', description: 'Описание', rarity: 'epic', level: 2, maxLevel: 9, source: 'boss',
          discoveredAt: now - 6, slotsRequired: 1,
          effects: [
            full<ArtifactEffect>({ stat: 'energyCapacity', value: 25, isPercentage: true, affectsResource: 'energy' }),
          ],
        }),
      ],
      equipped: ['a1'], maxSlots: 4, usedSlots: 1, totalFound: 5, totalUpgraded: 6,
    },
    retention: {
      dailyLogin: {
        currentStreak: 3, longestStreak: 5, lastLoginDate: '2026-12-20', lastSeenAt: now - 78, totalLogins: 14, rewards: [dailyReward], currentDay: 4,
      },
      timeBasedRewards: { containers: [container], lastCollectionTime: now - 77, collectionInterval: 5_000_000, maxStoredContainers: 3 },
      stats: { ...stats, sessionsCount: 13 },
    },
    signalInterception: {
      activeSignal: full<ActiveSignal>({
        id: 'sig1', type: 'time_warp', position: { x: 10, y: 20 }, spawnedAt: now - 1, expiresAt: soon, duration: 30,
        reward: signalReward, claimed: false,
      }),
      activeBoosts: [
        full<ActiveBoost>({ id: 'b1', type: 'production', startedAt: now - 1, expiresAt: soon, multiplier: 1.5, energyCost: 0, affectedResources: ['ore'] }),
      ],
      nextSignalAt: soon, totalSignalsCaught: 6, totalSignalsMissed: 7, signalsEnabled: false,
    },
    quests: {
      activeQuests: [
        full<Quest>({
          id: 'q_other_run', prestigeRequired: 1, title: 'Задание', description: 'Описание', type: 'produce', target: 'steel',
          targetAmount: 10, currentAmount: 4, reward: { credits: 1, researchPoints: 2, influence: 3, resources: { ore: 4 } },
          isCompleted: false, isActive: true,
        }),
      ],
      completedQuests: ['q_done'],
    },
    scenario: { currentIndex: 2, completedIds: ['a', 'b'], collapsed: true, dismissed: true, unlockedAll: true, stepSet: 7 },
    daily: { day: '2026-12-22', seed: 4242, startedAt: now - 1000, submittedScore: 17.5 },
    icarus: {
      said: { prologue_1: now - 100 },
      log: [{ id: 'prologue_1', text: 'Кто здесь?', at: now - 100, speaker: 'ICARUS', tile: '3,17' }],
      archive: ['frag_1'], verbosity: 'all', lastSpokeAt: now - 100,
    },
    npcTrader: {
      met: true, firstDealDone: true, wants: 'ice', refreshAt: soon, demand: { steel: 12 },
      deals: [full<TraderDeal>({ id: 'd1', gives: 'uranium', givesAmount: 2, wants: 'steel', wantsAmount: 30, tutorial: true })],
    },
    uiPrefs: {
      pinnedResources: ['ore', 'uranium'],
      accountPinsImported: true,
      buildPanel: { onlyPositive: true, onlyAffordable: true, onlyUnlocked: false, sortBy: 'cost', category: 'mining' },
      layout: { icarusLogExpanded: true, minimapOpen: true },
    },
    maps: {
      currentMapId: 'map_barren_moon',
      unlockedMaps: ['map_crash_site', 'map_barren_moon', 'map_ice_giant'],
      mapProgress: { map_crash_site: { completions: 2, bestTime: 900, discovered: true } },
      activeMapData: full<GeneratedMapData>({
        mapId: 'map_barren_moon', startedAt: now - 5000, gridDimensions: { width: 20, height: 20 }, modifiers: ['peaceful'],
        activeEvents: [{ eventId: 'ev', startedAt: now, endsAt: soon }], discoveredArtifacts: ['a1'],
        stats: { buildingsPlaced: 3, resourcesProduced: 4, enemiesDefeated: 5, eventsTriggered: 6 }, completedAt: now - 1,
      }),
      mapSeed: 31337, currentEvent: 'ev', eventHistory: ['ev', 'ev2'],
    },
    culture: {
      culture: D(41), currentLevel: 3, cultureProgress: D(42), culturePerSecond: D(43), totalCultureProduced: D(44),
      happiness: {
        current: 63, productivityMultiplier: 1.1, trend: 'rising', lastUpdated: now - 8,
        factors: [
          full<HappinessFactor>({
            id: 'hf', source: 'museum', category: 'culture', value: 5, description: 'Музей', icon: 'm', temporary: true, expiresAt: soon,
          }),
        ],
      },
      unlockedCultureBuildings: ['museum_mk1'],
    },
    lastTick: now,
    stats,
    energyProduction: D(51), energyConsumption: D(52), energyEfficiency: 0.53, energySupportShare: 0.37,
  };
}
