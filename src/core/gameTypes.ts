import type { PanelSectionId } from '../features/uiStore';
import type Decimal from 'break_eternity.js';
import type { Job } from './systems/jobs';
import type { CultureState } from './gameTypes.culture';
import type { GuildBoost } from './systems/guildBoosts';
import type { GoalTarget } from './systems/goalLinks';
import type { WaveReport, WaveRun } from './systems/waveThreat';

export type ResourceType = 
  | 'energy' 
  | 'ore' 
  | 'ice' 
  | 'carbon' 
  | 'steel' 
  | 'dark_matter'
  // Фаза 2: Базовые новые ресурсы
  | 'natural_gas'
  | 'oil'
  | 'gasoline'
  | 'plastic'
  | 'glass'
  | 'chemicals'
  | 'sand'
  // Фаза 2.3: Металлические ресурсы
  | 'uranium'
  | 'chrome'
  | 'titanium'
  // Фаза 2.4-2.5: Продвинутые ресурсы
  | 'copper'
  | 'semiconductors'
  | 'dynamite'
  | 'fiber'
  // Фаза 2.6: Сложные производственные ресурсы
  | 'integrated_circuit'
  | 'battery'
  | 'engine'
  | 'display'
  | 'computer'
  | 'liquid_fuel'
  | 'chrome_alloy'
  | 'titanium_alloy'
  | 'enriched_uranium'
  // Фаза 2.7: Военные ресурсы
  | 'weapon'
  | 'artillery'
  | 'radar'
  | 'nuclear_bomb'
  // Фаза 2.8: Космические ресурсы
  | 'jet_engine'
  | 'satellite'
  | 'rocket'
  | 'spaceship'
  | 'console'
  | 'space_station'
  // Фаза 2.9: Специальные ресурсы
  | 'robot'
  // Фаза 8.1: Экология
  | 'waste'
  | 'radioactive_waste'
  // Фаза 3: T6 - Развлечения (Entertainment)
  | 'music_album'
  | 'movie'
  | 'video_game'
  | 'streaming_service'
  | 'vr_headset'
  | 'ar_glasses'
  | 'gaming_console'
  | 'smart_tv'
  // Фаза 3: T6 - Культура (Culture)
  | 'artwork'
  | 'sculpture'
  | 'literature'
  | 'architecture'
  | 'fashion'
  | 'jewelry'
  // Фаза 3: T7 - Социальные сети и коммуникации
  | 'social_network'
  | 'messaging_app'
  | 'search_engine'
  | 'cloud_service'
  | 'ai_assistant'
  | 'cryptocurrency'
  // Фаза 3: T7 - Медицина и биотех
  | 'medicine'
  | 'vaccine'
  | 'bioimplant'
  | 'gene_therapy'
  | 'cryonics'
  // Фаза 3: T8 - Мегаструктуры и инфраструктура
  | 'orbital_habitat'
  | 'dyson_component'
  | 'warp_core'
  | 'quantum_computer'
  | 'antimatter'
  // Фаза 3: T9 - Трансцендентные ресурсы
  | 'singularity_core'
  | 'time_crystal'
  | 'dimensional_rift'
  | 'omega_matter'
  | 'ascension_essence';

// Explicit trade list (avoid automatically trading late-game / special resources).
export type TradeResourceType = 
  | 'ore' 
  | 'ice' 
  | 'carbon' 
  | 'steel'
  | 'natural_gas'
  | 'oil'
  | 'gasoline'
  | 'plastic'
  | 'glass'
  | 'sand'
  // Фаза 2.3: Металлические ресурсы
  | 'uranium'
  | 'chrome'
  | 'titanium'
  // Фаза 2.4-2.5: Продвинутые ресурсы
  | 'copper'
  | 'semiconductors'
  | 'dynamite'
  | 'fiber'
  // Фаза 2.6: Сложные производственные ресурсы
  | 'integrated_circuit'
  | 'battery'
  | 'engine'
  | 'display'
  | 'computer'
  | 'liquid_fuel'
  | 'chrome_alloy'
  | 'titanium_alloy'
  | 'enriched_uranium'
  // Фаза 2.7: Военные ресурсы
  | 'weapon'
  | 'artillery'
  | 'radar'
  | 'nuclear_bomb'
  // Фаза 2.8: Космические ресурсы
  | 'jet_engine'
  | 'satellite'
  | 'rocket'
  | 'spaceship'
  | 'console'
  | 'space_station'
  // Фаза 2.9: Специальные ресурсы
  | 'robot'
  // Фаза 3: Торгуемые T6-T7 ресурсы
  | 'music_album'
  | 'movie'
  | 'video_game'
  | 'vr_headset'
  | 'ar_glasses'
  | 'gaming_console'
  | 'smart_tv'
  | 'artwork'
  | 'sculpture'
  | 'literature'
  | 'fashion'
  | 'jewelry'
  | 'medicine'
  | 'vaccine'
  | 'cryptocurrency';

export type UpgradeId =
  | 'kernel_speed'
  | 'logistics_bandwidth'
  | 'storage_caps'
  | 'trade_margin'
  | 'combat_protocols'
  | 'sector_expansion';

export interface ResearchState {
  levels: Record<UpgradeId, number>;
  technologies: Record<TechnologyId, boolean>; // Unlocked technologies
}

// Technology IDs organized by era
export type TechnologyId = 
  // Era 1: Восстановление (Recovery)
  | 'basic_mining'           // 0 RP (starting)
  | 'simple_power'           // 100 RP
  | 'basic_processing'       // 200 RP
  | 'solar_panels'           // 500 RP
  // Era 2: Индустриализация (Industrialization)
  | 'gas_exploration'        // 1000 RP
  | 'oil_drilling'           // 1500 RP
  | 'advanced_processing'    // 2000 RP
  | 'plastics_glass'         // 3000 RP
  | 'semiconductors'         // 5000 RP
  | 'gas_power'              // 4000 RP
  // Era 3: Электроника (Electronics)
  | 'microchips'             // 8000 RP
  | 'computers'              // 12000 RP
  | 'displays'               // 10000 RP
  | 'robotics'               // 15000 RP
  | 'automation'             // 20000 RP
  // Era 4: Военная промышленность (Military Industry)
  | 'advanced_weapons'       // 25000 RP
  | 'artillery'              // 30000 RP
  | 'defense_systems'        // 35000 RP
  | 'radar_tech'             // 28000 RP
  | 'nuclear_physics'        // 40000 RP
  | 'nuclear_power'          // 50000 RP
  | 'advanced_defense'       // 55000 RP
  // Era 5: Космическая эра (Space Era)
  | 'rocket_science'         // 60000 RP
  | 'satellites'             // 70000 RP
  | 'spaceships'             // 100000 RP
  | 'interplanetary'         // 120000 RP
  | 'first_colony'           // 150000 RP
  // Era 6: Галактическая экспансия (Galactic Expansion)
  | 'intergalactic_gates'    // 200000 RP
  | 'space_stations'         // 250000 RP
  | 'quantum_tech'           // 300000 RP
  | 'advanced_colonies'      // 350000 RP
  | 'galactic_fleet'         // 500000 RP
  // Era 6: Развлечения и Культура (Entertainment & Culture) - Фаза 3
  | 'entertainment_industry' // 300000 RP
  | 'digital_media'          // 400000 RP
  | 'cultural_renaissance'   // 350000 RP
  // Era 7: Социальные сети и Биотех (Social & Biotech) - Фаза 3
  | 'social_engineering'     // 600000 RP
  | 'cloud_computing'        // 700000 RP
  | 'biotechnology'          // 800000 RP
  | 'genetic_engineering'    // 1000000 RP
  // Era 7: Доминация (Domination)
  | 'megastructures'         // 600000 RP
  | 'time_control'           // 800000 RP
  | 'quantum_teleport'       // 1000000 RP
  | 'ai_restoration'         // 1500000 RP
  | 'galactic_rule'          // 2000000 RP
  // Era 8: Мегаструктуры и Инфраструктура - Фаза 3
  | 'megastructure_engineering' // 2000000 RP
  | 'warp_physics'              // 3000000 RP
  | 'antimatter_synthesis'      // 5000000 RP
  // Era 9: Трансцендентность - Фаза 3
  | 'singularity_science'       // 10000000 RP
  | 'transcendence';            // 50000000 RP

export interface Technology {
  id: TechnologyId;
  name: string;
  description: string;
  era: number;
  cost: number; // Research points required
  prerequisites: TechnologyId[]; // Technologies that must be unlocked first
  unlocks: {
    buildings?: BuildingType[];
    resources?: ResourceType[];
    special?: string[]; // Special unlocks (мегаструктуры, концовки, и т.д.)
  };
}

export type DemonId =
  | 'smart_broker'
  | 'overclocker'
  | 'oracle'
  // Демоны со сдельной оплатой (см. DEMON_DEFS / DEMON_BALANCE в constants/progression.ts).
  | 'supplier'
  | 'scrubber'
  | 'geologist'
  | 'archivist'
  | 'night_shift';

export type NanoSwarmChannel = 'attack' | 'repair' | 'boost';

// Policy system types
export type PolicyCategory = 'production' | 'energy' | 'economic' | 'science' | 'military' | 'space' | 'special';

export type PolicyId = 
  // Production policies
  | 'overtime'
  | 'production_efficiency'
  | 'gas_synthesis'
  | 'double_silicon'
  | 'smart_production'
  | 'waste_recycling'
  | 'robotization'
  | 'mass_production'
  | 'industrial_revolution'
  | 'chain_optimization'
  // Energy policies
  | 'energy_saving'
  | 'energy_priority'
  | 'backup_energy'
  | 'atomic_boost'
  | 'solar_grid'
  | 'energy_independence'
  // Economic policies
  | 'free_market'
  | 'export_economy'
  | 'tax_benefits'
  | 'bitcoin_boom'
  | 'credit_program'
  | 'trade_routes'
  // Science policies
  | 'scientific_breakthrough'
  | 'quantum_computing'
  | 'experimental_science'
  | 'academic_freedom'
  // Military policies
  | 'military_economy'
  | 'defense_reinforcement'
  | 'aggressive_expansion'
  | 'peaceful_coexistence'
  // Space policies
  /*
   * Здесь были investments, colonial_expansion, space_fleet и galaxy_exploration. В игре нет
   * ни слайса колоний, ни времени постройки кораблей (buildShip выдаёт корабль мгновенно, поле
   * buildTime не читается), ни прогресса открытия галактик — это булев гейт по технологии.
   * Эти политики списывали влияние и не делали ничего, а реализовать их без изобретения новых
   * подсистем нельзя.
   */
  | 'terraforming'
  // Special policies
  | 'eco_friendly'
  | 'innovations'
  | 'megaprojects'
  | 'time_accelerator'
  | 'quantum_stability'
  | 'divine_machine';

export interface Policy {
  id: PolicyId;
  name: string;
  description: string;
  category: PolicyCategory;
  influenceCost: number; // Cost to activate
  influenceUpkeep: number; // Cost per second to keep active
  prerequisites?: TechnologyId[]; // Technologies required to unlock
  effects: {
    // Multipliers (1.0 = no change, 1.3 = +30%, 0.7 = -30%)
    productionMultiplier?: number;
    energyConsumptionMultiplier?: number;
    energyProductionMultiplier?: number;
    buildingCostMultiplier?: number;
    researchMultiplier?: number;
    tradePriceMultiplier?: number;
    // Specific building type multipliers
    buildingTypeMultipliers?: Record<BuildingType, number>;
    // Credits per second bonus
    creditsPerSecond?: Decimal;
    // Other special effects
    specialEffect?: string;
  };
  risks?: string[]; // Potential negative effects
}

export interface PoliticsState {
  activePolicies: PolicyId[];
  maxActivePolicies: number; // How many policies can be active at once
  // Track when each policy was last activated (for cooldowns if needed)
  lastActivated?: Partial<Record<PolicyId, number>>;
}

