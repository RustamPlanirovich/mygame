/**
 * НАЧАЛЬНОЕ СОСТОЯНИЕ: чем заполнены секции стора в новой игре.
 *
 * Вынесено из `gameStore.ts` (аудит 12.2026, п. 112). Эти же значения подставляет `gameSave.ts` вместо
 * испорченной или отсутствующей секции сейва, поэтому новое поле сначала появляется здесь.
 * Сетка — `systems/baseGrid.ts`, рынок — `systems/baseMarket.ts`, здания — `constants/buildings.ts`.
 */

import type Decimal from 'break_eternity.js';
import type {
  AegisState,
  CombatState,
  DemonsState,
  ExpeditionState,
  MetaState,
  ProductionMatrixState,
  RandomEventsState,
  ResearchState,
  ResourceState,
  ResourceType,
  ShipState,
  StarChartState,
  TradeResourceType,
} from '../gameTypes';
import { D } from '../math/format';
import { balanceDecimal } from '../tuning/balance';
import { BASE_EVENT_INTERVAL_MIN } from './randomEvents';
import { TRADER_WANTS } from './npcTrader';
import { EMPTY_MASTERY } from '../systems/demonMastery';
import { BASE_ASCENSION_REQUIREMENTS } from './ascension';
import { getTotalPrestigeBonuses } from './prestige';
import { STARTER_QUESTS } from './quests';
import { SCENARIO_STEP_SET } from './scenario';
import { BASE_MAX_HP, firstWaveDelaySeconds } from './combatParams';

export const INITIAL_RESEARCH: ResearchState = {
  levels: {
    kernel_speed: 0,
    logistics_bandwidth: 0,
    storage_caps: 0,
    trade_margin: 0,
    combat_protocols: 0,
    sector_expansion: 0,
  },
  technologies: {
    // Era 1: Starting technology
    basic_mining: true,
    simple_power: false,
    basic_processing: false,
    solar_panels: false,
    // Era 2
    gas_exploration: false,
    oil_drilling: false,
    advanced_processing: false,
    plastics_glass: false,
    semiconductors: false,
    gas_power: false,
    // Era 3
    microchips: false,
    computers: false,
    displays: false,
    robotics: false,
    automation: false,
    // Era 4
    advanced_weapons: false,
    artillery: false,
    defense_systems: false,
    radar_tech: false,
    nuclear_physics: false,
    nuclear_power: false,
    advanced_defense: false,
    // Era 5
    rocket_science: false,
    satellites: false,
    spaceships: false,
    interplanetary: false,
    first_colony: false,
    // Era 6
    intergalactic_gates: false,
    space_stations: false,
    quantum_tech: false,
    advanced_colonies: false,
    galactic_fleet: false,
    // Era 6: Развлечения и Культура - Фаза 3
    entertainment_industry: false,
    digital_media: false,
    cultural_renaissance: false,
    // Era 7
    megastructures: false,
    time_control: false,
    quantum_teleport: false,
    ai_restoration: false,
    galactic_rule: false,
    // Era 7: Социальные сети и Биотех - Фаза 3
    social_engineering: false,
    cloud_computing: false,
    biotechnology: false,
    genetic_engineering: false,
    // Era 8: Мегаструктуры - Фаза 3
    megastructure_engineering: false,
    warp_physics: false,
    antimatter_synthesis: false,
    // Era 9: Трансцендентность - Фаза 3
    singularity_science: false,
    transcendence: false,
  },
};

export const INITIAL_DEMONS: DemonsState = {
  active: {
    smart_broker: false,
    overclocker: false,
    oracle: false,
    supplier: false,
    scrubber: false,
    geologist: false,
    archivist: false,
    night_shift: false,
  },
  rentPaid: {
    smart_broker: false,
    overclocker: false,
    oracle: false,
    supplier: false,
    scrubber: false,
    geologist: false,
    archivist: false,
    night_shift: false,
  },
  oracleRecommendationId: null,
  oracleRecommendationRoiSeconds: null,
  brokerExcludeFromAutoSell: {} as Record<TradeResourceType, boolean>,
};

