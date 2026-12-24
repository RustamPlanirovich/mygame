import type { RepeatableResearchId } from '../core/gameTypes';
import { REPEATABLE_RESEARCHES } from '../core/constants/repeatableResearch';

/**
 * Бонусы от повторяемых исследований. Цена и взносы — `core/systems/repeatableFunding.ts`.
 */
export interface RepeatableBonuses {
  productionMultiplier: number;       // Matter Compression
  researchSpeedMultiplier: number;    // Neural Networks
  energyEfficiency: number;           // Energy Optimization
  qpGainMultiplier: number;          // Quantum Computing
  automationSpeed: number;            // Automation Efficiency: линия автоторговли
  exoticResourcesMultiplier: number; // Dark Matter Manipulation
}

/** Сколько уровней набрано всего. Чужие поля и мусор из старых сейвов в сумму не попадают. */
export function sumRepeatableLevels(researches: Record<string, unknown> | undefined): number {
  let total = 0;
  for (const level of Object.values(researches ?? {})) {
    if (typeof level === 'number' && Number.isFinite(level)) total += level;
  }
  return total;
}

/**
 * Максимальный уровень повторяемого исследования за одно прохождение (Ascension)
 */
export function getMaxLevelPerAscension(ascensionCount: number): number {
  return 100 + (ascensionCount * 25);
}

/**
 * Все бонусы от текущих уровней. Прибавка за уровень — из каталога: здесь стояла её копия числами, и
 * правка каталога меняла бы карточку, но не игру (bigplan 72).
 */
export function getTotalRepeatableBonuses(researches: Record<string, number>): RepeatableBonuses {
  const gain = (id: RepeatableResearchId) => (researches[id] || 0) * REPEATABLE_RESEARCHES[id].valuePerLevel;
  return {
    productionMultiplier: 1 + gain('matter_compression'),
    researchSpeedMultiplier: 1 + gain('neural_networks'),
    energyEfficiency: Math.max(0.01, 1 - gain('energy_optimization')),
    qpGainMultiplier: 1 + gain('quantum_computing'),
    automationSpeed: 1 + gain('automation_efficiency'),
    exoticResourcesMultiplier: 1 + gain('dark_matter_manipulation'),
  };
}

/**
 * Экзотика — то, чей выпуск поднимает «Манипуляция Тёмной Материей». Стояло `darkMatter`, а ресурс
 * называется `dark_matter`: исследование не действовало на то, в честь чего названо (bigplan 72).
 */
export function isExoticResource(resourceId: string): boolean {
  return resourceId === 'dark_matter' || resourceId === 'antimatter';
}