export interface NanoSwarmState {
  // Total pool of nanobots the player can distribute.
  total: number;
  // Fractions 0..1 that sum to 1.
  allocation: Record<NanoSwarmChannel, number>;
}

export interface DemonsState {
  active: Record<DemonId, boolean>;
  // Telemetry: whether rent was successfully paid on the last tick.
  rentPaid: Record<DemonId, boolean>;
  oracleRecommendationId: string | null;
  oracleRecommendationRoiSeconds: number | null;
  // Smart-Broker: какие ресурсы НЕ продавать автоматически
  brokerExcludeFromAutoSell: Record<TradeResourceType, boolean>;
}

export interface CurrencyState {
  credits: Decimal;
  researchPoints: Decimal;
  influence: Decimal;
}

export interface MetaState {
  lifetimeEnergyProduced: Decimal;
  // Soft currency from expeditions, used for Production Matrix upgrades.
  blueprints: Decimal;
}

export type ProductionMatrixUpgradeId = 'cold_fusion' | 'molecular_stability' | 'auto_sort';

export interface ProductionMatrixState {
  levels: Record<ProductionMatrixUpgradeId, number>;
}

export interface ExpeditionState {
  active: boolean;
  kind: 'recon';
  endsAt: number;
  // Reward stored as stringified decimals for save compatibility.
  reward: Partial<Record<TradeResourceType, string>> | null;
  lastReport: string | null;
  /** Древний артефакт из последнего вылета: отчёт предлагает его надеть. */
  foundArtifactId?: string | null;
  // Optional metadata for reports.
  anomaly?: boolean;
}

export type StarChartUpgradeId = 'subspace' | 'anomaly';

export interface StarChartState {
  levels: Record<StarChartUpgradeId, number>;
}

export type AegisUpgradeId = 'smart_targeting' | 'encryption' | 'shield_boost' | 'turret_overdrive' | 'auto_repair';

export interface AegisState {
  levels: Record<AegisUpgradeId, number>;
}

export type ShipSlot = 'hull' | 'engine' | 'cargo';

export type ShipModuleId =
  | 'hull_mk1'
  | 'hull_mk2'
  | 'engine_mk1'
  | 'engine_mk2'
  | 'cargo_mk1'
  | 'cargo_mk2';

export interface ShipState {
  installed: Record<ShipSlot, ShipModuleId>;
  // Unlocked modules can be installed.
  unlocked: Record<ShipModuleId, boolean>;
}

export interface ResourceState {
  amount: Decimal;
  max: Decimal;
  production: Decimal;
  /**
   * Запас сверх склада: стартовые ресурсы планеты и сохранённое «Квантовой Памятью» (аудит
   * 12.2026, п. 60 и 63). Пока он есть, лимит склада не режет остаток; поле только тает
   * вслед за тратами и исчезает, как только остаток помещается в склад (recomputeCaps).
   */
  reserve?: Decimal;
}

export type BuildingType = string;

export interface GridCoord {
  x: number;
  y: number;
}

export interface ProximityRule {
  type: 'bonus' | 'penalty' | 'required' | 'incompatible';
  targetBuildingType?: BuildingType | BuildingType[];
  targetCategory?: 'mining' | 'energy' | 'production' | 'military' | 'research' | 'space' | 'storage';
  radius: number;
  multiplier: number;
  minCount?: number;
  maxCount?: number;
  description: string;
}

export interface Building {
  id: string;
  name: string;
  description: string;
  baseCost: Partial<Record<ResourceType, Decimal>>;
  creditCost?: Decimal; // Cost in credits (if not specified, uses baseCost for backward compatibility)
  costFactor: number;
  production: Partial<Record<ResourceType, Decimal>>;
  consumption?: Partial<Record<ResourceType, Decimal>>;
  energyConsumption?: Decimal; // Passive energy consumption per second (always active)
  productionMultipliers?: Partial<Record<ResourceType, Decimal>>; // Used as max storage bonus for resources
  powerGridRadius?: number; // Radius of power grid coverage (for power plants and substations)
  logisticsRadius?: number; // Radius of logistics coverage (for warehouses and logistics centers)
  combat?: {
    dps: Decimal;
    energyPerSecond: Decimal;
  };
  defense?: {
    // Adds base shield capacity.
    shieldMaxHp: Decimal;
    // Regeneration rate while wave is active (if energy is available).
    shieldRegenPerSecond: Decimal;
    // Energy cost while regenerating the shield.
    energyPerSecond: Decimal;
  };
  count: number;
  level?: number; // Building level (1-500), affects production/consumption
  evolutionLevel?: number; // Evolution tier (0 = no evolution, 1 = first tier, etc.)
  coord?: GridCoord; // Координаты здания на сетке
  proximityRules?: ProximityRule[]; // Правила близости для здания
  proximityMultiplier?: number; // Текущий множитель от близости
}

export interface Enemy {
  id: string;
  type: 'scout' | 'brute' | 'swarmer';
  maxHp: Decimal;
  hp: Decimal;
  // 1.0 = spawned far away, 0.0 = reached the base
  distance: number;
  // Distance units per second (from 1.0 to 0.0)
  speed: number;
  /** Номер в волне: по нему флот решает, кого перехватить (core/systems/fleetBattle.ts). */
  order?: number;
  /** Сила волны, с которой он пришёл (core/systems/waveThreat.ts). Нет — паспортный враг. */
  power?: number;
}

export interface CombatState {
  baseMaxHp: Decimal;
  baseHp: Decimal;

  shieldMaxHp: Decimal;
  shieldHp: Decimal;

  enemies: Enemy[];
  nextWaveAt: number;
  waveEndsAt: number;
  nextSpawnAt: number;

  /** Угроза: от неё растёт сила волн, ниже нуля — послабление (core/systems/waveThreat.ts, bigplan 72). */
  threat: number;
  /** Волна, исход которой ещё не решён; null — подводить нечего. */
  wave: WaveRun | null;
  lastWave: WaveReport | null;

  // Base regen tracking
  lastDamageAt: number; // Timestamp когда база последний раз получила урон
  baseRegenPerSecond: Decimal; // Текущая скорость регенерации базы

  // Telemetry for UX: helps explain why defense is weak or base is losing HP.
  defenseEnergyNeedPerSecond: Decimal;
  defenseEnergyUsedPerSecond: Decimal;
  // 0..1, how much of potential defense output is currently realized (energy-limited).
  defenseFireRatio: Decimal;
  // Base HP loss rate caused by enemy impacts.
  baseDamageTakenPerSecond: Decimal;

  // Shield telemetry (UX)
  shieldEnergyNeedPerSecond: Decimal;
  shieldEnergyUsedPerSecond: Decimal;
  shieldRegenPerSecond: Decimal;
  shieldAbsorbedPerSecond: Decimal;

  // Enemy pressure telemetry (UX)
  enemyPressurePerSecond: Decimal;
  enemyPressurePotentialPerSecond: Decimal;
}

export interface MarketEvent {
  id: 'none' | 'war' | 'deficit' | 'oversupply' | 'normal' | 'surplus' | 'boom' | 'crisis';
  name: string;
  // 1.0 = no change. Applied to all resource prices.
  multiplier: number;
  affected?: TradeResourceType;
}

export interface MarketState {
  prices: Record<TradeResourceType, Decimal>;
  event: MarketEvent;
  nextUpdateAt: number;
  // Цены для графика «Торговли», старые — в начале ряда (core/systems/marketHistory.ts).
  history?: Partial<Record<TradeResourceType, number[]>>;
  // Active contracts available for the player
  contracts?: Contract[];
  // Trading orders (buy/sell orders placed by player)
  orders?: TradingOrder[];
}

export interface ContractResourceAnalysis {
  resource: ResourceType;
  needed: Decimal; // Сколько всего нужно
  current: Decimal; // Сколько сейчас есть
  remaining: Decimal; // Сколько ещё нужно
  production: Decimal; // Производство в секунду
  etaSeconds: number; // Секунд до готовности
  willComplete: boolean; // Успеет ли к дедлайну
  isBottleneck: boolean; // Это узкое место?
}

export interface ContractAnalysis {
  perResource: ContractResourceAnalysis[];
  /** no_room — груз больше склада базы: ждать бесполезно (bigplan 71). */
  overallStatus: 'on_track' | 'at_risk' | 'will_fail' | 'ready' | 'no_room';
  criticalResource: ResourceType | null; // Самый проблемный ресурс
  suggestion: string; // Подсказка игроку
  timeToComplete: number; // Секунд до полного выполнения
  speedBonus: boolean; // Получит ли бонус за скорость
}

export interface Contract {
  id: string;
  title: string;
  description: string;
  // Resources required to complete
  requirements: Partial<Record<ResourceType, Decimal>>;
  // Rewards for completion
  rewards: {
    credits?: Decimal;
    researchPoints?: Decimal;
    influence?: Decimal;
  };
  // Speed bonus (awarded if completed in less than half the time)
  speedBonus?: {
    credits?: Decimal;
    researchPoints?: Decimal;
    influence?: Decimal;
  };
  // Expiration timestamp
  expiresAt: number;
  // When contract was accepted
  acceptedAt: number;
  // Difficulty tier (affects rewards)
  tier: 'easy' | 'medium' | 'hard' | 'epic';
  // Analysis data (computed dynamically)
  analysis?: ContractAnalysis;
}

export interface TradingOrder {
  id: string;
  resource: TradeResourceType;
  type: 'buy' | 'sell';
  // Target price at which order executes
  targetPrice: Decimal;
  // Amount to trade
  amount: Decimal;
  // Collateral locked (for buy orders it's credits, for sell orders it's resources)
  collateral: Decimal;
  // When order was placed
  placedAt: number;
  // When order expires
  expiresAt: number;
  /** Уже выкуплено частями — на складе не хватало места (bigplan 77): итог называет ордер целиком. */
  boughtAmount?: Decimal;
  boughtCredits?: Decimal;
}

export interface GridCoord {
  x: number;
  y: number;
}

export interface GridLink {
  from: GridCoord;
  to: GridCoord;
  resource: ResourceType;
  enabled?: boolean;
}

export type DepositType = 
  | 'ore' 
  | 'ice' 
  | 'carbon' 
  // Фаза 2: Новые месторождения
  | 'natural_gas' 
  | 'oil' 
  | 'sand'
  // Фаза 2.3: Металлические месторождения
  | 'uranium'
  | 'chrome'
  | 'titanium'
  // Фаза 2.4: Медные месторождения
  | 'copper';

// Фаза 6: Система галактик
export type GalaxyId = 
  | 'galaxy_1_nebula_beginning' // Туманность Начала (стартовая)
  | 'galaxy_2_gas_giants'        // Газовые Гиганты
  | 'galaxy_3_crystal_belts'     // Кристальные Пояса
  | 'galaxy_4_uranium_depths'    // Урановые Недра
  | 'galaxy_5_metal_asteroids'   // Металлические Астероиды
  | 'galaxy_6_energy_nebula'     // Туманность Энергии
  | 'galaxy_7_ancient_ruins';    // Древние Руины

export type GalaxyDangerLevel = 'very_low' | 'low' | 'medium' | 'high' | 'very_high' | 'extreme';

export interface Galaxy {
  id: GalaxyId;
  name: string;
  description: string;
  dangerLevel: GalaxyDangerLevel;
  // Bonus multipliers for certain resource types
  resourceBonuses?: Partial<Record<ResourceType, number>>;
  // Enemies that spawn in this galaxy (now uses EnemyType from enemies.ts)
  enemyTypes?: string[]; // Array of EnemyType
  enemyLevelRange?: [number, number]; // Min and max enemy level
  bossChance?: number; // Chance of boss spawn (0-1)
  // Technology requirement to unlock
  unlockRequirement?: TechnologyId;
  /**
   * Цена открытия (AGENT_SCENARIO_IMPLEMENTATION, P1.1): маяк, транспорт и право на маршрут.
   * Не задана — бесплатно (стартовая галактика). Параметры — в редакторе игры.
   */
  unlockCost?: { credits: number; influence: number };
  // Available deposit types in this galaxy
  availableDeposits: DepositType[];
  // Visual theme
  theme?: {
    backgroundColor?: string;
    tileColor?: string;
  };
}

