import type Decimal from 'break_eternity.js';
import { balanceNumber } from '../core/tuning/balance';
import type { Building } from '../core/gameTypes';
import type { HappinessFactor, HappinessState, HappinessCategory } from '../core/gameTypes.culture';
import { getCultureHappinessBonus, getHappinessTier } from '../core/constants/cultureLevels';
import { CULTURE_BUILDINGS, isCultureBuilding } from '../core/constants/cultureBuildings';
import type { CultureBuildingType } from '../core/gameTypes.culture';
import type { WorkModeShares } from '../core/systems/workModes';

// ==========================================
// КОНСТАНТЫ СЧАСТЬЯ
// ==========================================

// Базовое счастье (без факторов)
export const BASE_HAPPINESS = 50;

// Максимальное и минимальное счастье
export const MIN_HAPPINESS = 0;
export const MAX_HAPPINESS = 100;

// Скорость изменения счастья (в единицах за тик)
export const HAPPINESS_CHANGE_RATE = 0.1;

// ==========================================
// ФАКТОРЫ РАБОТЫ
// ==========================================

const MODES = { group: 'Культура', section: 'Счастье и режимы зданий', min: 0, step: 1 } as const;
const OVERCLOCK_PENALTY = balanceNumber({
  ...MODES, key: 'culture.overclock_penalty', label: 'Потеря счастья, когда в форсаже все шахты и заводы', hint: 'Идёт за долей зданий в форсаже; 0 — форсаж счастье не трогает', default: 20, max: 100,
});
const ECONOMY_MODE_BONUS = balanceNumber({
  ...MODES, key: 'culture.economy_mode_bonus', label: 'Прибавка счастья, когда в экономии все шахты и заводы', hint: 'Идёт за долей; 0 — экономия счастье не трогает', default: 5, max: 100,
});

/** Предел потери и прибавки — для подписей. */
export const workModeLimits = () => ({ overclock: OVERCLOCK_PENALTY.get(), economy: ECONOMY_MODE_BONUS.get() });

/** Десятая доля очка: целые превращали бы плавную долю обратно в ступени. */
const tenth = (value: number): number => Math.round(value * 10) / 10;
/** Вниз: 79,6 % округлялись до «80 %», и строка «больше 80 % — +5» спорила с «+2» рядом (bigplan 77). */
const percentOf = (share: number): string => (share > 0 && share < 0.01 ? 'меньше 1 %' : `${Math.floor(share * 100 + 1e-9)} %`);

/** Форсаж отнимает, экономия прибавляет — оба по доле таких зданий (workModes.ts, bigplan 76). */
export function calculateWorkConditionsFactors({ overclock, economy }: WorkModeShares): HappinessFactor[] {
  const factor = (id: string, source: string, value: number, share: number, icon: string): HappinessFactor[] =>
    value === 0 ? [] : [{ id, source, category: 'work_conditions', value, description: `${percentOf(share)} шахт и заводов`, icon }];
  return [
    ...factor('work_overclock', 'Здания в форсаже', -tenth(overclock * OVERCLOCK_PENALTY.get()), overclock, '⚡'),
    ...factor('work_economy', 'Здания в экономии', tenth(economy * ECONOMY_MODE_BONUS.get()), economy, '🌿'),
  ];
}

// ==========================================
// ФАКТОРЫ ЭКОЛОГИИ
// ==========================================

/**
 * Calculate ecology happiness factor
 * High pollution = -20
 */
export function calculateEcologyFactor(pollutionLevel: number): HappinessFactor | null {
  const [value, description] =
    pollutionLevel > 80 ? [-20, 'Критическое загрязнение']
    : pollutionLevel > 60 ? [-15, 'Высокое загрязнение']
    : pollutionLevel > 40 ? [-8, 'Среднее загрязнение']
    : pollutionLevel > 20 ? [-3, 'Низкое загрязнение']
    : [0, ''];
  if (value === 0) return null;
  return { id: 'ecology', source: 'Экология', category: 'ecology', value, description, icon: '🏭' };
}