export const INITIAL_META: MetaState = {
  lifetimeEnergyProduced: D(0),
  blueprints: D(0),
};

export const INITIAL_CURRENCY = {
  credits: D(1000),
  researchPoints: D(0),
  influence: D(0),
};

/*
 * Стартовые кредиты, очки исследований и влияние — параметры (группа «Старт игры»).
 * INITIAL_CURRENCY остаётся значением из кода: это объект, который уезжает в состояние и
 * служит запасным значением при разборе сейва, и геттеры в нём превратили бы каждое чтение
 * селектора в новое значение. Сбросы берут валюту из startingCurrency().
 */
const START_CREDITS = balanceDecimal(
  {
    key: 'start.credits',
    group: 'Старт игры',
    section: 'Валюта',
    label: 'Стартовые кредиты',
    hint: 'Без бонусов престижа и вознесения; планета может поднять до своего минимума',
    unit: '₡',
    default: 1000,
    min: 0,
    max: 1e15,
    step: 100,
  },
  INITIAL_CURRENCY.credits,
);
const START_RESEARCH_POINTS = balanceDecimal(
  {
    key: 'start.research_points',
    group: 'Старт игры',
    section: 'Валюта',
    label: 'Стартовые очки исследований',
    default: 0,
    min: 0,
    max: 1e12,
    step: 10,
  },
  INITIAL_CURRENCY.researchPoints,
);
const START_INFLUENCE = balanceDecimal(
  {
    key: 'start.influence',
    group: 'Старт игры',
    section: 'Валюта',
    label: 'Стартовое влияние',
    default: 0,
    min: 0,
    max: 1e12,
    step: 10,
  },
  INITIAL_CURRENCY.influence,
);

/** Валюта нового забега с правками. Без правок — сам INITIAL_CURRENCY, как и раньше. */
export function startingCurrency(): typeof INITIAL_CURRENCY {
  const credits = START_CREDITS.dec();
  const researchPoints = START_RESEARCH_POINTS.dec();
  const influence = START_INFLUENCE.dec();
  if (
    credits === INITIAL_CURRENCY.credits &&
    researchPoints === INITIAL_CURRENCY.researchPoints &&
    influence === INITIAL_CURRENCY.influence
  ) {
    return INITIAL_CURRENCY;
  }
  return { credits, researchPoints, influence };
}

export const INITIAL_EXPEDITION: ExpeditionState = {
  active: false,
  kind: 'recon',
  endsAt: 0,
  reward: null,
  lastReport: null,
  anomaly: false,
};

export const INITIAL_SHIP: ShipState = {
  installed: {
    hull: 'hull_mk1',
    engine: 'engine_mk1',
    cargo: 'cargo_mk1',
  },
  unlocked: {
    hull_mk1: true,
    hull_mk2: false,
    engine_mk1: true,
    engine_mk2: false,
    cargo_mk1: true,
    cargo_mk2: false,
  },
};

export const INITIAL_STAR_CHART: StarChartState = {
  levels: {
    subspace: 0,
    anomaly: 0,
  },
};

export const INITIAL_AEGIS: AegisState = {
  levels: {
    smart_targeting: 0,
    encryption: 0,
    shield_boost: 0,
    turret_overdrive: 0,
    auto_repair: 0,
  },
};

export const INITIAL_PRODUCTION_MATRIX: ProductionMatrixState = {
  levels: {
    cold_fusion: 0,
    molecular_stability: 0,
    auto_sort: 0,
  },
};

export const INITIAL_POLITICS: import('../gameTypes').PoliticsState = {
  activePolicies: [],
  maxActivePolicies: 3, // Start with 3 active policy slots
};

export const INITIAL_GALAXIES: import('../gameTypes').GalaxiesState = {
  currentGalaxyId: 'galaxy_1_nebula_beginning',
  unlockedGalaxies: ['galaxy_1_nebula_beginning'],
  platforms: [],
  autoTransportEnabled: false,
  autoFuelEnabled: false,
  fuelReserve: D(1000), // Начальный запас топлива
  notifications: [],
  lostPlatforms: [],
};