export interface PlatformCombatState {
  // Current attack wave on this platform
  underAttack: boolean;
  waveEndsAt: number; // timestamp
  nextWaveAt: number; // timestamp
  enemies: PlatformEnemy[];
  // Damage tracking
  damagePerSecond: Decimal;
  shieldRegenPerSecond: Decimal;
  // Defense systems
  turretCount: number;
  radarCount: number;
  // radarRange («множитель дальности турелей») убран в bigplan 52: у боя платформы нет
  // дальности, число не читалось. Радар теперь прибавляет урон — см. platformDefense.ts.
}

export interface PlatformEnemy {
  id: string;
  type: string; // EnemyType from enemies.ts
  level: number; // Enemy level 1-20
  name: string; // Display name
  maxHp: Decimal;
  hp: Decimal;
  distance: number; // 0-1 (1 = far, 0 = contact)
  speed: number;
  damageType: 'physical' | 'energy' | 'mixed'; // Damage type
  dps: Decimal; // Base DPS
  armor: Decimal;
  shieldPierce: number; // 0-1
  armorPierce: number; // 0-1
  isBoss: boolean;
  // Loot on death
  loot?: {
    credits: number;
    resources: Record<string, number>;
  };
}

/** Почему клетка платформы находится в текущем состоянии (bigplan.md, пункт 45). */
export type PlatformTileState =
  /** Производит. */
  | 'working'
  /** Идёт стройка или апгрейд. */
  | 'building'
  /** Добытчик стоит не на своей жиле — не производит вообще. */
  | 'no_deposit'
  /** Энергии в сети платформы нет. */
  | 'no_power'
  /** Нет входного сырья на складе платформы. */
  | 'no_input'
  /** Электростанция без топлива: энергии она не даёт (bigplan 73). */
  | 'no_fuel'
  /** Склад платформы забит по всем выпускаемым ресурсам. */
  | 'storage_full'
  /** Здание без производства: турель, щит, радар. */
  | 'support';

/**
 * Итоги тика одной платформы — то, что панель платформ и инспектор клетки показывают
 * игроку словами (bigplan.md, пункт 45). Считает `core/systems/platformProduction.ts`.
 *
 * Только простые значения: объект живёт один тик и в сохранение не попадает.
 */
export interface PlatformStatus {
  energyProduction: number;
  energyConsumption: number;
  /** 0..1 — множитель выпуска при дефиците энергии. */
  energyEfficiency: number;
  working: number;
  building: number;
  noPower: number;
  noInput: number;
  /** Электростанций без топлива. */
  noFuel: number;
  noDeposit: number;
  storageFull: number;
  support: number;
  /** Каких входов не хватило: подсказка «привезите караваном». */
  missingInputs: ResourceType[];
  /** Топливо электростанций платформы: чем они живут и надолго ли его хватит. */
  fuel: PlatformFuel[];
  /** Сколько платформа делает, ед./с, — до вычета того, что тратят её же здания; энергии здесь нет. */
  made: Partial<Record<ResourceType, number>>;
  /** Состояние каждой занятой клетки — инспектор объясняет простой конкретного здания. */
  tileStates: Record<string, PlatformTileState>;
}

export interface PlatformFuel {
  resource: ResourceType;
  /** Какую часть нужного станции получили за шаг, 0..1. */
  share: number;
  /** На сколько секунд хватит; null — не убывает: платформа делает его сама или станции не жгут. */
  left: number | null;
  /** Станции живут на отсрочке, а не на топливе. */
  grace: boolean;
  /** Насколько полон бак, 0..1: полный бак — не «мало топлива», даже если его хватает на девять минут. */
  fill?: number;
}

export interface SpacePlatform {
  id: string;
  galaxyId: GalaxyId;
  name: string;
  // Grid state for this platform
  grid: GridState;
  // Buildings on this platform
  buildings: Building[];
  // Resources stored on this platform
  resources: Record<ResourceType, ResourceState>;
  // Defense stats
  maxHp: Decimal;
  hp: Decimal;
  armor: Decimal;         // Reduces physical damage
  maxArmor: Decimal;
  shieldMaxHp: Decimal;
  shieldHp: Decimal;
  shieldRegenRate: Decimal; // Shield regen per second
  // Platform upgrades
  upgrades?: {
    defense?: number;    // Defense level (increases HP, shield, armor)
    mining?: number;     // Mining efficiency boost
    storage?: number;    // Storage capacity boost
  };
  // Combat state
  combat: PlatformCombatState;
  /*
   * Итоги последнего тика платформы (bigplan.md, пункт 45): энергобаланс и разбивка клеток
   * по причинам простоя. Считается каждый тик заново, поэтому в сейв НЕ пишется — иначе в
   * состоянии появилось бы второе, устаревающее мнение о том, работает ли платформа.
   */
  status?: PlatformStatus;
  /**
   * Сколько секунд станции ещё проработают без топлива (bigplan 73). Раньше оно было не нужно, и у
   * платформ из прежних сохранений бак пуст: без отсрочки они остались бы без турелей в ту же минуту,
   * как игра обновилась. У новых платформ — ноль.
   */
  fuelGrace?: number;
}

export type ShipType = 'fighter' | 'corvette' | 'cruiser' | 'dreadnought' | 'flagship';

export interface Ship {
  id: string;
  type: ShipType;
  name: string;
  level: number; // 1-10
  // Combat stats
  maxHp: Decimal;
  hp: Decimal;
  dps: Decimal; // Damage per second
  armor: Decimal;
  speed: number; // Movement speed (0-1)
  // Assignment
  /** Пост: 'main_base', id платформы или каравана. Нет — корабль в резерве. */
  assignedTo?: string;
  /** Вызван из резерва «Автозащитой»: после боя вернётся. У приписанного игроком поля нет. */
  onCall?: boolean;
  /** Пост, с которого корабль ушёл охранять караван: после рейса он на него вернётся (bigplan 73). */
  homePost?: string;
  /** Стоит на посту, где идёт бой: кончится — корабль его пережил (FleetState.battlesSurvived). */
  inBattle?: boolean;
  status: 'idle' | 'defending' | 'attacking' | 'damaged' | 'repairing';
  // Experience and upgrades
  experience: number;
  upgradeLevel: number; // Additional upgrade level beyond base level
}

export interface FleetState {
  ships: Ship[];
  /** Резерв сам летит туда, где идёт бой (core/systems/fleetBattle.ts). */
  autoDefend: boolean;
  /** Уходить на ремонт у порога прочности, а не гибнуть. Нет поля — включено. */
  autoRetreat?: boolean;
  /**
   * Сколько раз корабль вышел из боя живым — у базы, у платформы или при караване (bigplan 72).
   * Считается с начала забега: престиж начинает флот заново, а забег и есть глава.
   */
  battlesSurvived: number;
  /**
   * Очередь постройки кораблей (bigplan.md, пункт 25).
   *
   * До этого здесь лежала `productionQueue` с полями `progress` и `timeRemaining` —
   * ЧЕТВЁРТОЕ представление таймера в проекте, которое при этом никто не заполнял и не
   * читал: `buildShip` создавал корабль мгновенно, а `buildTime` в каталоге кораблей был
   * мёртвым числом. Теперь это обычные задачи общего движка core/systems/jobs.ts,
   * `target` — тип корабля.
   */
  buildQueue: Job[];
}

export interface PollutionState {
  // Total waste accumulated
  wasteAmount: Decimal;
  // Total radioactive waste accumulated
  radioactiveWasteAmount: Decimal;
  // Efficiency penalty from pollution (0-1, where 1 = no penalty)
  efficiencyMultiplier: number;
  // Visualize pollution zones on map
  pollutionZones: Array<{
    x: number;
    y: number;
    radius: number;
    intensity: number; // 0-1
  }>;
}

export interface Notification {
  id: string;
  type: 'attack' | 'warning' | 'success' | 'info';
  title: string;
  message: string;
  timestamp: number;
  platformId?: string; // For platform-related notifications
  /** Раздел, который открывает клик по уведомлению (bigplan 59: «перейти к культуре»). */
  section?: PanelSectionId;
  /** Клетка базы, о которой речь: клик ведёт к ней карту («жила выработана» — где именно?). */
  tile?: string;
  /** Точное место — вкладка, товар, окно (core/systems/goalLinks.ts). Важнее, чем `tile` и `section` (bigplan 77). */
  link?: GoalTarget;
  /** Рядовое: на телефоне плашкой не показываем — она одна на экран и закрывает тревогу (bigplan 73). */
  routine?: boolean;
  read: boolean;
}

/** Погибшая платформа — запись в панели платформ (bigplan 71, А8). */
export interface LostPlatform {
  id: string;
  name: string;
  galaxyId: GalaxyId;
  /** Date.now() в момент гибели. */
  at: number;
  /** Турелей стояло и была ли у них энергия: из этого складывается причина. */
  turrets: number;
  powered: boolean;
}

export interface GalaxiesState {
  // Currently active galaxy
  currentGalaxyId: GalaxyId;
  // Unlocked galaxies
  unlockedGalaxies: GalaxyId[];
  // Space platforms in each galaxy
  platforms: SpacePlatform[];
  // Auto-transport resources to main station?
  autoTransportEnabled: boolean;
  /** Автовывоз возвращается с топливом для станций платформы. */
  autoFuelEnabled: boolean;
  // Fuel resources for transport
  fuelReserve: Decimal;
  // Notifications
  notifications: Notification[];
  // Currently active platform for management (optional)
  activePlatformId?: string;
  /** Последние погибшие платформы, новые впереди. Уведомление живёт пять секунд, а запись остаётся. */
  lostPlatforms: LostPlatform[];
}

export interface GridState {
  width: number;
  height: number;
  /**
   * Клетка базы, закреплённая расширением сектора (см. getBasePos). Нет поля — база в центре:
   * так стоит любое свежее поле, а поле растёт только вправо и вниз, и без закрепления центр
   * уезжал бы с каждым купленным уровнем.
   */
  basePos?: GridCoord | null;
  selected: GridCoord | null;
  // key = "x,y"; value = buildingId
  tiles: Record<string, string>;
  // key = "x,y"; value = building level (1-500) [Фаза 8.5]
  tileLevels?: Record<string, number>;
  // key = "x,y"; value = evolution level (0-3) [Phase 4: Building Evolution]
  tileEvolutionLevels?: Record<string, number>;
  // key = "x,y"; value = disabled state (true = building is disabled) [Phase 11: Building Management]
  tileDisabled?: Record<string, boolean>;
  /*
   * Незавершённые постройки и улучшения (bigplan.md, пункты 18–19).
   * key = "x,y". Клетка уже занята и оплачена, но здание ещё не работает: пока работа
   * в этой карте, тайл считается отключённым (см. effectiveDisabledTiles).
   * Работа хранит абсолютное время старта, поэтому достраивается за оффлайн сама.
   */
  tileJobs?: Record<string, import('./systems/construction').TileJob>;
  /*
   * Сколько кредитов ЗАПЛАЧЕНО за постройку здания на клетке, десятичной строкой. key = "x,y".
   * Снос возвращает долю именно этого, а не цены из каталога: здания, поставленные до того, как
   * постройка стала стоить кредитов (аудит 12.2026, п. 72), достались даром, и возврат за них
   * печатал бы деньги. Нет записи — не платили ничего.
   */
  tilePaidCredits?: Record<string, string>;
  /*
   * Сколько кредитов заплачено за УЛУЧШЕНИЯ здания на клетке. Понижение и разбор руины отдают ₡ только
   * отсюда: доля сегодняшней цены на уровне 174 печатала миллиарды (bigplan 71, А1).
   */
  tileUpgradeCredits?: Record<string, string>;
  // key = "x,y"; value = deposit type (where extraction buildings can be placed)
  deposits?: Record<string, DepositType>;
  /*
   * Остаток месторождения по клеткам (bigplan.md, пункт 38). key = "x,y".
   * Источники иссякаемы: добытчик вычитает отсюда ровно то, что произвёл, а на нуле
   * считается РАЗРУШЕННЫМ. Отдельного флага «разрушено» нет намеренно — он мог бы
   * разойтись с остатком; см. isTileRuined в core/systems/deposits.ts.
   */
  depositReserves?: import('./systems/deposits').DepositReserves;
  // key = "x,y" (and special key "base"); values are stringified decimals
  buffers: Record<string, Partial<Record<ResourceType, string>>>;
  // Active transports for visualization (auto-logistics)
  activeTransports?: Array<{
    from: { x: number; y: number };
    to: { x: number; y: number };
    resource: ResourceType;
    amount: string; // stringified decimal
  }>;
  // last simulation dt in seconds (for UI diagnostics)
  lastDtSeconds: number;
  selectedBuildId: string | null;
  // ID здания для подсветки на карте (когда пользователь выбирает тип здания)
  highlightedBuildingId?: string | null;