const CLEAN = { group: 'Культура', section: 'Счастье и чистая энергия', min: 0 } as const;
const CLEAN_SOME_FROM = balanceNumber({
  ...CLEAN, key: 'culture.clean_energy_some_from', label: 'Первая ступень: доля солнечной энергии больше', hint: 'Доля выработки: 0.5 — половина', default: 0.5, max: 1, step: 0.05,
});
const CLEAN_SOME_BONUS = balanceNumber({
  ...CLEAN, key: 'culture.clean_energy_some_bonus', label: 'Счастье на первой ступени', hint: '0 — не даёт ничего', default: 2, max: 50, step: 1,
});
const CLEAN_MOST_FROM = balanceNumber({
  ...CLEAN, key: 'culture.clean_energy_most_from', label: 'Вторая ступень: доля солнечной энергии больше', hint: 'Доля выработки: 0.8 — четыре пятых', default: 0.8, max: 1, step: 0.05,
});
const CLEAN_MOST_BONUS = balanceNumber({
  ...CLEAN, key: 'culture.clean_energy_most_bonus', label: 'Счастье на второй ступени', hint: '0 — не даёт ничего', default: 5, max: 50, step: 1,
});

/** Ступени чистой энергии — для подписей. */
export const cleanEnergyLimits = () => ({
  some: { from: CLEAN_SOME_FROM.get(), bonus: CLEAN_SOME_BONUS.get() },
  most: { from: CLEAN_MOST_FROM.get(), bonus: CLEAN_MOST_BONUS.get() },
});

/**
 * Чистая энергия — своей строкой, а не внутри «Экологии»: «−15» вместо «−20» не говорило, что панели уже помогают.
 */
export function calculateCleanEnergyFactor(share: number): HappinessFactor | null {
  const { some, most } = cleanEnergyLimits();
  const value = share > most.from && most.bonus > 0 ? most.bonus : share > some.from ? some.bonus : 0;
  if (value === 0) return null;
  return { id: 'clean_energy', source: 'Чистая энергия', category: 'ecology', value, description: `${percentOf(share)} энергии от солнца`, icon: '🌱' };
}

// ==========================================
// ФАКТОРЫ ЭКОНОМИКИ
// ==========================================

/** Меньше стольких кредитов при стоящей базе — «Экономические трудности». */
export const POOR_BELOW = 1000;

const ECONOMY = { group: 'Культура', section: 'Счастье и достаток', min: 0, step: 1 } as const;
const STABLE_FROM = balanceNumber({
  ...ECONOMY, key: 'culture.economy_stable_from', label: '«Стабильная экономика»: от стольких кредитов', unit: '₡', default: 100_000, max: 1e15,
});
const STABLE_BONUS = balanceNumber({
  ...ECONOMY, key: 'culture.economy_stable_bonus', label: 'Счастье за «Стабильную экономику»', hint: '0 — не даёт ничего', default: 5, max: 50,
});
const RICH_FROM = balanceNumber({
  ...ECONOMY, key: 'culture.economy_rich_from', label: '«Процветающая экономика»: от стольких кредитов', unit: '₡', default: 1_000_000, max: 1e15,
});
const RICH_BONUS = balanceNumber({
  ...ECONOMY, key: 'culture.economy_rich_bonus', label: 'Счастье за «Процветающую экономику»', hint: '0 — не даёт ничего', default: 10, max: 50,
});

/** Пороги достатка — для подписей. */
export const prosperityLimits = () => ({
  stable: STABLE_FROM.get(),
  rich: RICH_FROM.get(),
  stableBonus: STABLE_BONUS.get(),
  richBonus: RICH_BONUS.get(),
});

interface EconomyFactors {
  credits: Decimal;
  /**
   * Стоимость того, что база выпускает, ₡/с. Не приход кредитов: у того, кто продаёт руками, между продажами он ноль, и
   * достаток доставался бы только автопродаже (bigplan 75).
   */
  baseValuePerSecond: Decimal;
  isInDebt: boolean;
}

/**
 * Достаток: долг −10, нужда −5, запас кредитов при работающей базе — плюс. Одних кредитов мало: богач со стоящей базой —
 * это не экономика, а кубышка.
 */