export const INITIAL_FLEET: import('../gameTypes').FleetState = {
  ships: [],
  autoDefend: true,
  battlesSurvived: 0,
  buildQueue: [],
};

export const INITIAL_POLLUTION: import('../gameTypes').PollutionState = {
  wasteAmount: D(0),
  radioactiveWasteAmount: D(0),
  efficiencyMultiplier: 1.0,
  pollutionZones: [],
};

export const INITIAL_INTERGALACTIC_LOGISTICS: import('../gameTypes').IntergalacticLogisticsState = {
  caravans: [],
  upgrades: {
    speed: 0,
    capacity: 0,
    defense: 0,
  },
  autoSendToMainBase: false,
  autoRoutes: [],
};

export const INITIAL_RANDOM_EVENTS: RandomEventsState = {
  activeEvents: [],
  eventHistory: [],
  nextEventAt: Date.now() + BASE_EVENT_INTERVAL_MIN,
  eventsEnabled: true,
  eventFrequencyMultiplier: 1.0,
};

/**
 * События нового забега. Отсрочка — от его начала: в INITIAL_RANDOM_EVENTS она посчитана при загрузке
 * страницы, и после пяти минут игры каждый престиж начинался событием на первом же шаге — часто подарком.
 */
export const freshRandomEvents = (now: number): RandomEventsState => ({
  ...INITIAL_RANDOM_EVENTS,
  nextEventAt: now + BASE_EVENT_INTERVAL_MIN,
});

export const INITIAL_ACHIEVEMENTS: import('../gameTypes').AchievementsState = {
  unlocked: {},
  recentlyUnlocked: [],
};

/**
 * Начальная статистика игрока. Раньше этот объект дублировался в четырёх местах (initial state,
 * resetGame, два места сброса), и добавление счётчика означало правку всех четырёх — так и
 * появлялись пропущенные поля.
 */
/**
 * Начальный прогресс сценария (bigplan.md, пункты 20, 29). Отдельный от обучения: обучение
 * одноразовое, сценарий живёт всю игру и у каждого слота свой.
 */
export const INITIAL_SCENARIO: import('../gameTypes.tutorial').ScenarioState = {
  currentIndex: 0,
  completedIds: [],
  // Первая глава — развёрнутой: одной строкой игрок не узнавал, что делать и где (bigplan 71).
  // Со второй карточка сворачивается сама после выполненного шага (Scens/17, §3.3).
  collapsed: false,
  dismissed: false,
  unlockedAll: false,
  stepSet: SCENARIO_STEP_SET,
};

/** Обычная партия: карты дня нет (Scens/19, этап 7). */
export const INITIAL_DAILY: import('../gameTypes').DailyRunState = {
  day: null,
  seed: null,
  startedAt: 0,
  submittedScore: null,
};

/**
 * Начальный голос ИКАРа (Scens/15, §2). Пустой `said` означает, что пролог ещё не звучал:
 * именно это, а не отдельный флаг, — признак нового забега.
 */
export const INITIAL_ICARUS: import('../gameTypes.tutorial').IcarusState = {
  said: {},
  log: [],
  archive: [],
  verbosity: 'new',
  lastSpokeAt: 0,
};

/**
 * Сколько реплик держим в логе. Было 30 — ровно под плашку; с вкладкой «Реплики» в архиве
 * (Scens/17, §3.4) лог стал тем местом, где пропущенное можно перечитать, и 30 реплик — это
 * один вечер. Сотня коротких строк в сейве — единицы килобайт.
 */
export const ICARUS_LOG_LIMIT = 100;

/**
 * Торговец до знакомства не существует (Scens/15, §4): ни панели, ни предложений.
 * Пустые deals — не «ещё не загрузились», а «сцена ещё не сыграна».
 */
export const INITIAL_NPC_TRADER: import('./npcTrader').NpcTraderState = {
  met: false,
  firstDealDone: false,
  wants: TRADER_WANTS,
  deals: [],
  refreshAt: 0,
  demand: {},
};