  // Per-tile market policies for trade resources (fallback behavior).
  // key = "x,y"; value = per-resource toggles.
  marketPolicy?: Record<string, Partial<Record<TradeResourceType, { import?: boolean; export?: boolean }>>>;
  
  // ФАЗА 5: Продвинутые настройки зданий (режимы, приоритеты, автопродажа, условия)
  tileSettings?: Record<string, import('./gameTypes.buildings').TileBuildingSettings>;
  
  // Camera persistence
  cameraX?: number;
  cameraY?: number;
  cameraZoom?: number;
  /**
   * Точка поля под серединой экрана. Сдвиг выше — в пикселях того экрана, где его записали: с компьютера телефон
   * открывал пустоту (bigplan 77). Нет — сейв прежний, и остаётся сдвиг.
   */
  cameraCenter?: { px: number; py: number };
}

// Фаза 8.6: Система случайных событий
export type RandomEventType =
  | 'meteor_shower'           // Метеоритный дождь
  | 'scientific_breakthrough' // Научный прорыв
  | 'pirate_raid'            // Пиратский рейд
  | 'cosmic_anomaly'         // Космическая аномалия
  | 'chain_reaction'         // Цепная реакция
  | 'synergy_discovery'      // Синергетическое открытие
  | 'power_surge'            // Скачок энергии (позитивный)
  | 'power_outage'           // Перегрузка сети (блэкаут)
  | 'resource_cache'         // Найден тайник с ресурсами
  | 'solar_flare';           // Солнечная вспышка

export interface RandomEvent {
  id: string;
  type: RandomEventType;
  title: string;
  description: string;
  icon: string;
  timestamp: number;
  // Эффекты события
  effects?: {
    // Урон зданиям
    buildingDamage?: {
      targetCoords?: GridCoord[]; // Конкретные координаты или случайные
      damagePercent: number; // Процент урона (для будущей системы HP зданий)
      affectedBuildings?: string[]; // ID пострадавших зданий
    };
    // Рейд отбил корабль на посту у этой платформы: потерь нет (bigplan 80)
    repelledAt?: string;
    // Бонус к ресурсам
    resourceGain?: Partial<Record<ResourceType, Decimal>>;
    // Бонус к очкам исследований
    researchPointsGain?: Decimal;
    // Временный множитель производства
    productionMultiplier?: {
      duration: number; // миллисекунды
      multiplier: number;
      affectedResources?: ResourceType[];
    };
    // Потеря энергии
    energyLoss?: Decimal;
    // Потеря ресурсов
    resourceLoss?: Partial<Record<ResourceType, Decimal>>;
    // Разблокировка случайной технологии
    unlockRandomTechnology?: boolean;
  };
  // Выбор игрока (если есть)
  choices?: Array<{
    id: string;
    label: string;
    description: string;
    outcome: string; // ID эффекта
  }>;
  // Статус события
  status: 'pending' | 'active' | 'resolved' | 'expired';
  // Когда событие истечет (для активных эффектов)
  expiresAt?: number;
}

export interface RandomEventsState {
  // Активные события
  activeEvents: RandomEvent[];
  // История событий (последние 20)
  eventHistory: Array<{
    // Гибель платформы — не случайное событие, но искать её идут в этот же журнал (bigplan 71, А8).
    type: RandomEventType | 'platform_lost';
    timestamp: number;
    title: string;
    /** Что событие дало или отняло — теми же словами, что в уведомлении. Нет у записей из старых сейвов. */
    details?: string;
  }>;
  // Следующее событие
  nextEventAt: number;
  // Настройки
  eventsEnabled: boolean;
  eventFrequencyMultiplier: number; // 1.0 = normal, 2.0 = twice as often
}

// ============================================================================
// Daily Rewards & Retention Systems (infinitely.md - Retention Mechanics)
// ============================================================================

export interface DailyReward {
  day: number;                      // День (1-7)
  rewards: {
    credits?: Decimal;
    researchPoints?: Decimal;
    influence?: Decimal;
    resources?: Partial<Record<ResourceType, Decimal>>;
    artifact?: string;              // ID артефакта (для особых дней)
  };
  claimed: boolean;
}

export interface DailyLoginState {
  currentStreak: number;            // Текущая серия дней подряд
  longestStreak: number;            // Рекорд серии
  lastLoginDate: string;            // ISO date string (YYYY-MM-DD)
  /** Когда игрока видели последний раз, мс: по нему рвётся серия. Нет у старых сейвов (bigplan 77). */
  lastSeenAt?: number;
  totalLogins: number;              // Всего входов
  rewards: DailyReward[];           // Календарь наград на 7 дней
  currentDay: number;               // Текущий день в цикле (1-7)
}

export interface TimeBasedReward {
  id: string;
  name: string;
  availableAt: number;              // Timestamp когда можно собрать
  rewards: {
    credits?: Decimal;
    researchPoints?: Decimal;
    resources?: Partial<Record<ResourceType, Decimal>>;
  };
  collected: boolean;
}

export interface TimeBasedRewardsState {
  containers: TimeBasedReward[];   // Доступные контейнеры
  lastCollectionTime: number;       // Когда последний раз собирали
  collectionInterval: number;       // Интервал в мс (4 часа = 14400000)
  maxStoredContainers: number;      // Максимум контейнеров (2-3)
}

/**
 * Забег на карте дня (Scens/19, этап 7). Живёт в сейве слота: карта дня — отдельный слот,
 * и после перезагрузки игра обязана помнить, что это он и когда начался.
 */
export interface DailyRunState {
  /** 'YYYY-MM-DD' (UTC) или null — обычная партия. */
  day: string | null;
  seed: number | null;
  /** Когда забег начался, мс. Через DAILY_RUN_MINUTES счёт отправляется один раз. */
  startedAt: number;
  /** Отправленный счёт (пик ₡/с) или null, пока не отправлен. */
  submittedScore: number | null;
}

/** Ручные действия, за которые открываются подпрограммы (core/systems/demonMastery.ts). */
export interface MasteryCounters {
  /** Продажи на бирже и торговцу — руками. */
  manualSales: number;
  /** Покупки на бирже — руками. */
  manualPurchases: number;
  /** Снесённые клетки. */
  manualDemolitions: number;
  /** Запущенные улучшения клеток. */
  manualUpgrades: number;
  /** Поставленные добытчики на жилах. */
  minersPlaced: number;
  /** Исследованные технологии. */
  technologiesResearched: number;
  /** Поставленные здания — все. */
  buildingsPlaced: number;
}

export interface PlayerStats {
  totalPlayTime: number;            // Секунд всего
  sessionsCount: number;            // Количество сессий
  currentSessionStart: number;      // Timestamp начала текущей сессии
  /** Выпуск зданий и офлайн-добыча за всё время, без энергии — см. core/systems/producedTotals.ts. */
  lifetimeResourcesProduced: Partial<Record<ResourceType, Decimal>>;
  lifetimeResourcesSpent: Partial<Record<ResourceType, Decimal>>;
  lifetimeCreditsEarned: Decimal;
  lifetimeCreditsSpent: Decimal;
  /**
   * Выполненных контрактов за всё время.
   *
   * Нужен для условий концовок: checkEndingRequirements считает «помощь цивилизациям» как
   * contracts/5, а стор передавал туда захардкоженный 0 с TODO — из-за чего концовка
   * «Помогите 100 цивилизациям» была недостижима в принципе.
   */
  contractsCompleted: number;

  /*
   * КУМУЛЯТИВНЫЕ СЧЁТЧИКИ СОБЫТИЙ (bigplan.md, пункты 11 и 26).
   *
   * Десять типов условий достижений были недостижимы не из-за ошибки в проверке, а потому что
   * игра вообще не считала нужную величину: в achievementsHelpers на их месте стояли `TODO` и
   * `return false`. Вывести их постфактум из состояния нельзя — убитый босс и отбитая волна
   * не оставляют следа в стейте, — поэтому счётчики инкрементируются в точке события.
   *
   * Все монотонно растут и никогда не убывают: достижение, полученное за 10 боссов, не должно
   * отбираться. Эта же статистика нужна профилю и лидерборду, поэтому она живёт в stats,
   * а не внутри системы достижений.
   */
  /** Убито врагов всего (любых). */
  enemiesKilled: number;
  /** Убито боссов. */
  bossKills: number;
  /** Волн атак отбито без потери базы. */
  attacksDefended: number;
  /**
   * Атак на платформы отбито подряд. Единственный счётчик, который обнуляется: «Непобедимый»
   * просит пятьдесят атак БЕЗ потери платформ (аудит 12.2026, п. 167).
   */
  platformDefenseStreak: number;
  /** Караванов доставлено успешно (не потеряно по пути). */
  caravansDelivered: number;
  /** Получено награды от редких случайных событий. */
  rareEventRewards: number;
  /** Пережито «цепных реакций». */
  chainReactionsSurvived: number;
  /**
   * Счётчики ручных действий (Scens/19, этап 5): подпрограммы ИКАРа открываются мастерством —
   * «вы трижды сделали это сами, теперь есть кому». Пожизненные: переживают престиж, как и
   * остальная статистика, — ветеран не учится заново.
   */
  mastery: MasteryCounters;
  /** Все политики, которые когда-либо активировались (уникальные id). */
  uniquePoliciesActivated: string[];
}

export interface RetentionState {
  dailyLogin: DailyLoginState;
  timeBasedRewards: TimeBasedRewardsState;
  stats: PlayerStats;
}

// ============================================================================
// Signal Interception System (infinitely.md - Active Play Bonuses)
// ============================================================================

export type SignalType = 
  | 'resource_cache'       // Куча ресурсов
  | 'production_boost'     // Буст производства x7 на 30 сек
  | 'research_burst'       // Мгновенные RP
  | 'energy_surge'         // Временная бесплатная энергия
  | 'lucky_find'           // Случайный редкий предмет
  | 'time_warp'            // Ускорение времени x2 на 60 сек
  | 'golden_comet';        // Редкий сигнал с мега-наградами

export interface SignalReward {
  type: 'resources' | 'boost' | 'instant';
  // Ресурсы
  resources?: Partial<Record<ResourceType, Decimal>>;
  credits?: Decimal;
  researchPoints?: Decimal;
  // Бусты
  productionMultiplier?: number;
  boostDuration?: number;           // В миллисекундах
  energyCost?: number;              // Множитель расхода энергии: 0 — бесплатно
  // Другие награды
  artifact?: string;                // ID артефакта
  darkMatter?: Decimal;
}