export function calculateEconomyFactor(economy: EconomyFactors): HappinessFactor | null {
  const { credits, baseValuePerSecond, isInDebt } = economy;
  const working = baseValuePerSecond.gt(0);
  
  if (isInDebt || credits.lt(0)) {
    return {
      id: 'economy_debt',
      source: 'Экономика',
      category: 'economy',
      value: -10,
      description: 'Долговой кризис',
      icon: '📉',
    };
  }
  
  if (working && credits.gte(RICH_FROM.get()) && RICH_BONUS.get() > 0) {
    return {
      id: 'economy_prosperity',
      source: 'Экономика',
      category: 'economy',
      value: RICH_BONUS.get(),
      description: 'Процветающая экономика',
      icon: '💰',
    };
  }
  
  if (working && credits.gte(STABLE_FROM.get()) && STABLE_BONUS.get() > 0) {
    return {
      id: 'economy_stable',
      source: 'Экономика',
      category: 'economy',
      value: STABLE_BONUS.get(),
      description: 'Стабильная экономика',
      icon: '📊',
    };
  }
  
  if (credits.lt(POOR_BELOW) && !working) {
    return {
      id: 'economy_poor',
      source: 'Экономика',
      category: 'economy',
      value: -5,
      description: 'Экономические трудности',
      icon: '📉',
    };
  }
  
  return null;
}

// ==========================================
// ФАКТОРЫ ВОЙНЫ
// ==========================================

interface WarfareFactors {
  isUnderAttack: boolean;
  recentDamage: boolean;
  enemyCount: number;
}

/**
 * Calculate warfare happiness factor
 * Under attack = -10 to -30
 */
export function calculateWarfareFactor(warfare: WarfareFactors): HappinessFactor | null {
  const { isUnderAttack, recentDamage, enemyCount } = warfare;
  
  if (!isUnderAttack && enemyCount === 0) return null;
  
  let value = -10;
  let description = 'Угроза нападения';
  
  if (isUnderAttack) {
    value = -20;
    description = 'База под атакой';
  }
  
  if (recentDamage) {
    value = -30;
    description = 'Недавние повреждения от атаки';
  }
  
  return {
    id: 'warfare',
    source: 'Военные действия',
    category: 'warfare',
    value,
    description,
    icon: '⚔️',
  };
}

// ==========================================
// ФАКТОРЫ КУЛЬТУРНЫХ ЗДАНИЙ
// ==========================================

/**
 * Calculate happiness from culture buildings
 */
export function calculateCultureBuildingsFactor(buildings: Building[]): HappinessFactor | null {
  let totalHappiness = 0;
  let buildingCount = 0;
  
  for (const building of buildings) {
    if (isCultureBuilding(building.id)) {
      const cultureDef = CULTURE_BUILDINGS[building.id as CultureBuildingType];
      if (cultureDef) {
        totalHappiness += cultureDef.happinessBonus * building.count;
        buildingCount += building.count;
      }
    }
  }
  
  if (totalHappiness === 0) return null;
  
  return {
    id: 'culture_buildings',
    source: 'Культурные здания',
    category: 'culture',
    value: Math.min(totalHappiness, 50), // Cap at +50
    description: `${buildingCount} культурных зданий`,
    icon: '🏛️',
  };
}

// ==========================================
// ФАКТОРЫ КУЛЬТУРНОГО УРОВНЯ
// ==========================================

/**
 * Calculate happiness from culture level
 */
export function calculateCultureLevelFactor(cultureLevel: number): HappinessFactor | null {
  const bonus = getCultureHappinessBonus(cultureLevel);
  
  if (bonus === 0) return null;
  
  return {
    id: 'culture_level',
    source: 'Уровень культуры',
    category: 'culture',
    value: bonus,
    description: `Культурный уровень ${cultureLevel}`,
    icon: '🎭',
  };
}

// ==========================================
// АГРЕГАЦИЯ ФАКТОРОВ
// ==========================================

export interface HappinessInputs {
  buildings: Building[];
  cultureLevel: number;
  pollutionLevel: number;
  /** 0..1 — доля выработки, которая идёт от солнца (energyBalance.ts). */
  cleanEnergyShare: number;
  credits: Decimal;
  baseValuePerSecond: Decimal;
  isInDebt: boolean;
  isUnderAttack: boolean;
  recentDamage: boolean;
  enemyCount: number;
  workModes: WorkModeShares;
  temporaryFactors?: HappinessFactor[];
}

/**
 * Calculate all happiness factors and total happiness
 */
