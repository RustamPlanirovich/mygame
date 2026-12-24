import type Decimal from 'break_eternity.js';
import type { Galaxy, GalaxyId, TechnologyId } from '../gameTypes';
import { tuneFields } from '../tuning/balance';

export const GALAXIES: Record<GalaxyId, Galaxy> = {
  galaxy_1_nebula_beginning: {
    id: 'galaxy_1_nebula_beginning',
    name: '🌫️ Туманность Начала',
    description: 'Стартовая галактика, богатая базовыми ресурсами. Низкая опасность, идеальна для первых шагов.',
    dangerLevel: 'very_low',
    availableDeposits: ['ore', 'ice', 'carbon', 'copper', 'sand'],
    enemyTypes: ['scout', 'swarmer'],
    enemyLevelRange: [1, 3],
    bossChance: 0,
    theme: {
      backgroundColor: '#1a1a2e',
      tileColor: '#16213e',
    },
  },

  galaxy_2_gas_giants: {
    id: 'galaxy_2_gas_giants',
    name: '💨 Газовые Гиганты',
    description: 'Огромные газовые планеты, богатые природным газом и нефтью. Отлично подходят для энергетики.',
    dangerLevel: 'low',
    resourceBonuses: {
      natural_gas: 1.5,
      oil: 1.5,
      gasoline: 1.3,
    },
    availableDeposits: ['natural_gas', 'oil', 'carbon'],
    enemyTypes: ['scout', 'brute', 'pirate_fighter'],
    enemyLevelRange: [3, 6],
    bossChance: 0.05,
    unlockRequirement: 'gas_exploration',
    unlockCost: { credits: 25_000, influence: 500 },
    theme: {
      backgroundColor: '#1a2332',
      tileColor: '#0f4c75',
    },
  },

  galaxy_3_crystal_belts: {
    id: 'galaxy_3_crystal_belts',
    name: '💎 Кристальные Пояса',
    description: 'Астероидные пояса с огромным количеством кремния и кристаллов. Бонус к производству электроники.',
    dangerLevel: 'medium',
    resourceBonuses: {
      semiconductors: 1.2,
      integrated_circuit: 1.2,
      computer: 1.15,
      display: 1.15,
    },
    availableDeposits: ['sand', 'copper', 'ice'],
    enemyTypes: ['scout', 'brute', 'swarmer', 'pirate_fighter', 'pirate_raider'],
    enemyLevelRange: [5, 9],
    bossChance: 0.1,
    unlockRequirement: 'semiconductors',
    unlockCost: { credits: 50_000, influence: 1_000 },
    theme: {
      backgroundColor: '#1f1f3a',
      tileColor: '#3a3a5c',
    },
  },

  galaxy_4_uranium_depths: {
    id: 'galaxy_4_uranium_depths',
    name: '☢️ Урановые Недра',
    description: 'Опасная галактика с высоким уровнем радиации, но богатая ураном и радиоактивными материалами.',
    dangerLevel: 'high',
    resourceBonuses: {
      uranium: 2.0,
      enriched_uranium: 1.5,
      nuclear_bomb: 1.3,
    },
    availableDeposits: ['uranium', 'ore', 'carbon'],
    enemyTypes: ['brute', 'swarmer', 'pirate_destroyer', 'void_hunter'],
    enemyLevelRange: [8, 12],
    bossChance: 0.15,
    unlockRequirement: 'nuclear_physics',
    unlockCost: { credits: 150_000, influence: 2_500 },
    theme: {
      backgroundColor: '#1a2a1a',
      tileColor: '#2d4a2d',
    },
  },

  galaxy_5_metal_asteroids: {
    id: 'galaxy_5_metal_asteroids',
    name: '⚙️ Металлические Астероиды',
    description: 'Астероидное поле из редких металлов: хром, титан, вольфрам. Идеально для продвинутого производства.',
    dangerLevel: 'high',
    resourceBonuses: {
      chrome: 1.8,
      titanium: 1.8,
      chrome_alloy: 1.4,
      titanium_alloy: 1.4,
    },
    availableDeposits: ['chrome', 'titanium', 'ore', 'copper'],
    enemyTypes: ['void_hunter', 'plasma_bomber', 'heavy_assault', 'elite_interceptor'],
    enemyLevelRange: [10, 15],
    bossChance: 0.2,
    unlockRequirement: 'interplanetary',
    unlockCost: { credits: 500_000, influence: 5_000 },
    theme: {
      backgroundColor: '#2a2a2a',
      tileColor: '#3f3f3f',
    },
  },

  galaxy_6_energy_nebula: {
    id: 'galaxy_6_energy_nebula',
    name: '⚡ Туманность Энергии',
    description: 'Экзотическая туманность, полная энергетических аномалий. Огромные бонусы к производству энергии.',
    dangerLevel: 'very_high',
    resourceBonuses: {
      energy: 2.5,
      liquid_fuel: 1.5,
    },
    availableDeposits: ['oil', 'natural_gas', 'uranium'],
    enemyTypes: ['void_hunter', 'plasma_bomber', 'heavy_assault', 'elite_interceptor', 'ancient_guardian'],
    enemyLevelRange: [15, 18],
    bossChance: 0.25,
    unlockRequirement: 'quantum_tech',
    unlockCost: { credits: 1_500_000, influence: 10_000 },
    theme: {
      backgroundColor: '#1a1a3e',
      tileColor: '#2e2e5e',
    },
  },

  galaxy_7_ancient_ruins: {
    id: 'galaxy_7_ancient_ruins',
    name: '🏛️ Древние Руины',
    description: 'Остатки древней цивилизации. Опасные стражи охраняют невероятные технологии и артефакты.',
    dangerLevel: 'extreme',
    resourceBonuses: {
      robot: 1.5,
      computer: 1.3,
      space_station: 1.5,
      spaceship: 1.3,
    },
    availableDeposits: ['ore', 'copper', 'sand', 'uranium', 'chrome', 'titanium'],
    enemyTypes: ['ancient_sentinel', 'ancient_warden', 'ancient_colossus', 'rogue_ai_scout', 'rogue_ai_destroyer'],
    enemyLevelRange: [18, 25],
    bossChance: 0.35,
    unlockRequirement: 'galactic_fleet',
    unlockCost: { credits: 5_000_000, influence: 25_000 },
    theme: {
      backgroundColor: '#1a1a1a',
      tileColor: '#2a2a3a',
    },
  },
};