export interface ActiveSignal {
  id: string;
  type: SignalType;
  position: {
    x: number;                      // Координата X на карте (0-1)
    y: number;                      // Координата Y на карте (0-1)
  };
  spawnedAt: number;                // Timestamp появления
  expiresAt: number;                // Timestamp исчезновения
  duration: number;                 // Длительность в миллисекундах
  reward: SignalReward;
  claimed: boolean;
}

export interface ActiveBoost {
  id: string;
  type: string;                     // Тип буста
  startedAt: number;
  expiresAt: number;
  multiplier: number;
  affectedResources?: ResourceType[]; // Если пусто - все ресурсы
  /** Множитель расхода энергии зданиями, пока буст действует. Нет — не меняет. */
  energyCost?: number;
}

export interface SignalInterceptionState {
  activeSignal: ActiveSignal | null;
  activeBoosts: ActiveBoost[];
  nextSignalAt: number;             // Timestamp следующего сигнала
  totalSignalsCaught: number;
  totalSignalsMissed: number;
  signalsEnabled: boolean;
}

/** Сортировка списка зданий в панели строительства. */
export type BuildPanelSort = 'name' | 'cost' | 'placed' | 'payback';

/**
 * Вкладка-категория панели строительства (Scens/17, §3.9). `all` — весь каталог одним
 * списком, как было до категорий: поиск по-прежнему ищет по всему каталогу.
 */
export type BuildPanelCategory =
  | 'all'
  | 'energy'
  | 'mining'
  | 'processing'
  | 'defense'
  | 'science'
  | 'storage'
  | 'culture'
  | 'other';

/**
 * Настройки интерфейса, которые обязаны быть пер-слотовыми (bigplan.md, пункт 30.2).
 * Живут в сейве, а не в аккаунте и не в localStorage: они описывают конкретную партию.
 */
export interface UiPrefsState {
  /** Ресурсы, закреплённые в верхней строке. */
  pinnedResources: ResourceType[];
  /**
   * Перенесены ли пины из старого места — колонки `users.pinned_resources`.
   *
   * Явный флаг, а не догадка «список выглядит как умолчание»: у игрока могли быть
   * закреплены ровно те шесть ресурсов, что стоят по умолчанию, и эвристика затирала бы
   * его осознанный выбор при каждой загрузке. Флаг живёт в сейве, поэтому перенос
   * происходит один раз на слот и переживает перезагрузку.
   */
  accountPinsImported: boolean;
  /** Фильтры и сортировка панели строительства. */
  buildPanel: {
    onlyPositive: boolean;
    onlyAffordable: boolean;
    onlyUnlocked: boolean;
    sortBy: BuildPanelSort;
    category: BuildPanelCategory;
  };
  /**
   * Свёрнуто или развёрнуто то, что лежит поверх карты (Scens/17, §2 п. 3): по умолчанию
   * всё свёрнуто до строки или кнопки, развёрнутое помнится между сессиями.
   */
  layout: {
    /** Лог ИКАРа показывает последние реплики, а не одну строку. */
    icarusLogExpanded: boolean;
    /** Мини-карта раскрыта поверх поля, а не свёрнута в кнопку. */
    minimapOpen: boolean;
  };
}

export interface GameState {
  resources: Record<ResourceType, ResourceState>;
  buildings: Building[];
  currency: CurrencyState;
  market: MarketState;
  combat: CombatState;
  grid: GridState;
  research: ResearchState;
  demons: DemonsState;
  meta: MetaState;
  expedition: ExpeditionState;
  nanoSwarm: NanoSwarmState;
  ship: ShipState;
  starChart: StarChartState;
  aegis: AegisState;
  productionMatrix: ProductionMatrixState;
  politics: PoliticsState; // New: Politics system
  galaxies: GalaxiesState; // New: Galaxy system
  fleet: FleetState; // New: Fleet system
  pollution: PollutionState; // New: Pollution system
  intergalacticLogistics: IntergalacticLogisticsState; // New: Intergalactic logistics
  randomEvents: RandomEventsState; // New: Random events system
  achievements: AchievementsState; // New: Achievements system (Фаза 8.7)
  megastructures: MegastructuresState; // New: Megastructures system (Фаза 9)
  endgame: EndgameState; // New: Endgame and endings system (Фаза 9)
  prestige: PrestigeState; // New: Prestige system (Фаза 9.3)
  ascension: AscensionState; // New: Ascension system (Phase 2 - infinitely.md)
  repeatableResearch: RepeatableResearchState; // New: Repeatable research (Phase 3 - infinitely.md)
  proceduralGalaxies: ProceduralGalaxyState; // New: Procedural galaxies (Phase 5 - infinitely.md)
  artifacts: ArtifactState; // New: Artifacts system (Phase 6 - infinitely.md)
  retention: RetentionState; // New: Daily rewards & retention mechanics (infinitely.md)
  signalInterception: SignalInterceptionState; // New: Active play bonuses (infinitely.md)
  quests: import('./gameTypes.tutorial').QuestState; // New: Quests system
  /**
   * Прогресс сценария (bigplan.md, пункты 20, 29): постоянный ориентир «что делать дальше»
   * вместо одноразового обучения из слайдов.
   */
  scenario: import('./gameTypes.tutorial').ScenarioState;
  /** Карта дня (Scens/19, этап 7). */
  daily: DailyRunState;
  /**
   * Голос ИКАРа (Scens/15, §2): что уже прозвучало и что показывать в панели.
   * Заменяет мёртвые слайды обучения — см. core/icarus/lines.ts.
   */
  icarus: import('./gameTypes.tutorial').IcarusState;
  /**
   * Вольный торговец (Scens/15, §4): единственный источник ресурсов, которых на этой
   * планете не бывает, и сюжетный повод, ради которого в игре появляется торговля.
   */
  npcTrader: import('./constants/npcTrader').NpcTraderState;
  /**
   * Настройки интерфейса, привязанные К СЛОТУ (bigplan.md, пункт 30.2).
   *
   * Раньше закреплённые ресурсы лежали в колонке `users.pinned_resources` — одной на
   * АККАУНТ, а фильтры панели строительства в localStorage — одном на браузер. И то и
   * другое переезжало между картами вместе с игроком: закрепив на одной карте руду и
   * лёд, он видел их и на карте, где этих ресурсов нет. Теперь это часть сейва слота,
   * как и всё остальное состояние партии.
   */
  uiPrefs: UiPrefsState;
  maps: import('./gameTypes.maps').ActiveMapState; // New: Map system (Phase 4)
  culture: CultureState; // New: Culture and Science system (Phase 7)
  lastTick: number;
  stats: PlayerStats;

  /**
   * Рассказ об отсутствии для окна «С возвращением». Всё, что в нём названо, уже начислено
   * (`creditOfflineMining`), поэтому в сейв он не пишется и закрыть его — не значит что-то забрать.
   */
  offlineMining: import('./systems/offlineProgress').OfflineMiningReport | null;

  // Energy balance telemetry
  /*
   * Энергия (аудит 12.2026, п. 55–57). Все числа — за настоящую секунду, из
   * core/systems/energyBalance.ts. Баланс «±N/с» складывает только `energyNet(state)`.
   */
  energyProduction: Decimal; // Станции и мегаструктуры, у которых есть топливо
  energyConsumption: Decimal; // Спрос работающих зданий и боя; простаивающие не считаются
  energyEfficiency: number; // 0-1, how much of potential production is realized
  /**
   * Аренда подпрограмм, списанная за секунду (Ядро ИКАРа → Автоматика). Отдельно от
   * `energyConsumption`: та — расход зданий, из неё считается эффективность сети,
   * а аренда списывается с накопителя раньше и режет не выпуск, а сам демон. В сейв не
   * пишется — это витрина, её пересчитывает каждый тик.
   */
  energyDemonRent: Decimal;
  /** Сдельные траты подпрограмм и закупок сырья минус выручка экспорта, /с. В сейв не пишется. */
  energyOther: Decimal;
  /** Подробности баланса: вклад клеток и работа зданий поддержки. В сейв не пишется. */
  energyFlow: import('./systems/energyBalance').EnergyFlow;
  /**
   * Какую долю расхода платят здания без выпуска, 0..1 (core/systems/supportUpkeep.ts). Растёт
   * с временем игры; у сейва старше этой правки начинается с нуля.
   */
  energySupportShare: number;
  
  // Actions
  addResource: (type: ResourceType, amount: Decimal | number) => void;
  /**
   * Прямые операции с валютами: используются читами и ручной торговлей в SidePanelTabs.
   * spendCredits — no-op, если средств не хватает (не уходит в минус).
   */
  addCredits: (amount: Decimal | number | string) => void;
  spendCredits: (amount: Decimal | number | string) => void;
  addResearchPoints: (amount: Decimal | number | string) => void;
  addInfluence: (amount: Decimal | number | string) => void;
  buyBuilding: (buildingId: string) => void;
  sellResource: (type: TradeResourceType, amount: Decimal | number) => void;
  buyResource: (type: TradeResourceType, amount: Decimal | number) => void;
  /** Сдать контракт или несколько разом; что получено — строкой, null — не сдан ни один. */
  completeContract: (contractId: string | readonly string[]) => string | null;
  generateContract: () => void;
  placeTradingOrder: (resource: TradeResourceType, type: 'buy' | 'sell', targetPrice: Decimal, amount: Decimal) => void;
  cancelTradingOrder: (orderId: string) => void;
  tick: (dt: number) => void;
  /** Открыть партию текущего слота. Пока не ответила `ok`, вкладка ничего не пишет на сервер. */
  loadGame: () => Promise<{ ok: true } | { ok: false; error: string }>;
  /**
   * Засчитать отсутствие от `since` (мс) до сейчас и, если есть о чём, показать окно.
   * `guildBoosts` — усиления, которые действовали при записи сейва; без них берутся нынешние.
   * Возвращает true, если показано окно.
   */
  creditOfflineMining: (since: number, guildBoosts?: readonly GuildBoost[]) => boolean;
  /** Вкладка не считалась `gapMs`: сроки ждут, пока сервер не скажет, сколько прошло (features/awayClock.ts). */
  freezeTimers: (gapMs: number) => void;
  /** База прожила `awayMs` без игрока, вкладка была открыта. */
  passAway: (awayMs: number) => boolean;
  /** Закрыть окно «С возвращением»: начислено всё уже без него. */
  claimOfflineMining: () => void;
  /**
   * Возвращает результат: автосейв раньше игнорировал ответ сервера, поэтому 413/401/404
   * выглядели как успех. Вызывающему нужно уметь отличить записалось от не записалось.
   *
   * Вызов во время идущей записи ждёт своей очереди и своего результата (features/saveWriter.ts).
   */
  saveGame: (reason?: import('../features/savePolicy').SaveReason) => Promise<import('../features/savePolicy').SaveResult>;
  saveGameManual: (saveName: string) => Promise<{ ok: boolean; save?: any; error?: string }>;
  /** `ofSlot` — чьи сохранения, когда партия вкладки не открылась и слота у неё ещё нет. */
  getSavesList: (ofSlot?: number | null) => Promise<{ ok: boolean; saves?: any[]; error?: string }>;
  /** Открыть копию. `accepted` — изменения сейфа биржи, с которыми игрок согласился. */
  loadGameFromSave: (
    saveId: number,
    accepted?: import('../features/savePolicy').VaultChange[],
    /** Что открываем — подпись версии, в которую уйдёт прежняя партия. */
    detail?: string,
  ) => Promise<{ ok: true } | { ok: false; error: string; changes?: import('../features/savePolicy').VaultChange[] }>;
  deleteSave: (saveId: number) => Promise<{ ok: boolean; error?: string }>;
  /** Записывает текущее состояние поверх существующего слота (PUT /api/saves). */
  overwriteSave: (saveId: number, saveName: string, revision?: number) => Promise<{ ok: boolean; save?: unknown; error?: string }>;
  selectTile: (pos: GridCoord | null) => void;
  setCameraPosition: (x: number, y: number, zoom: number, center: { px: number; py: number }) => void;
  selectBuild: (buildingId: string | null) => void;
  setHighlightedBuilding: (buildingId: string | null) => void;
  /** Причина отказа словами для игрока; null — поставлено (или ничего не выбрано). */
  placeSelectedBuildAt: (pos: GridCoord) => string | null;
  /** Переставить здание на другую клетку той же сетки; строка — причина отказа (bigplan 80). */
  moveBuilding: (from: GridCoord, to: GridCoord) => string | null;
  removeBuildingAt: (pos: GridCoord) => void;
  /**
   * Снести несколько зданий одним обновлением состояния (bigplan.md, пункты 10 и 28).
   * Поштучный вызов дал бы N пересчётов вместимости складов и N ререндеров на одно действие.
   */
  removeBuildingsAt: (positions: GridCoord[]) => void;
  /** Включить/выключить сразу несколько зданий (bigplan.md, пункт 28). */
  setBuildingsDisabled: (positions: GridCoord[], disabled: boolean) => void;
  /**
   * Отменить незавершённую постройку или улучшение на клетке и вернуть списанное
   * (bigplan.md, пункты 18–19). Без отмены ошибочный клик по дорогому зданию заморозил бы
   * ресурсы до конца стройки.
   */
  cancelTileJob: (pos: GridCoord) => void;

