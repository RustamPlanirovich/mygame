/**
 * Типы для системы карт (Фаза 4)
 */

import type { ResourceType, TechnologyId } from './gameTypes';

// Размер карты
export type MapSize = 'tiny' | 'small' | 'medium' | 'large' | 'huge';

// Сложность карты
export type MapDifficulty = 'easy' | 'normal' | 'hard' | 'extreme' | 'nightmare';

/*
 * Модификаторы карты — только те, которые игра исполняет (аудит 12.2026, п. 68). Ещё десять
 * («урон зданиям», «торговля недоступна», «острова», извержения) карточка обещала, а кода за
 * ними не было. Включать их задним числом нельзя: это отняло бы у тех, кто уже там играет.
 * В старых сейвах прежние имена встречаются в `activeMapData.modifiers` — их никто не ищет.
 */
export type MapModifier =
  | 'rich_deposits'       // +50% ресурсов в депозитах
  | 'poor_deposits'       // -30% ресурсов
  | 'peaceful';           // Без врагов

// Тема оформления карты
export interface MapTheme {
  name: string;
  backgroundColor: string;
  tileColors: {
    empty: string;
    deposit: string;
    building: string;
    base: string;
    blocked?: string;
  };
  ambientParticles?: 'snow' | 'ash' | 'dust' | 'sparkles' | 'toxic' | 'none';
  borderColor?: string;
}

// Требование для разблокировки карты
export interface MapUnlockRequirement {
  type: 'technology' | 'ascension' | 'playtime' | 'none';
  technologyId?: TechnologyId;
  ascensionLevel?: number;
  playtimeHours?: number;
}

// Определение карты
export interface MapDefinition {
  id: string;
  name: string;
  emoji: string;
  description: string;
  size: MapSize;
  difficulty: MapDifficulty;
  modifiers: MapModifier[];
  gridDimensions: { width: number; height: number };
  startingResources: Partial<Record<ResourceType, number>>;
  startingCredits: number;
  availableDeposits: ResourceType[];
  depositDensity: number; // 0.1 - 0.9
  unlockRequirement: MapUnlockRequirement;
  theme: MapTheme;
  bonuses?: MapBonus[];
}

/**
 * Бонус карты. Как он действует — core/systems/mapBonuses.ts; там же подпись, посчитанная из
 * `modifier`: хранить её рядом текстом значило бы разъехаться с первой же правкой числа.
 */
export interface MapBonus {
  type: 'production' | 'research' | 'building_cost' | 'energy';
  /** Только для `production`: на какой ресурс. Не задан — на всю базу. */
  resource?: ResourceType;
  modifier: number; // 1.5 = +50%, 0.8 = -20%
}

// Состояние активной карты (для хранения генерированных данных)
export interface GeneratedMapData {
  mapId: string;
  startedAt: number;
  gridDimensions: { width: number; height: number };
  modifiers: MapModifier[];
  activeEvents: Array<{
    eventId: string;
    startedAt: number;
    endsAt: number;
  }>;
  discoveredArtifacts: string[];
  stats: {
    buildingsPlaced: number;
    resourcesProduced: number;
    enemiesDefeated: number;
    eventsTriggered: number;
  };
  /**
   * Когда карта была засчитана как пройденная (Date.now()), или null.
   *
   * Нужен, чтобы прохождение засчиталось РОВНО ОДИН РАЗ за партию: критерий проверяется
   * в тике, и без этой отметки он срабатывал бы на каждом прогоне после достижения цели.
   * Игра бесконечная, поэтому отметка не заканчивает партию — игрок продолжает строить.
   */
  completedAt?: number | null;
}

// Прогресс по конкретной карте
export interface MapProgressEntry {
  completions: number;
  bestTime: number | null;
  discovered: boolean;
}

// Состояние системы карт в GameState
export interface ActiveMapState {
  currentMapId: MapId | null;
  unlockedMaps: MapId[];
  mapProgress: Record<string, MapProgressEntry>;
  activeMapData: GeneratedMapData | null;
  mapSeed: number;
  currentEvent: string | null;
  eventHistory: string[];
}

// ID карт
export type MapId =
  // Стартовая планета новой партии — место крушения (Scens/18, §0). Не мирная: у первой
  // главы есть оборона, а на «Тренировочной площадке» волн не бывает вовсе.
  | 'map_crash_site'
  | 'map_training_ground'
  | 'map_barren_moon'
  | 'map_crystal_caves'
  | 'map_volcanic_world'
  | 'map_ice_giant'
  | 'map_toxic_swamp'
  | 'map_asteroid_belt'
  | 'map_ancient_ruins'
  // map_creative объявлена в MAP_DEFINITIONS, но в этот union не попала, из-за чего
  // творческий режим нельзя было положить в currentMapId/unlockedMaps.
  | 'map_creative';

/** Что пишет карточка карты о каждом модификаторе. */
export const MODIFIER_LABEL: Record<MapModifier, string> = {
  rich_deposits: '+50% ресурсов в депозитах',
  poor_deposits: '−30% ресурсов в депозитах',
  peaceful: 'Нет атак врагов',
};
