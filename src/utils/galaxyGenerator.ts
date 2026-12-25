import seedrandom from 'seedrandom';
import type { ProceduralGalaxy, SpecialGalaxyFeature, ResourceType } from '../core/gameTypes';
import { agreeGalaxyName } from '../core/i18n/galaxyName';
import { UI_SET } from '../core/tuning/colorParams';
import { balanceNumber } from '../core/tuning/balance';
import { GALAXY_BONUS_KINDS } from '../core/systems/galaxyBonuses';

// ============================================================================
// Galaxy Name Generation
// ============================================================================

/*
 * Списки были английскими, и «Crimson Expanse» / «Alpha Nexus» уходили в сохранение — это и
 * есть английские названия во вкладке «Галактика». Порядок слов сохранён один в один, чтобы
 * генерация по тому же seed давала ту же позицию в списке: у уже открытых галактик название
 * останется на своём месте, просто по-русски. Прилагательные — в женском роде («галактика»),
 * с существительным их согласует agreeGalaxyName().
 *
 * Для галактик, уже сохранённых с английским названием, есть localizeGeneratedName()
 * в core/i18n/label.ts — она переводит их при отображении, без миграции сейвов.
 */
const GALAXY_NAME_PREFIXES = [
  'Туманная', 'Спиральная', 'Эллиптическая', 'Неправильная', 'Карликовая', 'Гигантская',
  'Тёмная', 'Яркая', 'Древняя', 'Потерянная', 'Скрытая', 'Пустотная', 'Сияющая',
  'Багровая', 'Лазурная', 'Золотая', 'Серебряная', 'Кристальная', 'Теневая', 'Вечная'
];

const GALAXY_NAME_SUFFIXES = [
  'Ширь', 'Скопление', 'Область', 'Зона', 'Сектор', 'Владение', 'Царство',
  'Убежище', 'Пустоши', 'Поля', 'Глубины', 'Высоты', 'Ядро', 'Край',
  'Рубеж', 'Предел', 'Завеса', 'Венец', 'Сердце', 'Узел'
];

const GALAXY_NAME_NUMBERS = [
  'Альфа', 'Бета', 'Гамма', 'Дельта', 'Эпсилон', 'Дзета', 'Эта', 'Тета',
  'Йота', 'Каппа', 'Лямбда', 'Мю', 'Ню', 'Кси', 'Омикрон', 'Пи', 'Ро',
  'Сигма', 'Тау', 'Ипсилон', 'Фи', 'Хи', 'Пси', 'Омега'
];

function generateGalaxyName(rng: () => number): string {
  const useNumber = rng() > 0.5;

  if (useNumber) {
    const number = GALAXY_NAME_NUMBERS[Math.floor(rng() * GALAXY_NAME_NUMBERS.length)];
    const suffix = GALAXY_NAME_SUFFIXES[Math.floor(rng() * GALAXY_NAME_SUFFIXES.length)];
    // «Узел Сигма», а не «Сигма Узел»: греческая буква в русском идёт после существительного.
    return `${suffix} ${number}`;
  } else {
    const prefix = GALAXY_NAME_PREFIXES[Math.floor(rng() * GALAXY_NAME_PREFIXES.length)];
    const suffix = GALAXY_NAME_SUFFIXES[Math.floor(rng() * GALAXY_NAME_SUFFIXES.length)];
    return agreeGalaxyName(`${prefix} ${suffix}`);
  }
}

// ============================================================================
// Resource Modifier Generation
// ============================================================================

const RESOURCE_GROUPS = {
  basic: ['ore', 'ice', 'carbon', 'steel'] as ResourceType[],
  energy: ['energy', 'natural_gas', 'oil', 'uranium', 'enriched_uranium'] as ResourceType[],
  metals: ['copper', 'chrome', 'titanium', 'chrome_alloy', 'titanium_alloy'] as ResourceType[],
  advanced: ['semiconductors', 'integrated_circuit', 'computer', 'battery'] as ResourceType[],
  space: ['rocket', 'spaceship', 'satellite', 'space_station'] as ResourceType[],
  exotic: ['dark_matter'] as ResourceType[],
};

/**
 * Одна-две группы ресурсов, каждый ресурс — плюс 20–70 % паспортных. Сколько из них дойдёт до базы, решает
 * убывающая отдача (core/systems/galaxyBonuses.ts), поэтому второй раз — за сложность — бонус не режется:
 * с пятидесятой галактики он уходил в минус. Штрафы больше не раздаются — см. там же.
 */
function generateResourceModifiers(rng: () => number): Partial<Record<ResourceType, number>> {
  const modifiers: Partial<Record<ResourceType, number>> = {};
  const groupKeys = Object.keys(RESOURCE_GROUPS) as (keyof typeof RESOURCE_GROUPS)[];
  const numGroups = Math.floor(rng() * 2) + 1;
  const selected = new Set<keyof typeof RESOURCE_GROUPS>();
  for (let i = 0; i < numGroups; i++) selected.add(groupKeys[Math.floor(rng() * groupKeys.length)]);
  for (const group of selected) {
    for (const resource of RESOURCE_GROUPS[group]) modifiers[resource] = 1.2 + rng() * 0.5;
  }
  return modifiers;
}

// ============================================================================
// Special Feature Generation
// ============================================================================

function rollSpecialFeature(rng: () => number, difficulty: number): SpecialGalaxyFeature {
  // Higher difficulty = higher chance of special features
  const featureChance = 0.3 + (difficulty * 0.05);
  
  if (rng() > featureChance) {
    return null;
  }
  
  const features: SpecialGalaxyFeature[] = ['black_hole', 'nebula', 'quasar', 'ruins'];
  const weights = [
    0.15, // black_hole (rare, dangerous)
    0.35, // nebula (common, balanced)
    0.20, // quasar (uncommon, energy bonus)
    0.30, // ruins (uncommon, artifact chance)
  ];
  
  const roll = rng();
  let sum = 0;
  for (let i = 0; i < features.length; i++) {
    sum += weights[i];
    if (roll <= sum) {
      return features[i];
    }
  }
  
  return null;
}