export function calculateHappiness(inputs: HappinessInputs): HappinessState {
  const factors: HappinessFactor[] = [];
  
  // Culture level factor
  const cultureLevelFactor = calculateCultureLevelFactor(inputs.cultureLevel);
  if (cultureLevelFactor) factors.push(cultureLevelFactor);
  
  // Culture buildings factor
  const cultureBuildingsFactor = calculateCultureBuildingsFactor(inputs.buildings);
  if (cultureBuildingsFactor) factors.push(cultureBuildingsFactor);
  
  // Work conditions factor
  factors.push(...calculateWorkConditionsFactors(inputs.workModes));
  
  // Ecology factor
  const ecologyFactor = calculateEcologyFactor(inputs.pollutionLevel);
  if (ecologyFactor) factors.push(ecologyFactor);
  const cleanEnergyFactor = calculateCleanEnergyFactor(inputs.cleanEnergyShare);
  if (cleanEnergyFactor) factors.push(cleanEnergyFactor);
  
  // Economy factor
  const economyFactor = calculateEconomyFactor({
    credits: inputs.credits,
    baseValuePerSecond: inputs.baseValuePerSecond,
    isInDebt: inputs.isInDebt,
  });
  if (economyFactor) factors.push(economyFactor);
  
  // Warfare factor
  const warfareFactor = calculateWarfareFactor({
    isUnderAttack: inputs.isUnderAttack,
    recentDamage: inputs.recentDamage,
    enemyCount: inputs.enemyCount,
  });
  if (warfareFactor) factors.push(warfareFactor);
  
  // Add temporary factors
  if (inputs.temporaryFactors) {
    const now = Date.now();
    for (const factor of inputs.temporaryFactors) {
      if (!factor.temporary || !factor.expiresAt || factor.expiresAt > now) {
        factors.push(factor);
      }
    }
  }
  
  // Calculate total
  let totalHappiness = BASE_HAPPINESS;
  for (const factor of factors) {
    totalHappiness += factor.value;
  }
  
  // Clamp to valid range
  totalHappiness = Math.max(MIN_HAPPINESS, Math.min(MAX_HAPPINESS, totalHappiness));
  
  // Get productivity multiplier
  const tier = getHappinessTier(totalHappiness);
  const productivityMultiplier = tier.productivityMultiplier;
  
  return {
    current: totalHappiness,
    factors,
    productivityMultiplier,
    trend: 'stable', // Will be calculated by comparing with previous state
    lastUpdated: Date.now(),
  };
}

/**
 * Calculate trend based on previous and current happiness
 */
export function calculateHappinessTrend(
  previousHappiness: number,
  currentHappiness: number
): 'rising' | 'stable' | 'falling' {
  const diff = currentHappiness - previousHappiness;
  
  if (diff > 1) return 'rising';
  if (diff < -1) return 'falling';
  return 'stable';
}

/**
 * Smooth happiness transition (for animations and gradual changes)
 */
export function smoothHappinessTransition(
  currentHappiness: number,
  targetHappiness: number,
  dt: number
): number {
  const diff = targetHappiness - currentHappiness;
  const change = HAPPINESS_CHANGE_RATE * dt;
  
  if (Math.abs(diff) <= change) {
    return targetHappiness;
  }
  
  return currentHappiness + Math.sign(diff) * change;
}

/**
 * Get happiness summary for UI
 */
export function getHappinessSummary(state: HappinessState): {
  tier: string;
  icon: string;
  color: string;
  productivityBonus: string;
  topPositive: HappinessFactor | null;
  topNegative: HappinessFactor | null;
} {
  const tierInfo = getHappinessTier(state.current);
  
  // Find top positive and negative factors
  let topPositive: HappinessFactor | null = null;
  let topNegative: HappinessFactor | null = null;
  
  for (const factor of state.factors) {
    if (factor.value > 0 && (!topPositive || factor.value > topPositive.value)) {
      topPositive = factor;
    }
    if (factor.value < 0 && (!topNegative || factor.value < topNegative.value)) {
      topNegative = factor;
    }
  }
  
  const productivityBonus = state.productivityMultiplier >= 1
    ? `+${Math.round((state.productivityMultiplier - 1) * 100)}%`
    : `${Math.round((state.productivityMultiplier - 1) * 100)}%`;
  
  return {
    tier: tierInfo.name,
    icon: tierInfo.icon,
    color: tierInfo.color,
    productivityBonus,
    topPositive,
    topNegative,
  };
}

/**
 * Get factors grouped by category
 */
export function getFactorsByCategory(factors: HappinessFactor[]): Record<HappinessCategory, HappinessFactor[]> {
  const result: Record<HappinessCategory, HappinessFactor[]> = {
    culture: [],
    entertainment: [],
    work_conditions: [],
    ecology: [],
    economy: [],
    events: [],
    warfare: [],
  };
  
  for (const factor of factors) {
    result[factor.category].push(factor);
  }
  
  return result;
}