/*
 * ЦЕНА ОТКРЫТИЯ ГАЛАКТИК (AGENT_SCENARIO_IMPLEMENTATION, P1.1; bigplan 59).
 *
 * Раньше галактика открывалась бесплатно: стор не проверял ни цену, ни даже технологию, а карта
 * требовала «1000 влияния» (TODO), которое не списывала. Цена растёт с эрой технологии-ключа:
 * вторая галактика стоит как половина платформы (50 000 ₡ + 1 000 влияния), седьмая — как сотня
 * платформ по кредитам. Числа — параметры редактора игры: правка баланса без релиза.
 */
for (const galaxy of Object.values(GALAXIES)) {
  if (!galaxy.unlockCost) continue;
  tuneFields(galaxy.unlockCost, {
    prefix: `galaxies.${galaxy.id}.unlock`,
    group: 'Галактики',
    section: galaxy.name,
    fields: {
      credits: { label: 'Цена открытия, кредиты', unit: '₡', min: 0, max: 1e15, step: 1000 },
      influence: { label: 'Цена открытия, влияние', min: 0, max: 1e12, step: 100 },
    },
  });
}

/**
 * Цена открытия галактики. Без цены в данных — бесплатно.
 *
 * @param multiplier доля цены после скидки артефактов («Карта Звёзд»): её считает и ограничивает
 *   calculateArtifactBonuses (аудит 12.2026, п. 166)
 */
export function galaxyUnlockCost(galaxyId: GalaxyId, multiplier = 1): { credits: number; influence: number } {
  const cost = GALAXIES[galaxyId]?.unlockCost;
  return {
    credits: Math.ceil((cost?.credits ?? 0) * multiplier),
    influence: Math.ceil((cost?.influence ?? 0) * multiplier),
  };
}

/** Почему галактику нельзя открыть прямо сейчас. */
export type GalaxyUnlockBlock =
  | { kind: 'unlocked' }
  | { kind: 'technology'; technology: TechnologyId | null }
  | { kind: 'funds'; missingCredits: number; missingInfluence: number };

/**
 * Можно ли открыть галактику — ОДНА проверка на карту и на действие стора. `null` — можно:
 * цена списывается тем же действием, что открывает галактику.
 */
export function galaxyUnlockBlock(
  galaxyId: GalaxyId,
  state: {
    unlockedGalaxies: readonly GalaxyId[];
    technologies: Partial<Record<TechnologyId, boolean>>;
    credits: Decimal;
    influence: Decimal;
    /** Скидка артефактов — та же, что в galaxyUnlockCost. */
    costMultiplier?: number;
  },
): GalaxyUnlockBlock | null {
  if (!GALAXIES[galaxyId]) return { kind: 'technology', technology: null };
  if (state.unlockedGalaxies.includes(galaxyId)) return { kind: 'unlocked' };
  if (!canUnlockGalaxy(galaxyId, state.technologies as Record<TechnologyId, boolean>)) {
    return { kind: 'technology', technology: GALAXIES[galaxyId].unlockRequirement ?? null };
  }
  const cost = galaxyUnlockCost(galaxyId, state.costMultiplier);
  const missingCredits = Math.max(0, cost.credits - state.credits.toNumber());
  const missingInfluence = Math.max(0, cost.influence - state.influence.toNumber());
  if (missingCredits > 0 || missingInfluence > 0) return { kind: 'funds', missingCredits, missingInfluence };
  return null;
}

// Helper function to check if a galaxy can be unlocked
export function canUnlockGalaxy(galaxyId: GalaxyId, unlockedTechnologies: Record<TechnologyId, boolean>): boolean {
  const galaxy = GALAXIES[galaxyId];
  
  // Galaxy 1 is always available
  if (galaxyId === 'galaxy_1_nebula_beginning') {
    return true;
  }
  
  // Check technology requirement
  if (galaxy.unlockRequirement) {
    return unlockedTechnologies[galaxy.unlockRequirement] === true;
  }
  
  return false;
}

// Get list of available galaxies based on unlocked technologies
export function getAvailableGalaxies(unlockedTechnologies: Record<TechnologyId, boolean>): GalaxyId[] {
  return Object.keys(GALAXIES).filter((galaxyId) =>
    canUnlockGalaxy(galaxyId as GalaxyId, unlockedTechnologies)
  ) as GalaxyId[];
}

// Get resource production bonus for a specific resource in a galaxy
export function getGalaxyResourceBonus(galaxyId: GalaxyId, resourceType: string): number {
  const galaxy = GALAXIES[galaxyId];
  return galaxy.resourceBonuses?.[resourceType as keyof typeof galaxy.resourceBonuses] || 1.0;
}

// Get danger level as a numeric value for calculations
export function getDangerLevelValue(dangerLevel: Galaxy['dangerLevel']): number {
  const dangerMap = {
    very_low: 1,
    low: 2,
    medium: 3,
    high: 4,
    very_high: 5,
    extreme: 6,
  };
  return dangerMap[dangerLevel];
}
