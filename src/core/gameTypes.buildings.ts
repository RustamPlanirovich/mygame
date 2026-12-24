/**
 * Типы для продвинутых настроек зданий (Фаза 5)
 */

import type { ResourceType } from './gameTypes';
/*
 * Только ТИП: `buildingRules` импортирует отсюда BUILDING_MODES значением, и обычный
 * импорт замкнул бы модули в рантайм-цикл. `import type` стирается компилятором.
 */
import type { BuildingRule } from './systems/buildingRules';
/*
 * Цвета режимов — ступени палитры интерфейса (core/tuning/colorParams.ts), их правит
 * администратор. Поле `color` стало геттером, а не строкой: потребители (настройки здания)
 * дописывают к нему hex-прозрачность (`color + '20'`), поэтому нужен именно #rrggbb действующей
 * правки в момент чтения, а не ссылка на CSS-переменную.
 */
import { UI_COLOR } from './tuning/colorParams';

// ═══════════════════════════════════════════════════════════════
// РЕЖИМЫ РАБОТЫ ЗДАНИЙ
// ═══════════════════════════════════════════════════════════════

/**
 * Режим работы здания. Плата за «Разгон» — двойной расход сырья и +30 % энергии.
 *
 * Износа и ремонта в игре нет: панель обещала «−10 %/ч», но здоровье никто не менял и в выпуске
 * не учитывал. Вместе с ними убраны приоритеты 1–5 — их тоже никто не читал (аудит 12.2026, п. 71).
 */
export type BuildingMode = 
  | 'normal'
  | 'overclock'
  | 'economy'
  | 'idle'
  | 'maintenance';

/**
 * Конфигурация режима работы
 */
export interface BuildingModeConfig {
  id: BuildingMode;
  name: string;
  emoji: string;
  description: string;
  productionMultiplier: number;     // 1.0 = 100%
  consumptionMultiplier: number;    // 1.0 = 100%
  energyMultiplier: number;         // 1.0 = 100%
  color: string;                    // Цвет индикатора
}

/**
 * Предопределённые режимы работы
 */
export const BUILDING_MODES: Record<BuildingMode, BuildingModeConfig> = {
  normal: {
    id: 'normal',
    name: 'Обычный',
    emoji: '⚙️',
    description: '100% производство, 100% потребление',
    productionMultiplier: 1.0,
    consumptionMultiplier: 1.0,
    energyMultiplier: 1.0,
    get color() {
      return UI_COLOR.azure[300].get();
    },
  },
  overclock: {
    id: 'overclock',
    name: 'Разгон',
    emoji: '⚡',
    description: '150% производство, 200% потребление, энергия 130%',
    productionMultiplier: 1.5,
    consumptionMultiplier: 2.0,
    energyMultiplier: 1.3,
    get color() {
      return UI_COLOR.rose[400].get();
    },
  },
  economy: {
    id: 'economy',
    name: 'Экономия',
    emoji: '💰',
    description: '70% производство, 50% потребление, энергия 60%',
    productionMultiplier: 0.7,
    consumptionMultiplier: 0.5,
    energyMultiplier: 0.6,
    get color() {
      return UI_COLOR.mint[400].get();
    },
  },
  idle: {
    id: 'idle',
    name: 'Ожидание',
    emoji: '💤',
    description: '0% производство, 10% потребление и энергии',
    productionMultiplier: 0,
    consumptionMultiplier: 0.1,
    energyMultiplier: 0.1,
    get color() {
      return UI_COLOR.ink[400].get();
    },
  },
  maintenance: {
    id: 'maintenance',
    name: 'Обслуживание',
    emoji: '🔧',
    description: '0% производство, 0% потребление и энергии',
    productionMultiplier: 0,
    consumptionMultiplier: 0,
    energyMultiplier: 0,
    get color() {
      return UI_COLOR.amber[300].get();
    },
  },
};

// ═══════════════════════════════════════════════════════════════
// АВТО-ПРОДАЖА
// ═══════════════════════════════════════════════════════════════

/**
 * Настройки авто-продажи для ресурса
 */
export interface AutoSellConfig {
  enabled: boolean;
  resource: ResourceType;
  threshold: number;              // Продавать когда > X% заполнения (0-100)
  keepAmount: string;             // Decimal string - оставлять минимум N единиц
  minPrice?: string;              // Decimal string - продавать только если цена >= X
}

// ═══════════════════════════════════════════════════════════════
// УСЛОВИЯ РАБОТЫ
// ═══════════════════════════════════════════════════════════════

/**
 * СТАРАЯ модель условий из «Фазы 5». Оставлена ТОЛЬКО для чтения сейвов: её никто никогда
 * не исполнял (в тике не было ни одной проверки), редактора для неё тоже не существовало.
 * Живая модель — `BuildingRule` в `core/systems/buildingRules.ts`; перенос делает
 * `migrateLegacyConditions`.
 *
 * @deprecated Не создавать новые условия этого вида.
 */
export type ConditionType =
  | 'resource_above'     // Ресурс выше порога
  | 'resource_below'     // Ресурс ниже порога
  | 'time_of_day'        // Время суток (игровое) — источника данных в игре нет
  | 'energy_available';  // Доступно энергии