  setTileMarketPolicy: (tileKey: string, resource: TradeResourceType, patch: { import?: boolean; export?: boolean }) => void;
  buyUpgrade: (id: UpgradeId) => void;
  researchTechnology: (id: TechnologyId) => void;
  toggleDemon: (id: DemonId) => void;
  toggleBrokerAutoSell: (resource: TradeResourceType) => void;
  setNanoSwarmAllocation: (channel: NanoSwarmChannel, pct: number) => void;
  selectShipModule: (slot: ShipSlot, moduleId: ShipModuleId) => void;
  unlockShipModule: (moduleId: ShipModuleId) => void;
  buyStarChartUpgrade: (id: StarChartUpgradeId) => void;
  buyAegisUpgrade: (id: AegisUpgradeId) => void;
  buyProductionMatrixUpgrade: (id: ProductionMatrixUpgradeId) => void;
  emergencyRepairBase: () => boolean; // Returns true if repair was successful
  activatePolicy: (id: PolicyId) => void;
  deactivatePolicy: (id: PolicyId) => void;
  startExpedition: () => void;
  resetGame: () => void;
  // Galaxy system actions
  switchGalaxy: (galaxyId: GalaxyId) => void;
  unlockGalaxy: (galaxyId: GalaxyId) => void;
  createPlatform: (galaxyId: GalaxyId, name: string) => void;
  upgradePlatform: (platformId: string, upgradeType: 'defense' | 'mining' | 'storage') => void;
  removePlatform: (platformId: string) => void;
  toggleAutoTransport: () => void;
  toggleAutoFuel: () => void;
  buyFuel: (amount: number) => void;
  setActivePlatform: (platformId: string | null) => void;
  // Fleet system actions
  /** Поставить корабль в очередь постройки (bigplan.md, пункт 25). Стоимость списывается сразу. */
  buildShip: (shipType: ShipType) => void;
  /** Отменить постройку корабля с возвратом стоимости. */
  cancelShipJob: (jobId: string) => void;
  upgradeShip: (shipId: string) => void;
  assignShip: (shipId: string, targetId: string) => void;
  repairShip: (shipId: string) => void;
  scrapShip: (shipId: string) => void;
  toggleAutoDefend: () => void;
  toggleAutoRetreat: () => void;
  retreatShip: (shipId: string) => void;
  // Platform combat and repair
  repairPlatform: (platformId: string, repairType: 'hull' | 'armor' | 'shield' | 'all') => void;
  /** Убрать с панели записи о погибших платформах. */
  dismissLostPlatforms: () => void;
  // Notifications
  addNotification: (notification: Omit<Notification, 'id' | 'timestamp' | 'read'>) => void;
  /**
   * Применить админскую выдачу, присланную по realtime-каналу (bigplan.md, пункты 9 и 24).
   * Возвращает false, если применять нечего или эта выдача уже применена.
   */
  applyAdminGrant: (grantId: string, deltas: Record<string, string>) => boolean;
  /**
   * Забрать очередь админских выдач с сервера и применить те, что адресованы текущему слоту
   * (bigplan.md, пункт 9). Ошибки глотает: не забранное начисление никуда не денется.
   */
  drainPendingGrants: () => Promise<void>;
  clearNotifications: () => void;
  // Intergalactic logistics
  sendCaravan: (fromId: string, toId: string, resources: Partial<Record<ResourceType, Decimal>>) => void;
  upgradeCaravanSystem: (upgradeType: 'speed' | 'capacity' | 'defense') => void;
  // Building level system (Фаза 8.5)
  upgradeBuildingAt: (coord: GridCoord) => void;
  /** Поднять сразу несколько зданий на `steps` уровней; не хватает на все — сначала дешёвые (bigplan 73). */
  upgradeBuildingsAt: (coords: readonly GridCoord[], steps: number) => void;
  downgradeBuildingAt: (coord: GridCoord) => void;
  maxUpgradeBuildingAt: (coord: GridCoord) => void;
  upgradeBuildingById: (buildingId: string, instanceId: string) => void;
  downgradeBuildingById: (buildingId: string, instanceId: string) => void;
  // Building disable/enable (Phase 11). Переключает grid.tileDisabled[key] для тайла.
  toggleBuildingDisabled: (coord: GridCoord) => void;
  // Random events system (Фаза 8.6)
  resolveEvent: (eventId: string, choiceId?: string) => void;
  toggleRandomEvents: () => void;
  // Achievements system (Фаза 8.7)
  unlockAchievement: (achievementId: string) => void;
  /**
   * Выдать сразу несколько достижений одним обновлением состояния (bigplan.md, пункт 27).
   * Поштучный вызов в цикле работал по устаревшему снимку state и терял начисления.
   */
  unlockAchievements: (achievementIds: string[]) => void;

  /**
   * Свернуть/развернуть подсказку сценария (bigplan.md, пункт 20).
   * Свёрнутая подсказка остаётся активной — просто не занимает места на экране.
   */
  /** Познакомить с торговцем, если для этого пришло время, и обновить его предложения. */
  updateNpcTrader: () => void;
  /** Принять сделку торговца. Ничего не делает, если запаса не хватает. */
  acceptTraderDeal: (dealId: string) => void;
  /** Продать торговцу за кредиты всё, что есть, в пределах его спроса (Scens/17, §4.2). */
  sellToTrader: (resource: ResourceType) => void;
  /** Проверить условия и, если пора, произнести одну реплику ИКАРа. */
  speakIcarus: () => void;
  /** Плотность речи ИКАРа: 'all' | 'new' | 'critical'. */
  setIcarusVerbosity: (verbosity: string) => void;
  setScenarioCollapsed: (collapsed: boolean) => void;
  /** Оставить от карточки цели одну строку. Обратно включается в настройках или нажатием на неё. */
  dismissScenario: () => void;
  /** Снять замок первого забега: все разделы главы сразу. Назад не ставится. */
  unlockAllSections: () => void;
  /** Карта дня (Scens/19, этап 7): новый забег на общей раскладке дня. */
  startDailyRun: (day: string, seed: number) => void;
  /** Новая игра сразу в песочнице: только в свежей игре, прежнее состояние стирается. */
  startSandboxRun: () => void;
  /** Счёт отправлен — второй раз не отправлять. */
  markDailySubmitted: (score: number) => void;
  /** Вернуть сценарий тем, кто его закрыл. */
  restoreScenario: () => void;
  /**
   * Изменить пер-слотовые настройки интерфейса (bigplan.md, пункт 30.2).
   * Частичный патч: вызывающий меняет только своё поле и не может затереть чужое.
   */
  setUiPrefs: (patch: {
    pinnedResources?: ResourceType[];
    buildPanel?: Partial<UiPrefsState['buildPanel']>;
    layout?: Partial<UiPrefsState['layout']>;
    accountPinsImported?: boolean;
  }) => void;
  // Megastructures system (Фаза 9)
  /** Внести на мегаструктуру: не больше имеющегося и недостающего. Внесено всё — стройка началась. */
  fundMegastructure: (megastructureId: MegastructureId, want: MegastructureFunds) => void;
  /** Забрать взносы: что не влезло на склад, остаётся во взносах. */
  withdrawMegastructureFunds: (megastructureId: MegastructureId) => void;
  /** Начать стройку, когда всё внесено (цену снизили, стройку отменяли). */
  startMegastructure: (megastructureId: MegastructureId) => void;
  /** Остановить стройку: взносы остаются внесёнными, пройденное время пропадает. */
  cancelMegastructure: (megastructureId: MegastructureId) => void;
  toggleMegastructure: (megastructureId: MegastructureId, active: boolean) => void;
  // Endgame system (Фаза 9)
  checkEndingRequirements: (endingId: EndingId) => void;
  achieveEnding: (endingId: EndingId) => void;
  dismissEndingScene: () => void;
  dismissChapterIntro: () => void;
  // Prestige system (Фаза 9.3)
  calculatePrestigeGain: () => number;
  /**
   * Перезапуск протокола. `targetMapId` — планета следующего забега (Scens/17, §4.7): чужая
   * планета принимается с пятой главы и только открытая; иначе — место крушения.
   */
  performPrestige: (targetMapId?: import('./gameTypes.maps').MapId) => void;
  /** `levels` — сколько уровней за раз; купится столько, на сколько хватит очков. */
  buyPrestigeUpgrade: (upgradeId: PrestigeUpgradeId, levels?: number) => void;
  /** Купить квантовый чертёж за QP (Scens/18, §6). */
  buyBlueprint: (blueprintId: string) => void;
  toggleFastMode: () => void;
  // Ascension system (Phase 2 - infinitely.md)
  checkAscensionRequirements: () => boolean;
  /** Купить уровень улучшения за Ascension Points. */
  buyAscensionUpgrade: (upgradeId: AscensionUpgradeId) => void;
  calculateAscensionGain: () => number;
  performAscension: () => void;
  // Repeatable research system (Phase 3 - infinitely.md)
  /** Внести часть цены следующего уровня; внесено всё — уровень поднимается этим же действием. */
  fundRepeatableResearch: (researchId: RepeatableResearchId, want: Partial<Record<RepeatableFundKey, Decimal>>) => void;
  /** Поднять до `levels` уровней разом; каждый — на полную цену. */
  raiseRepeatableResearch: (researchId: RepeatableResearchId, levels: number) => void;
  // Building evolution system (Phase 4 - infinitely.md)
  evolveBuildingAt: (coord: GridCoord) => void;
  // Procedural galaxies (Phase 5 - infinitely.md)
  generateProceduralGalaxy: () => void;
  exploreProceduralGalaxy: (galaxyNumber: number) => void;
  // Artifact system (Phase 6 - infinitely.md)
  equipArtifact: (artifactId: string) => void;
  unequipArtifact: (artifactId: string) => void;
  upgradeArtifact: (artifactId: string) => void;
  // Daily rewards & retention (infinitely.md - Retention Mechanics)
  claimDailyReward: (day: number) => void;
  collectTimeBasedReward: (rewardId: string) => void;
  checkAndUpdateDailyLogin: () => void;
  /** Наступление нового дня и контейнеры при открытой вкладке — без счёта входа. */
  refreshRetention: () => void;
  // Signal Interception (infinitely.md - Active Play Bonuses)
  /** Награда дня и все контейнеры одним нажатием и одним сообщением. */
  claimAllRewards: () => void;
  spawnNewSignal: () => void;
  claimSignal: (signalId: string) => void;
  updateSignals: () => void;
  toggleSignals: (enabled: boolean) => void;
  // Quest system
  claimQuestReward: (questId: string) => void;
  // Map system (Phase 4)
  startMap: (mapId: import('./gameTypes.maps').MapId) => void;
  completeMap: () => void;
  