/**
 * Настройки интерфейса по умолчанию (bigplan.md, пункт 30.2).
 *
 * Шесть стартовых пинов — те же, что раньше стояли умолчанием в колонке
 * `users.pinned_resources`: список выбран так, чтобы новичок сразу видел базовое
 * сырьё, а не пустую строку. Энергии в нём нет: её запас шапка показывает всегда.
 */
/**
 * Сколько ресурсов имеет смысл держать в строке TopBar. Ограничение визуальное:
 * дальше строка переносится и вытесняет валюты.
 */
export const MAX_PINNED_RESOURCES = 14;

export const INITIAL_UI_PREFS: import('../gameTypes').UiPrefsState = {
  // Без тёмной материи: экзотика восьмой эры на первом экране новичка ни о чём не говорит.
  // Лёд последним: до Исследовательского Центра он не нужен, а на телефоне видны только первые два (bigplan 77).
  pinnedResources: ['ore', 'carbon', 'steel', 'ice'],
  accountPinsImported: false,
  buildPanel: {
    onlyPositive: false,
    onlyAffordable: false,
    onlyUnlocked: true,
    sortBy: 'name',
    category: 'all',
  },
  // Главный экран — это карта (Scens/17, §2): лог и мини-карта стартуют свёрнутыми.
  layout: {
    icarusLogExpanded: false,
    minimapOpen: false,
  },
};

export const INITIAL_PLAYER_STATS: import('../gameTypes').PlayerStats = {
  totalPlayTime: 0,
  sessionsCount: 0,
  currentSessionStart: 0,
  lifetimeResourcesProduced: {},
  lifetimeResourcesSpent: {},
  lifetimeCreditsEarned: D(0),
  lifetimeCreditsSpent: D(0),
  contractsCompleted: 0,
  // Ручные действия, за которые открываются подпрограммы (Scens/19, этап 5).
  mastery: { ...EMPTY_MASTERY },
  // Счётчики событий (bigplan.md, пункты 11 и 26) — см. комментарий у PlayerStats.
  enemiesKilled: 0,
  bossKills: 0,
  attacksDefended: 0,
  platformDefenseStreak: 0,
  caravansDelivered: 0,
  rareEventRewards: 0,
  chainReactionsSurvived: 0,
  uniquePoliciesActivated: [],
};

export const INITIAL_MEGASTRUCTURES: import('../gameTypes').MegastructuresState = {
  funds: {},
  built: {},
  constructionQueue: [],
};

export const INITIAL_ENDGAME: import('../gameTypes').EndgameState = {
  endings: {},
  currentEndingProgress: {},
  victoryAchieved: false,
};

export const INITIAL_PRESTIGE: import('../gameTypes').PrestigeState = {
  lifetimeQuantumPoints: 0,
  availableQuantumPoints: 0,
  prestigeCount: 0,
  upgrades: {},
  blueprints: [],
  paidChapters: [],
  paidGalaxies: [],
  runPeakValuePerSec: D(0),
  stats: {
    totalPlaytime: 0,
    totalCreditsEarned: D(0),
    totalResearchPoints: D(0),
    maxBuildingsBuilt: 0,
    endingsAchieved: [],
  },
  fastModeEnabled: false,
};

// ============================================================================
// Ascension System - Initial State (infinitely.md Phase 2)
// ============================================================================
export const INITIAL_ASCENSION: import('../gameTypes').AscensionState = {
  ascensionCount: 0,
  ascensionPoints: 0,
  lifetimeAscensionPoints: 0,
  /*
   * Требования вознесения — правила игры, а не прогресс игрока, поэтому берутся из
   * constants/ascension.ts, а не переписываются здесь числом. Копия расходилась:
   * порог престижей опустили с 10 до 6 в константах, а сейв продолжал бы носить 10.
   */
  requirements: { ...BASE_ASCENSION_REQUIREMENTS },
  multipliers: {
    qpGain: 1.0,
    globalProduction: 1.0,
    researchSpeed: 1.0,
    startingCredits: 0,
  },
  upgrades: {},
  unlocks: {
    infiniteResearch: false,
    buildingEvolution: false,
    proceduralGalaxies: false,
  },
  stats: {
    totalAscensionTime: 0,
    fastestAscension: 0,
    totalQuantumPointsEarned: 0,
  },
};