/** @deprecated см. ConditionType. */
export type ConditionAction = 'enable' | 'disable' | 'switch_mode';

/** @deprecated см. ConditionType. */
export interface BuildingCondition {
  id: string;
  type: ConditionType;
  resource?: ResourceType;        // Для resource_above/below
  value: number;                  // Порог (% или абсолютное значение)
  action: ConditionAction;
  targetMode?: BuildingMode;      // Для switch_mode
  enabled: boolean;
}

// ═══════════════════════════════════════════════════════════════
// НАСТРОЙКИ ЗДАНИЯ
// ═══════════════════════════════════════════════════════════════

/**
 * Полные настройки конкретного здания на тайле
 */
export interface TileBuildingSettings {
  tileKey: string;                // "x,y" координаты
  buildingId: string;             // ID типа здания
  
  // Основные настройки
  mode: BuildingMode;

  /**
   * @deprecated Остановка здания живёт в `grid.tileDisabled` — ОДИН флаг на всю игру.
   *
   * Здесь было второе «включено», и они расходились: тумблер в панели настроек писал сюда,
   * кнопка «ОТКЛЮЧИТЬ» в инспекторе — в `tileDisabled`, и каждая не видела другую. Карта,
   * массовое выделение и энергобаланс читали `tileDisabled`, а тик — оба, поэтому дефект не
   * ронял производство и жил незамеченным. Поле читается только миграцией v1→v2.
   */
  enabled?: boolean;
  
  // Авто-продажа
  autoSell: AutoSellConfig[];

  /**
   * Правила автоматизации: блоки-условия + действие. Исполняет
   * `core/systems/buildingRules.ts`, вызывает игровой цикл раз в секунду.
   */
  rules?: BuildingRule[];

  /** @deprecated Старые условия «Фазы 5»; читаются только для переноса в `rules`. */
  conditions?: BuildingCondition[];
}

/**
 * Настройки здания по умолчанию
 */
export const DEFAULT_BUILDING_SETTINGS: Omit<TileBuildingSettings, 'tileKey' | 'buildingId'> = {
  mode: 'normal',
  autoSell: [],
  rules: [],
};

// ═══════════════════════════════════════════════════════════════
// ПРЕСЕТЫ НАСТРОЕК
// ═══════════════════════════════════════════════════════════════

/**
 * ID пресета настроек
 */
export type SettingsPresetId = 
  | 'max_production'
  | 'profit_focused'
  | 'energy_saver'
  | 'balanced';

/**
 * Пресет настроек
 */
export interface SettingsPreset {
  id: SettingsPresetId;
  name: string;
  emoji: string;
  description: string;
  mode: BuildingMode;
  autoSellThreshold?: number;     // % заполнения для авто-продажи
}

/**
 * Предопределённые пресеты
 */
export const SETTINGS_PRESETS: Record<SettingsPresetId, SettingsPreset> = {
  max_production: {
    id: 'max_production',
    name: 'Максимум производства',
    emoji: '🏭',
    description: 'Режим «Разгон»',
    mode: 'overclock',
  },
  profit_focused: {
    id: 'profit_focused',
    name: 'Максимум прибыли',
    emoji: '💰',
    description: 'Режим «Экономия» и авто-продажа при 80% склада',
    mode: 'economy',
    autoSellThreshold: 80,
  },
  energy_saver: {
    id: 'energy_saver',
    name: 'Экономия энергии',
    emoji: '⚡',
    description: 'Режим «Экономия»',
    mode: 'economy',
  },
  balanced: {
    id: 'balanced',
    name: 'Сбалансированный',
    emoji: '🔄',
    description: 'Режим «Обычный»',
    mode: 'normal',
  },
};

// ═══════════════════════════════════════════════════════════════
// ХЕЛПЕРЫ
// ═══════════════════════════════════════════════════════════════

/**
 * Создать настройки здания по умолчанию для тайла
 */
export function createDefaultTileSettings(
  tileKey: string,
  buildingId: string
): TileBuildingSettings {
  return { ...DEFAULT_BUILDING_SETTINGS, tileKey, buildingId };
}

/**
 * Применить пресет к настройкам
 * @param settings - текущие настройки
 * @param presetId - ID пресета
 * @param producedResources - список ресурсов, которые производит здание (для авто-продажи)
 */
export function applyPreset(
  settings: TileBuildingSettings,
  presetId: SettingsPresetId,
  producedResources?: ResourceType[]
): TileBuildingSettings {
  const preset = SETTINGS_PRESETS[presetId];
  if (!preset) return settings;
  
  const newSettings = { ...settings };
  newSettings.mode = preset.mode;
  
  // Если пресет предполагает авто-продажу и есть ресурсы для продажи
  if (preset.autoSellThreshold !== undefined && producedResources && producedResources.length > 0) {
    // Создаём autoSell конфиги для всех производимых ресурсов
    const newAutoSell: AutoSellConfig[] = producedResources.map(resource => ({
      enabled: true,
      resource,
      threshold: preset.autoSellThreshold!,
      keepAmount: '0',
    }));
    newSettings.autoSell = newAutoSell;
  }
  
  return newSettings;
}