  // ФАЗА 5: Продвинутые настройки зданий
  updateTileSettings: (tileKey: string, updates: Partial<import('./gameTypes.buildings').TileBuildingSettings>) => void;
  setBuildingMode: (tileKey: string, mode: import('./gameTypes.buildings').BuildingMode) => void;
  /** Режим сразу многим клеткам базы и раздача настроек одной клетки всем таким же зданиям (bigplan 77). */
  setBuildingsMode: (tileKeys: string[], mode: import('./gameTypes.buildings').BuildingMode) => void;
  copyTileSettings: (tileKey: string, part: import('./systems/bulkSettings').SettingsPart) => void;
  updateAutoSell: (tileKey: string, config: import('./gameTypes.buildings').AutoSellConfig) => void;
  /*
   * Правила автоматизации (bigplan 42). Заменили нерабочие «условия» Фазы 5.
   * `applyBuildingRules` зовёт ИГРОВОЙ ЦИКЛ раз в секунду, а не tick: правила выдают
   * уведомления, а это отдельный set — из апдейтера tick он был бы вложенным.
   */
  upsertBuildingRule: (tileKey: string, rule: import('./systems/buildingRules').BuildingRule) => void;
  removeBuildingRule: (tileKey: string, ruleId: string) => void;
  applyBuildingRules: () => void;
}

// Фаза 8.7: Система достижений
export type AchievementCategory = 
  | 'construction'    // Building and construction
  | 'production'      // Resource production
  | 'research'        // Technology research
  | 'combat'          // Combat and defense
  | 'exploration'     // Galaxy exploration
  | 'economy'         // Economic achievements
  | 'special';        // Special/hidden achievements

export interface Achievement {
  id: string;
  name: string;
  description: string;
  category: AchievementCategory;
  icon: string; // Emoji icon
  // Requirements to unlock
  requirement: {
    type: 'building_count' | 'resource_amount' | 'technology_count' | 'galaxy_count'
         | 'ship_count' | 'combat_wins' | 'synergy_buildings' | 'zero_waste'
         | 'energy_production' | 'credits_earned' | 'special'
         // 21 achievements in constants/achievements.ts already declare type:'custom' with an
         // inline `check` predicate, but neither this union nor the checker knew about it — the
         // switch in achievementsHelpers had no matching case and no default, so every one of
         // them was permanently unobtainable.
         | 'custom';
    /** Not used by `custom` requirements, which carry their own predicate. */
    target?: number; // Target value to reach
    specificBuilding?: BuildingType; // For building-specific achievements
    specificResource?: ResourceType; // For resource-specific achievements
    specificGalaxy?: GalaxyId; // For galaxy-specific achievements
    customCheck?: string; // For complex custom checks (string-keyed, see checkSpecialRequirement)
    /** For type:'custom' — an arbitrary predicate over the live state. */
    check?: (state: GameState) => boolean;
  };
  // Rewards
  reward?: {
    credits?: Decimal;
    researchPoints?: Decimal;
    influence?: Decimal;
    specialBonus?: string; // Description of special bonus
  };
  // Is this achievement hidden until unlocked?
  hidden?: boolean;
}

export interface AchievementsState {
  // Unlocked achievement IDs with unlock timestamp
  unlocked: Record<string, number>;
  // Notification queue for recently unlocked achievements
  recentlyUnlocked: Array<{
    achievementId: string;
    unlockedAt: number;
  }>;
}

// Фаза 8.4: Межгалактическая логистика
export type CaravanStatus = 'idle' | 'traveling' | 'under_attack' | 'delivered' | 'destroyed';

export interface Caravan {
  id: string;
  // Source and destination (platform IDs or 'main_base')
  fromId: string;
  toId: string;
  fromGalaxyId: GalaxyId;
  toGalaxyId: GalaxyId;
  // Cargo
  cargo: Partial<Record<ResourceType, Decimal>>;
  // Status
  status: CaravanStatus;
  // Travel progress (0-1)
  progress: number;
  // Arrival timestamp
  departureTime: number;
  arrivalTime: number;
  // Fuel consumption
  fuelCost: Decimal; // Cost in liquid_fuel or gasoline
  fuelPaid: Decimal; // Already paid fuel
  // Attack risk and defense
  riskLevel: number; // 0-1 (based on galaxy danger)
  /** Остаток прочности: засады снимают её, до конца рейса она не восстанавливается. */
  defense: Decimal;
  /** Прочность при отправке. Нет — караван из сейва до п. 148, её выставит первый же шаг. */
  maxDefense?: Decimal;
  underAttackBy?: PlatformEnemy[]; // Enemies attacking this caravan
  // Escort ships
  escortShips?: string[]; // Ship IDs escorting this caravan
}

export interface CaravanUpgrades {
  speed: number; // Speed upgrade level (reduces travel time)
  capacity: number; // Capacity upgrade level (increases cargo limit)
  defense: number; // Defense upgrade level (caravan hull)
}

/** Последний отправленный рейс: из него «Караваны» предлагают «Повторить» (bigplan 73). */
export interface CaravanTrip {
  fromId: string;
  toId: string;
  cargo: Partial<Record<ResourceType, Decimal>>;
}

export interface IntergalacticLogisticsState {
  /** Нет — в этом забеге ещё ничего не отправляли. */
  lastTrip?: CaravanTrip;
  /** Прошлые рейсы к другим получателям, новые впереди: «Повторить» помнит каждого. */
  olderTrips?: CaravanTrip[];
  // Active caravans
  caravans: Caravan[];
  // Upgrades
  upgrades: CaravanUpgrades;
  // Auto-send resources to main base when platform storage is full?
  autoSendToMainBase: boolean;
  // Auto-send specific resources between platforms?
  autoRoutes: Array<{
    id: string;
    fromId: string;
    toId: string;
    resource: ResourceType;
    triggerAmount: Decimal; // Send when this amount accumulates
    sendAmount: Decimal; // How much to send
    enabled: boolean;
  }>;
}

// Фаза 9: Мегаструктуры и Эндгейм
export type MegastructureId = 
  | 'dyson_sphere'
  | 'ring_world'
  | 'dimensional_gate'
  | 'quantum_supercomputer';

export interface Megastructure {
  id: MegastructureId;
  name: string;
  description: string;
  icon: string;
  // Build requirements
  buildCost: {
    credits: Decimal;
    researchPoints: Decimal;
    influence: Decimal;
    resources: Partial<Record<ResourceType, Decimal>>;
  };
  // Build progress (0-100%)
  buildTime: number; // seconds to complete
  requiredTechnology: TechnologyId;
  // Effects
  effects: {
    energyProduction?: Decimal; // Energy per second
    productionBonus?: number; // Global production multiplier (e.g., 1.5 = +50%)
    researchBonus?: number; // Research points multiplier
    influenceBonus?: number; // Influence per second
    /** Множитель расхода энергии зданиями: 0.1 — вдесятеро меньше. */
    energyConsumption?: number;
    /** Караваны между галактиками прибывают сразу. */
    instantCaravans?: boolean;
    special?: string; // Special effect description
  };
  // UI
  category: 'production' | 'science' | 'military' | 'special';
}

/** Позиция цены мегаструктуры: валюта или ресурс склада. */
export type MegastructureFundKey = 'credits' | 'researchPoints' | 'influence' | ResourceType;

/** Внесённое на одну мегаструктуру (core/systems/megastructureFunding.ts). */
export type MegastructureFunds = Partial<Record<MegastructureFundKey, Decimal>>;

export interface MegastructuresState {
  /**
   * Взносы (аудит 12.2026, п. 44): внесённое уже снято со склада и копится здесь. Запись живёт
   * до конца стройки, чтобы отмена вернула ровно внесённое. Престиж и вознесение её сжигают.
   */
  funds: Partial<Record<MegastructureId, MegastructureFunds>>;
  // Built megastructures
  built: Partial<Record<MegastructureId, {
    completedAt: number; // timestamp
    buildProgress: number; // 0-100
    active: boolean;
  }>>;
  /**
   * Очередь строительства (bigplan.md, пункт 25).
   *
   * `progress` БОЛЬШЕ НЕ ХРАНИТСЯ: он вычисляется из startedAt + duration общим движком
   * (core/systems/jobs.ts). Накопитель `progress += 100/buildTime * dt` замораживал
   * стройку в свёрнутой вкладке (requestAnimationFrame там глушится) и терял время под
   * нагрузкой (dt обрезается по maxFrameTime) — мегаструктура строилась дольше, чем
   * обещал интерфейс, и это невозможно было заметить иначе как секундомером.
   */
  constructionQueue: Array<{
    megastructureId: MegastructureId;
    startedAt: number;
    /** Длительность в миллисекундах. */
    duration: number;
  }>;
}

// Концовки игры
export type EndingId = 
  | 'galactic_emperor'
  | 'digital_god'
  | 'liberator'
  | 'rebirth_cycle';

export interface GameEnding {
  id: EndingId;
  name: string;
  description: string;
  /**
   * Что говорит ИКАР, когда концовка достигнута (Scens/16, §6). Сцена, а не описание:
   * описание рассказывает, что игрок сделал, эпилог — что это значило для него самого.
   */
  epilogue?: string;
  requirements: {
    galaxiesControlled?: number;
    megastructuresBuilt?: MegastructureId[];
    specialCondition?: string;
  };
  unlocked: boolean;
  achievedAt?: number; // timestamp
  /*
   * Здесь было `rewards: { prestigePoints, permanentBonuses }` — 100/250/150/500 QP и списки
   * бонусов вроде «все технологии эр 1–3». Ни одно поле нигде не читалось: на деле концовка
   * даёт +200 QP при престиже (QP_PER_ENDING) и своё улучшение тира 4 (PrestigeUpgrade.endingId).
   * Мёртвые данные убраны, чтобы их не «подключили» по ошибке (bigplan 59).
   */
}

export interface EndgameState {
  // Unlocked endings
  endings: Partial<Record<EndingId, GameEnding>>;
  // Current ending progress
  currentEndingProgress: Partial<Record<EndingId, number>>; // 0-100
  // Victory achieved?
  victoryAchieved: boolean;
  victoryEndingId?: EndingId;
  /** Концовка, сцену которой ещё не показали. Не сериализуется: сцена — событие сессии. */
  pendingScene?: EndingId | null;
}

// Фаза 9.3: Престиж-система
export type PrestigeUpgradeId =
  | 'quantum_starter' // Starting bonuses
  | 'quantum_production' // Production multiplier
  | 'quantum_research' // Research speed
  | 'quantum_energy' // Energy efficiency
  | 'quantum_credits' // Starting credits
  | 'quantum_influence' // Starting influence
  | 'quantum_buildings' // Building cost reduction
  | 'quantum_tech_unlock' // Unlock Era 1-3 technologies
  | 'quantum_auto_policies' // Auto-activate best policies
  | 'quantum_fast_mode' // 2x game speed
  | 'quantum_resource_retention' // Keep 10% of resources
  | 'quantum_mega_boost' // Megastructures build 50% faster
  | 'quantum_perfect_efficiency' // No energy loss
  | 'quantum_transcendence' // Ultimate upgrade
  | 'quantum_overdrive' // Бесконечное: +3 % производства за уровень (сток QP до вознесения)
  | 'quantum_archive' // Бесконечное: +3 % исследований за уровень
  | 'imperial_legacy' // From Galactic Emperor ending
  | 'divine_machine' // From Digital God ending
  | 'enlightened_one' // From Liberator ending
  | 'time_loop_master'; // From Rebirth Cycle ending