/**
 * Валюта, с которой начинается забег: база плюс стартовые бонусы престижа и вознесения.
 *
 * Одна формула на два места: performPrestige выдаёт ровно эти значения при сбросе, а
 * calculatePrestigeGain вычитает их из текущего баланса, чтобы стартовый бонус не
 * пересчитывался в Quantum Points. Разъедутся эти два расчёта — и престиж снова станет
 * самоокупаемым.
 */
export function getRunStartCurrency(
  prestige: import('../gameTypes').PrestigeState,
  ascension: import('../gameTypes').AscensionState,
): { credits: Decimal; influence: Decimal; researchPoints: Decimal } {
  const bonuses = getTotalPrestigeBonuses(prestige);
  const base = startingCurrency();
  return {
    credits: base.credits
      .add(bonuses.startingCredits)
      .add(ascension.multipliers.startingCredits),
    influence: base.influence.add(bonuses.startingInfluence),
    // «Квантовый Стартер» обещал 1k RP за уровень с самого начала, а выдавал ноль (bigplan 59).
    researchPoints: base.researchPoints.add(bonuses.startingResearchPoints),
  };
}

// ============================================================================
// Repeatable Research - Initial State (infinitely.md Phase 3)
// ============================================================================
export const INITIAL_REPEATABLE_RESEARCH: import('../gameTypes').RepeatableResearchState = {
  researches: {},
  funds: {},
  totalLevelsThisAscension: 0,
  stats: {},
  history: [],
};

// ============================================================================
// Procedural Galaxies - Initial State (infinitely.md Phase 5)
// ============================================================================
export const INITIAL_PROCEDURAL_GALAXIES: import('../gameTypes').ProceduralGalaxyState = {
  galaxies: [],
  currentSeed: Date.now(),
  totalDiscovered: 0,
};

// ============================================================================
// Artifacts - Initial State (infinitely.md Phase 6)
// ============================================================================
export const INITIAL_ARTIFACTS: import('../gameTypes').ArtifactState = {
  discovered: [],
  equipped: [],
  maxSlots: 2,
  usedSlots: 0,
  totalFound: 0,
  totalUpgraded: 0,
};

// Retention - Initial State (infinitely.md - Retention Mechanics)
// ============================================================================
export const INITIAL_RETENTION: import('../gameTypes').RetentionState = {
  dailyLogin: {
    currentStreak: 0,
    longestStreak: 0,
    lastLoginDate: '',
    totalLogins: 0,
    rewards: [], // Will be generated on first load
    currentDay: 1,
  },
  timeBasedRewards: {
    containers: [],
    lastCollectionTime: Date.now(),
    collectionInterval: 4 * 60 * 60 * 1000, // 4 hours
    maxStoredContainers: 2,
  },
  stats: { ...INITIAL_PLAYER_STATS, currentSessionStart: Date.now() },
};

// Signal Interception - Initial State (infinitely.md - Active Play Bonuses)
// Signal Interception - Initial State (infinitely.md - Active Play Bonuses)
// ============================================================================
export const INITIAL_SIGNAL_INTERCEPTION: import('../gameTypes').SignalInterceptionState = {
  activeSignal: null,
  activeBoosts: [],
  nextSignalAt: Date.now() + (3 * 60 * 1000), // Первый сигнал через 3 минуты
  totalSignalsCaught: 0,
  totalSignalsMissed: 0,
  signalsEnabled: true,
};

// Maps - Initial State (Phase 4)
// ============================================================================
export const INITIAL_MAPS: import('../gameTypes.maps').ActiveMapState = {
  // Место крушения, а не мирная тренировочная площадка: у первой главы есть оборона (Scens/18, §0).
  currentMapId: 'map_crash_site',
  unlockedMaps: ['map_crash_site', 'map_training_ground', 'map_barren_moon'],
  mapProgress: {},
  activeMapData: null,
  mapSeed: Date.now(),
  currentEvent: null,
  eventHistory: [],
};