// ============================================================================
// Difficulty Calculation
// ============================================================================

function calculateDifficulty(galaxyNumber: number): number {
  // Difficulty grows exponentially
  // Galaxy 8: 1.8x
  // Galaxy 10: 2.2x
  // Galaxy 15: 3.5x
  // Galaxy 20: 5.0x
  return 1 + (galaxyNumber * 0.1) + Math.pow(galaxyNumber - 7, 1.3) * 0.02;
}

// ============================================================================
// Reward Generation
// ============================================================================

function generateRewards(
  rng: () => number,
  galaxyNumber: number,
  specialFeature: SpecialGalaxyFeature
): ProceduralGalaxy['rewards'] {
  const rewards: ProceduralGalaxy['rewards'] = {};
  
  // Вид бонуса, а не подпись: величину и текст даёт galaxyBonuses.ts — тот же, что применяет их.
  // Галактики прежних сейвов хранят строку «Общее производство +5%», её узнаёт он же.
  rewards.uniqueBonus = GALAXY_BONUS_KINDS[Math.floor(rng() * GALAXY_BONUS_KINDS.length)];
  
  // Artifact (based on special feature or chance)
  if (specialFeature === 'ruins' || (specialFeature !== null && rng() > 0.7)) {
    rewards.artifactId = `artifact_galaxy_${galaxyNumber}`;
  }
  
  return rewards;
}

// ============================================================================
// Main Generator Function
// ============================================================================

/**
 * Generates a procedural galaxy with deterministic seeded randomness
 * @param seed - Random seed for generation
 * @param galaxyNumber - Galaxy index (8, 9, 10...)
 * @returns Generated procedural galaxy
 */
export function generateGalaxy(seed: number, galaxyNumber: number): ProceduralGalaxy {
  // Create seeded random number generator
  const rng = seedrandom(`${seed}_${galaxyNumber}`);
  
  // Calculate difficulty (increases with galaxy number)
  const difficulty = calculateDifficulty(galaxyNumber);
  
  // Generate special feature
  const specialFeature = rollSpecialFeature(rng, difficulty);
  
  // Generate galaxy
  return {
    seed,
    galaxyNumber,
    generated: {
      name: generateGalaxyName(rng),
      resourceModifiers: generateResourceModifiers(rng),
      difficulty,
      specialFeature,
    },
    discovered: false,
    completed: false,
    rewards: generateRewards(rng, galaxyNumber, specialFeature),
  };
}

// ============================================================================
// Batch Generation
// ============================================================================

/**
 * Generates multiple procedural galaxies in sequence
 * @param seed - Base seed
 * @param startGalaxyNumber - Starting galaxy index
 * @param count - Number of galaxies to generate
 * @returns Array of generated galaxies
 */
export function generateGalaxies(
  seed: number,
  startGalaxyNumber: number,
  count: number
): ProceduralGalaxy[] {
  const galaxies: ProceduralGalaxy[] = [];
  
  for (let i = 0; i < count; i++) {
    galaxies.push(generateGalaxy(seed, startGalaxyNumber + i));
  }
  
  return galaxies;
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Get color/theme for a special feature
 */
export function getSpecialFeatureColor(feature: SpecialGalaxyFeature): string {
  /*
   * Свои цвета особенностей (раздел «Особенности галактик», core/tuning/colorParams.ts): их правит
   * администратор. Отдаём #rrggbb действующей правки — карта галактик дописывает к нему
   * hex-прозрачность (`color + '20'`).
   */
  const colors = UI_SET.galaxy_feature;
  switch (feature) {
    case 'black_hole':
      return colors.black_hole.get();
    case 'nebula':
      return colors.nebula.get();
    case 'quasar':
      return colors.quasar.get();
    case 'ruins':
      return colors.ruins.get();
    default:
      return colors.none.get();
  }
}

/**
 * Check if player meets requirements to discover a procedural galaxy
 */
export function canDiscoverProceduralGalaxy(ascensionCount: number): boolean {
  // Need at least 3 ascensions to unlock procedural galaxies
  return ascensionCount >= 3;
}

const COST_BASE = balanceNumber({
  key: 'galaxies.procedural.cost_base',
  group: 'Галактики',
  section: 'Процедурные: цена',
  label: 'Цена первой процедурной галактики',
  unit: '₡',
  default: 1_000_000,
  min: 0,
  max: 1e15,
  step: 100_000,
});

/*
 * Рост цены против убывающей отдачи (bigplan 73). Доход растёт вместе с забегами, поэтому цена держит
 * число галактик близким к логарифму дохода: вдесятеро богаче — на пять-шесть галактик дальше.
 */
const COST_GROWTH = balanceNumber({
  key: 'galaxies.procedural.cost_growth',
  group: 'Галактики',
  section: 'Процедурные: цена',
  label: 'Рост цены каждой следующей',
  hint: '1.5 — каждая в полтора раза дороже предыдущей',
  default: 1.5,
  min: 1,
  max: 10,
  step: 0.05,
});

/**
 * Get cost to discover the next procedural galaxy
 *
 * @param multiplier доля цены после скидки артефактов («Карта Звёзд»)
 */
export function getDiscoveryCost(galaxyNumber: number, multiplier = 1): number {
  return Math.floor(COST_BASE.get() * Math.pow(COST_GROWTH.get(), galaxyNumber - 8) * multiplier);
}