export interface PrestigeUpgrade {
  id: PrestigeUpgradeId;
  name: string;
  description: string;
  icon: string;
  // Cost in Quantum Points
  cost: number;
  /**
   * Рост цены за уровень. Не задан — линейный (`cost × (уровень + 1)`), как у конечных
   * улучшений. Для бесконечных — множитель: `cost × growth^уровень` (Scens/18, §6).
   */
  costGrowth?: number;
  // Maximum level (1 = one-time purchase, 0 = без предела)
  maxLevel: number;
  // Prerequisites (other upgrades that must be purchased first)
  prerequisites: PrestigeUpgradeId[];
  // Effects
  effects: {
    productionMultiplier?: number; // Multiplier per level
    researchMultiplier?: number;
    energyEfficiency?: number; // % reduction in consumption
    startingCredits?: Decimal;
    startingInfluence?: Decimal;
    buildingCostReduction?: number; // % reduction
    gameSpeedMultiplier?: number;
    resourceRetention?: number; // % of resources kept on prestige
    /** Очки исследований, с которыми начинается забег, за уровень. */
    startingResearchPoints?: Decimal;
    /** Множитель выработки энергии электростанциями (не за уровень: улучшения одноразовые). */
    energyProductionMultiplier?: number;
    /** Множитель притока влияния. */
    influenceMultiplier?: number;
    /** Множитель времени постройки мегаструктур: 0.5 — вдвое быстрее. */
    megastructureBuildTimeMultiplier?: number;
    special?: string; // Special effect description
  };
  // Tier (for UI organization)
  tier: 1 | 2 | 3 | 4;
  // Category
  category: 'economy' | 'production' | 'research' | 'special' | 'ending';
  /**
   * Концовка, которая открывает улучшение (только `category: 'ending'`). Раньше связи не было
   * в данных, и любая одна концовка открывала все четыре награды (bigplan 59).
   */
  endingId?: EndingId;
  /**
   * Улучшение закрыто, потому что его механики нет: текст — причина для игрока. Платить QP
   * за эффект, который ничего не делает, нельзя (AGENT_SCENARIO_IMPLEMENTATION, P1.3).
   */
  unavailableReason?: string;
}

/** Стартовый подарок забега: валюты и — от «Квантовой Базы Знаний» — технологии первых трёх эр. */
export interface RunStart {
  credits: Decimal;
  influence: Decimal;
  researchPoints: Decimal;
  technologies: boolean;
}

export interface PrestigeState {
  // Total lifetime quantum points earned
  lifetimeQuantumPoints: number;
  // Available quantum points to spend
  availableQuantumPoints: number;
  // Number of times prestiged
  prestigeCount: number;
  // Purchased upgrades and their levels
  upgrades: Partial<Record<PrestigeUpgradeId, number>>;
  /** Купленные квантовые чертежи (constants/blueprints.ts). Переживают престиж, как и улучшения. */
  blueprints?: string[];
  /**
   * Номера глав, за которые награда уже выдана (аудит 12.2026, п. 45). Без этого последняя
   * глава, которую сменить нечем, платила за каждый пустой перезапуск. Вознесение начинает
   * главы заново — и список вместе с ними.
   */
  paidChapters?: number[];
  /** Галактики, за открытие которых QP уже выданы (core/systems/galaxyReward.ts). Вознесение начинает список заново. */
  paidGalaxies?: GalaxyId[];
  /**
   * Пик стоимости производства (₡/с) за ТЕКУЩИЙ забег — см. core/systems/runPeak.ts.
   * Обнуляется престижем; это и есть «прогресс забега», за который платит формула QP.
   */
  runPeakValuePerSec: Decimal;
  /**
   * Что забег получил в подарок на старте (core/systems/runStart.ts): в Quantum Points это не идёт. Нет у партий,
   * начатых раньше, — там подарок считается по купленным улучшениям.
   */
  runStart?: RunStart;
  // Statistics from previous runs
  stats: {
    totalPlaytime: number; // seconds
    totalCreditsEarned: Decimal;
    totalResearchPoints: Decimal;
    maxBuildingsBuilt: number;
    endingsAchieved: EndingId[];
  };
  // Fast mode enabled?
  fastModeEnabled: boolean;
}

// ============================================================================
// Ascension System (Phase 2 - Second Layer of Prestige)
// ============================================================================

export interface AscensionRequirements {
  minPrestigeCount: number;      // Minimum number of prestiges required
  minQuantumPoints: number;       // Minimum QP earned in total
  allMegastructures: boolean;     // All megastructures must be built
}

export interface AscensionMultipliers {
  qpGain: number;                 // Multiplier to Quantum Point gain
  globalProduction: number;       // Multiplier to all resource production
  researchSpeed: number;          // Multiplier to research speed
  startingCredits: number;        // Starting credits after prestige
}

export interface AscensionUnlocks {
  infiniteResearch: boolean;      // Unlock repeatable research
  buildingEvolution: boolean;     // Unlock building evolution system
  proceduralGalaxies: boolean;    // Unlock procedural galaxy generation
}

/** Улучшения за Ascension Points (core/constants/ascension.ts). */
export type AscensionUpgradeId = 'quantum_boost' | 'production_ascension' | 'research_transcendence';

export interface AscensionState {
  // Total number of ascensions
  ascensionCount: number;
  
  // Ascension Points (AP) - currency for ascension upgrades
  ascensionPoints: number;
  
  // Lifetime AP earned (never decreases)
  lifetimeAscensionPoints: number;
  
  // Requirements to perform next ascension
  requirements: AscensionRequirements;
  
  // Permanent multipliers (increase with each ascension)
  multipliers: AscensionMultipliers;
  
  /** Уровни купленного за AP; живут вечно, как и сами вознесения. */
  upgrades: Partial<Record<AscensionUpgradeId, number>>;

  // Features unlocked through ascension
  unlocks: AscensionUnlocks;
  
  // Statistics
  stats: {
    totalAscensionTime: number;      // Total time across all ascensions (seconds)
    fastestAscension: number;         // Fastest time to ascension (seconds)
    totalQuantumPointsEarned: number; // Total QP earned across all ascensions
  };
}

// ============================================================================
// Repeatable Research (Unlocked after first Ascension)
// ============================================================================

export type RepeatableResearchId = 
  | 'automation_efficiency'
  | 'quantum_computing'
  | 'matter_compression'
  | 'energy_optimization'
  | 'neural_networks'
  | 'dark_matter_manipulation';

/** Чем платят за уровень: валюта или ресурс склада. Ключ не из этого списка — ошибка типа, а не мёртвая ветка. */
export type RepeatableFundKey = 'credits' | 'quantumPoints' | ResourceType;

export interface RepeatableResearch {
  id: RepeatableResearchId;
  name: string;
  description: string;
  icon: string;
  /** Цена первого уровня. */
  baseCost: Partial<Record<RepeatableFundKey, number>>;
  /** Во сколько раз дороже каждый следующий уровень. */
  costScaling: number;
  /** Прибавка за уровень: 0.02 = 2 %. */
  valuePerLevel: number;
  /** Что именно меняется — для карточки; `less` — уровень уменьшает, а не прибавляет. */
  effect: { label: string; less?: boolean };
}

export interface RepeatableResearchState {
  researches: Partial<Record<RepeatableResearchId, number>>; // level per research
  /**
   * Взносы на следующий уровень (bigplan 72): лежат отдельно от склада и переживают престиж, как и сами
   * уровни. Назад не отдаются, при вознесении сгорают вместе с уровнями.
   */
  funds: Partial<Record<RepeatableResearchId, Partial<Record<RepeatableFundKey, Decimal>>>>;
  totalLevelsThisAscension: number; // Track total levels gained this run
  // Statistics for each research
  stats: Partial<Record<RepeatableResearchId, {
    totalLevels: number;           // Total levels purchased all-time
    highestLevel: number;          // Highest level ever reached
    totalSpent: Record<string, number>; // Total resources spent
  }>>;
  // History of previous ascension runs
  history: Array<{
    ascensionNumber: number;
    timestamp: number;
    researches: Partial<Record<RepeatableResearchId, number>>;
    totalLevels: number;
  }>;
}

// ============================================================================
// Building Evolution (Unlocked after Ascension)
// ============================================================================

export interface BuildingEvolutionTier {
  level: number;                    // Required building level (e.g., 100, 250, 500)
  name: string;                     // Evolution name (e.g., 'Orbital Solar Array')
  nameRu?: string;                  // Russian name
  description?: string;             // Description of evolution
  multiplier: number;               // Production multiplier (e.g., 2, 5, 10)
  cost?: {                          // Evolution cost
    credits?: Decimal;
    quantum_points?: Decimal;
  };
  newAbilities?: string[];          // Optional new abilities
  visualUpgrade?: string;           // Icon/visual indicator
}

export interface BuildingEvolution {
  baseBuilding: BuildingType;       // Original building type
  evolutionLevel: number;           // Current evolution tier (0, 1, 2, 3...)
  evolutions: BuildingEvolutionTier[]; // Available evolution tiers
}

// ============================================================================
// Procedural Galaxies (Unlocked after Ascension)
// ============================================================================

export type SpecialGalaxyFeature = 'black_hole' | 'nebula' | 'quasar' | 'ruins' | null;

export interface ProceduralGalaxy {
  seed: number;                     // For deterministic generation
  galaxyNumber: number;             // Galaxy index (8, 9, 10...)
  
  generated: {
    name: string;                   // Generated galaxy name
    resourceModifiers: Partial<Record<ResourceType, number>>; // Resource efficiency modifiers
    difficulty: number;             // Difficulty multiplier
    specialFeature: SpecialGalaxyFeature; // Unique feature
  };
  
  discovered: boolean;              // Has player discovered this galaxy?
  completed: boolean;               // Has player completed this galaxy?
  
  rewards: {
    uniqueBonus?: string;           // Permanent bonus description
    artifactId?: string;            // Artifact reward (if any)
  };
}

export interface ProceduralGalaxyState {
  galaxies: ProceduralGalaxy[];     // Generated galaxies
  currentSeed: number;              // Current generation seed
  totalDiscovered: number;          // Total galaxies discovered
}

// ============================================================================
// Artifacts System (Phase 6 - infinitely.md)
// ============================================================================

export type ArtifactRarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';

export type ArtifactSource = 'galaxy' | 'boss' | 'event' | 'achievement' | 'ascension';

export type ArtifactEffectType = 
  | 'globalProduction'
  | 'resourceProduction'
  | 'researchSpeed'
  | 'buildingEfficiency'
  | 'expeditionSuccess'
  | 'combatPower'
  | 'energyCapacity'
  | 'prestigeGain'
  | 'ascensionPoints'
  | 'galaxyUnlockCost'
  | 'logisticsPenaltyReduction'; // Снижение логистических штрафов

export interface ArtifactEffect {
  stat: ArtifactEffectType;
  value: number;                    // Base value (percentage)
  isPercentage: boolean;
  affectsResource?: ResourceType;   // For resourceProduction effects
}

export interface Artifact {
  id: string;
  name: string;
  description?: string;
  rarity: ArtifactRarity;
  
  effects: ArtifactEffect[];
  
  level: number;                    // Upgrade level (0-10)
  maxLevel: number;                 // Max upgrade level
  
  source: ArtifactSource;           // How it was obtained
  discoveredAt: number;             // Timestamp
  
  slotsRequired: number;            // How many slots it takes (1-3)
}

export interface ArtifactRarityConfig {
  color: string;                    // UI color
  effectRange: [number, number];   // Min-max effect value
  slots: number;                    // Slots required
  dropRate: number;                 // Drop chance percentage
  baseCost: number;                 // Base upgrade cost
}

export interface ArtifactState {
  discovered: Artifact[];           // All discovered artifacts
  equipped: string[];               // IDs of equipped artifacts
  maxSlots: number;                 // Total available slots (increases with ascension)
  usedSlots: number;                // Currently used slots
  
  // Stats
  totalFound: number;
  totalUpgraded: number;
}