// Culture - Initial State (Phase 7)
// ============================================================================
export const INITIAL_CULTURE: import('../gameTypes.culture').CultureState = {
  culture: D(0),
  currentLevel: 1,
  cultureProgress: D(0),
  culturePerSecond: D(0),
  totalCultureProduced: D(0),
  happiness: {
    current: 50,
    factors: [],
    productivityMultiplier: 1.0,
    trend: 'stable',
    lastUpdated: Date.now(),
  },
  unlockedCultureBuildings: [],
};

// Quests - Initial State
// ============================================================================
export const INITIAL_QUESTS: import('../gameTypes.tutorial').QuestState = {
  activeQuests: [...STARTER_QUESTS],
  completedQuests: [],
};

export const INITIAL_RESOURCES: Record<ResourceType, ResourceState> = {
  energy: { amount: D(50), max: D(500), production: D(0) },
  ore: { amount: D(0), max: D(1000), production: D(0) },
  ice: { amount: D(0), max: D(800), production: D(0) },
  carbon: { amount: D(0), max: D(800), production: D(0) },
  steel: { amount: D(0), max: D(300), production: D(0) },
  dark_matter: { amount: D(0), max: D(50), production: D(0) },
  // Фаза 2: Базовые новые ресурсы
  natural_gas: { amount: D(0), max: D(500), production: D(0) },
  oil: { amount: D(0), max: D(500), production: D(0) },
  gasoline: { amount: D(0), max: D(300), production: D(0) },
  plastic: { amount: D(0), max: D(400), production: D(0) },
  glass: { amount: D(0), max: D(400), production: D(0) },
  chemicals: { amount: D(0), max: D(300), production: D(0) },
  sand: { amount: D(0), max: D(1000), production: D(0) },
  // Фаза 2.3: Металлические ресурсы
  uranium: { amount: D(0), max: D(200), production: D(0) },
  chrome: { amount: D(0), max: D(300), production: D(0) },
  titanium: { amount: D(0), max: D(300), production: D(0) },
  // Фаза 2.4-2.5: Продвинутые ресурсы
  copper: { amount: D(0), max: D(400), production: D(0) },
  semiconductors: { amount: D(0), max: D(200), production: D(0) },
  dynamite: { amount: D(0), max: D(150), production: D(0) },
  fiber: { amount: D(0), max: D(250), production: D(0) },
  // Фаза 2.6: Сложные производственные ресурсы
  integrated_circuit: { amount: D(0), max: D(150), production: D(0) },
  battery: { amount: D(0), max: D(180), production: D(0) },
  engine: { amount: D(0), max: D(120), production: D(0) },
  display: { amount: D(0), max: D(160), production: D(0) },
  computer: { amount: D(0), max: D(100), production: D(0) },
  liquid_fuel: { amount: D(0), max: D(350), production: D(0) },
  chrome_alloy: { amount: D(0), max: D(200), production: D(0) },
  titanium_alloy: { amount: D(0), max: D(200), production: D(0) },
  enriched_uranium: { amount: D(0), max: D(80), production: D(0) },
  // Фаза 2.7: Военные ресурсы
  weapon: { amount: D(0), max: D(150), production: D(0) },
  artillery: { amount: D(0), max: D(100), production: D(0) },
  radar: { amount: D(0), max: D(120), production: D(0) },
  nuclear_bomb: { amount: D(0), max: D(50), production: D(0) },
  // Фаза 2.8: Космические ресурсы
  jet_engine: { amount: D(0), max: D(80), production: D(0) },
  satellite: { amount: D(0), max: D(60), production: D(0) },
  rocket: { amount: D(0), max: D(50), production: D(0) },
  spaceship: { amount: D(0), max: D(40), production: D(0) },
  console: { amount: D(0), max: D(90), production: D(0) },
  space_station: { amount: D(0), max: D(20), production: D(0) },
  // Фаза 2.9: Специальные ресурсы
  robot: { amount: D(0), max: D(70), production: D(0) },
  // Фаза 8.1: Экология
  waste: { amount: D(0), max: D(10000), production: D(0) },
  radioactive_waste: { amount: D(0), max: D(5000), production: D(0) },
  // Фаза 3: T6 - Развлечения (Entertainment)
  music_album: { amount: D(0), max: D(100), production: D(0) },
  movie: { amount: D(0), max: D(60), production: D(0) },
  video_game: { amount: D(0), max: D(80), production: D(0) },
  streaming_service: { amount: D(0), max: D(30), production: D(0) },
  vr_headset: { amount: D(0), max: D(70), production: D(0) },
  ar_glasses: { amount: D(0), max: D(80), production: D(0) },
  gaming_console: { amount: D(0), max: D(90), production: D(0) },
  smart_tv: { amount: D(0), max: D(80), production: D(0) },
  // Фаза 3: T6 - Культура (Culture)
  artwork: { amount: D(0), max: D(50), production: D(0) },
  sculpture: { amount: D(0), max: D(40), production: D(0) },
  literature: { amount: D(0), max: D(80), production: D(0) },
  architecture: { amount: D(0), max: D(40), production: D(0) },
  fashion: { amount: D(0), max: D(60), production: D(0) },
  jewelry: { amount: D(0), max: D(50), production: D(0) },
  // Фаза 3: T7 - Социальные сети и коммуникации
  social_network: { amount: D(0), max: D(20), production: D(0) },
  messaging_app: { amount: D(0), max: D(30), production: D(0) },
  search_engine: { amount: D(0), max: D(15), production: D(0) },
  cloud_service: { amount: D(0), max: D(25), production: D(0) },
  ai_assistant: { amount: D(0), max: D(25), production: D(0) },
  cryptocurrency: { amount: D(0), max: D(20), production: D(0) },
  // Фаза 3: T7 - Медицина и биотех
  medicine: { amount: D(0), max: D(80), production: D(0) },
  vaccine: { amount: D(0), max: D(50), production: D(0) },
  bioimplant: { amount: D(0), max: D(40), production: D(0) },
  gene_therapy: { amount: D(0), max: D(25), production: D(0) },
  cryonics: { amount: D(0), max: D(30), production: D(0) },
  // Фаза 3: T8 - Мегаструктуры и инфраструктура
  orbital_habitat: { amount: D(0), max: D(15), production: D(0) },
  dyson_component: { amount: D(0), max: D(10), production: D(0) },
  warp_core: { amount: D(0), max: D(10), production: D(0) },
  quantum_computer: { amount: D(0), max: D(15), production: D(0) },
  antimatter: { amount: D(0), max: D(5), production: D(0) },
  // Фаза 3: T9 - Трансцендентные ресурсы
  singularity_core: { amount: D(0), max: D(3), production: D(0) },
  time_crystal: { amount: D(0), max: D(3), production: D(0) },
  dimensional_rift: { amount: D(0), max: D(2), production: D(0) },
  omega_matter: { amount: D(0), max: D(1), production: D(0) },
  ascension_essence: { amount: D(0), max: D(1), production: D(0) },
};

export const INITIAL_COMBAT: CombatState = {
  baseMaxHp: BASE_MAX_HP.dec(),
  baseHp: BASE_MAX_HP.dec(),

  shieldMaxHp: D(0),
  shieldHp: D(0),

  enemies: [],
  nextWaveAt: Date.now() + firstWaveDelaySeconds(true) * 1000,
  waveEndsAt: 0,
  nextSpawnAt: 0,

  threat: 0,
  wave: null,
  lastWave: null,

  // Base regen tracking
  lastDamageAt: 0,
  baseRegenPerSecond: D(0),

  defenseEnergyNeedPerSecond: D(0),
  defenseEnergyUsedPerSecond: D(0),
  defenseFireRatio: D(0),
  baseDamageTakenPerSecond: D(0),

  shieldEnergyNeedPerSecond: D(0),
  shieldEnergyUsedPerSecond: D(0),
  shieldRegenPerSecond: D(0),
  shieldAbsorbedPerSecond: D(0),

  enemyPressurePerSecond: D(0),
  enemyPressurePotentialPerSecond: D(0),
};
