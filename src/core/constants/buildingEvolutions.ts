/**
 * Building Evolution Definitions
 * Phase 4 из infinitely.md
 *
 * Эволюция зданий разблокируется после 2-го Ascension
 * При достижении уровня 20/40/60 здание можно эволюционировать
 * Каждая эволюция требует Quantum Points и Credits
 *
 * КЛЮЧ ТАБЛИЦЫ — ID ЗДАНИЯ ИЗ КАТАЛОГА (аудит 12.2026, п. 50). Раньше ключами были `solar_panel`,
 * `reactor`, `factory` — таких зданий нет, и эволюция не предлагалась ни одному: тест
 * buildingEvolutions.test.ts сверяет ключи с каталогом.
 *
 * ЗДЕСЬ ТОЛЬКО ТЕ, У КОГО МНОЖИТЕЛЬ РАБОТАЕТ. Его читают производство и энергобаланс, а
 * лаборатория, склад, турель и щит — нет: игрок отдал бы QP и миллионы кредитов ни за что.
 * Вернуть их можно, когда множитель научатся читать наука, вместимость и бой.
 */

import Decimal from 'break_eternity.js';
import type { BuildingType, BuildingEvolutionTier } from '../gameTypes';
import { balanceNumber } from '../tuning/balance';

/**
 * Определение эволюции для конкретного здания
 */
export interface BuildingEvolutionConfig {
  buildingType: BuildingType;
  tiers: BuildingEvolutionTier[];
}

/**
 * Все эволюции зданий
 */
export const BUILDING_EVOLUTIONS: Record<string, BuildingEvolutionConfig> = {
  // ==================== ENERGY BUILDINGS ====================
  solar_panel_mk1: {
    buildingType: 'solar_panel_mk1',
    tiers: [
      {
        level: 20,
        name: 'Orbital Solar Array',
        nameRu: 'Орбитальная Солнечная Батарея',
        multiplier: 2,
        description: 'Расширенные панели с улучшенным КПД',
        visualUpgrade: '☀️+',
        cost: { credits: new Decimal(5e5), quantum_points: new Decimal(50) },
      },
      {
        level: 40,
        name: 'Dyson Swarm Element',
        nameRu: 'Элемент Роя Дайсона',
        multiplier: 5,
        description: 'Часть сферы Дайсона, собирающая энергию звезды',
        visualUpgrade: '⭐',
        cost: { credits: new Decimal(5e7), quantum_points: new Decimal(500) },
      },
      {
        level: 60,
        name: 'Star Lifter',
        nameRu: 'Звездный Подъёмник',
        multiplier: 10,
        description: 'Извлекает энергию напрямую из ядра звезды',
        visualUpgrade: '✨',
        cost: { credits: new Decimal(5e10), quantum_points: new Decimal(5000) },
      },
    ],
  },

  nuclear_power_plant: {
    buildingType: 'nuclear_power_plant',
    tiers: [
      {
        level: 20,
        name: 'Fusion Reactor',
        nameRu: 'Термоядерный Реактор',
        multiplier: 2,
        description: 'Термоядерный синтез для чистой энергии',
        visualUpgrade: '⚛️+',
        cost: { credits: new Decimal(8e5), quantum_points: new Decimal(80) },
      },
      {
        level: 40,
        name: 'Antimatter Reactor',
        nameRu: 'Антиматериальный Реактор',
        multiplier: 5,
        description: 'Использует аннигиляцию материи и антиматерии',
        visualUpgrade: '💥',
        cost: { credits: new Decimal(8e7), quantum_points: new Decimal(800) },
      },
      {
        level: 60,
        name: 'Zero Point Reactor',
        nameRu: 'Реактор Нулевой Точки',
        multiplier: 10,
        description: 'Извлекает энергию из вакуума пространства-времени',
        visualUpgrade: '🌌',
        cost: { credits: new Decimal(8e10), quantum_points: new Decimal(8000) },
      },
    ],
  },

  // ==================== MINING BUILDINGS ====================
  miner_mk1: {
    buildingType: 'miner_mk1',
    tiers: [
      {
        level: 20,
        name: 'Deep Core Excavator',
        nameRu: 'Глубинный Экскаватор',
        multiplier: 2,
        description: 'Добывает руду из глубин планеты',
        visualUpgrade: '⛏️+',
        cost: { credits: new Decimal(6e5), quantum_points: new Decimal(60) },
      },
      {
        level: 40,
        name: 'Planetary Extractor',
        nameRu: 'Планетарный Экстрактор',
        multiplier: 5,
        description: 'Разбирает планеты на атомарном уровне',
        visualUpgrade: '🏗️',
        cost: { credits: new Decimal(6e7), quantum_points: new Decimal(600) },
      },
      {
        level: 60,
        name: 'Star Mining Station',
        nameRu: 'Звездная Добывающая Станция',
        multiplier: 10,
        description: 'Добывает тяжёлые элементы из звёзд',
        visualUpgrade: '💫',
        cost: { credits: new Decimal(6e10), quantum_points: new Decimal(6000) },
      },
    ],
  },

  copper_mine_mk1: {
    buildingType: 'copper_mine_mk1',
    tiers: [
      {
        level: 20,
        name: 'Automated Mining Complex',
        nameRu: 'Автоматизированный Комплекс',
        multiplier: 2,
        description: 'Полностью автоматизированная добыча',
        visualUpgrade: '🔶+',
        cost: { credits: new Decimal(5e5), quantum_points: new Decimal(50) },
      },
      {
        level: 40,
        name: 'Molecular Separator',
        nameRu: 'Молекулярный Сепаратор',
        multiplier: 5,
        description: 'Разделяет молекулы на чистую медь',
        visualUpgrade: '⚗️',
        cost: { credits: new Decimal(5e7), quantum_points: new Decimal(500) },
      },
      {
        level: 60,
        name: 'Transmutation Chamber',
        nameRu: 'Камера Трансмутации',
        multiplier: 10,
        description: 'Преобразует другие элементы в медь',
        visualUpgrade: '🔮',
        cost: { credits: new Decimal(5e10), quantum_points: new Decimal(5000) },
      },
    ],
  },

  // ==================== PRODUCTION BUILDINGS ====================
  steel_smelter_mk1: {
    buildingType: 'steel_smelter_mk1',
    tiers: [
      {
        level: 20,
        name: 'Mega Smelter',
        nameRu: 'Мега-Плавильня',
        multiplier: 2,
        description: 'Плавильня с дополнительными линиями',
        visualUpgrade: '🏭+',
        cost: { credits: new Decimal(7e5), quantum_points: new Decimal(70) },
      },
      {
        level: 40,
        name: 'Automated Foundry',
        nameRu: 'Автоматический Литейный Цех',
        multiplier: 5,
        description: 'Плавит сталь без участия людей',
        visualUpgrade: '🤖',
        cost: { credits: new Decimal(7e7), quantum_points: new Decimal(700) },
      },
      {
        level: 60,
        name: 'Molecular Assembler',
        nameRu: 'Молекулярный Ассемблер',
        multiplier: 10,
        description: 'Собирает сталь на молекулярном уровне',
        visualUpgrade: '⚙️',
        cost: { credits: new Decimal(7e10), quantum_points: new Decimal(7000) },
      },
    ],
  },

  // ==================== ADDITIONAL MINES ====================
  sand_quarry_mk1: {
    buildingType: 'sand_quarry_mk1',
    tiers: [
      {
        level: 20,
        name: 'Washing Plant',
        nameRu: 'Обогатительная Фабрика',
        multiplier: 2,
        description: 'Моет и сортирует песок без потерь',
        visualUpgrade: '💎+',
        cost: { credits: new Decimal(5.5e5), quantum_points: new Decimal(55) },
      },
      {
        level: 40,
        name: 'Crushing Complex',
        nameRu: 'Дробильный Комплекс',
        multiplier: 5,
        description: 'Перемалывает скалу в чистый песок',
        visualUpgrade: '🔷',
        cost: { credits: new Decimal(5.5e7), quantum_points: new Decimal(550) },
      },
      {
        level: 60,
        name: 'Dimensional Extractor',
        nameRu: 'Межпространственный Экстрактор',
        multiplier: 10,
        description: 'Извлекает песок из параллельных измерений',
        visualUpgrade: '✨',
        cost: { credits: new Decimal(5.5e10), quantum_points: new Decimal(5500) },
      },
    ],
  },

  titanium_mine_mk1: {
    buildingType: 'titanium_mine_mk1',
    tiers: [
      {
        level: 20,
        name: 'Asteroid Mining Rig',
        nameRu: 'Астероидная Платформа',
        multiplier: 2,
        description: 'Добывает титан из астероидов',
        visualUpgrade: '☄️+',
        cost: { credits: new Decimal(7.5e5), quantum_points: new Decimal(75) },
      },
      {
        level: 40,
        name: 'Stellar Forge',
        nameRu: 'Звёздная Кузница',
        multiplier: 5,
        description: 'Синтезирует титан в ядре звезды',
        visualUpgrade: '🌟',
        cost: { credits: new Decimal(7.5e7), quantum_points: new Decimal(750) },
      },
      {
        level: 60,
        name: 'Neutron Star Harvester',
        nameRu: 'Сборщик Нейтронных Звёзд',
        multiplier: 10,
        description: 'Извлекает сверхплотный титан',
        visualUpgrade: '🌌',
        cost: { credits: new Decimal(7.5e10), quantum_points: new Decimal(7500) },
      },
    ],
  },

  // ==================== ADVANCED PRODUCTION ====================
  oil_refinery_mk1: {
    buildingType: 'oil_refinery_mk1',
    tiers: [
      {
        level: 20,
        name: 'Advanced Refinery',
        nameRu: 'Продвинутый Завод',
        multiplier: 2,
        description: 'Улучшенная переработка с минимальными потерями',
        visualUpgrade: '⚗️+',
        cost: { credits: new Decimal(6.5e5), quantum_points: new Decimal(65) },
      },
      {
        level: 40,
        name: 'Molecular Converter',
        nameRu: 'Молекулярный Конвертор',
        multiplier: 5,
        description: 'Преобразует материалы на молекулярном уровне',
        visualUpgrade: '🧬',
        cost: { credits: new Decimal(6.5e7), quantum_points: new Decimal(650) },
      },
      {
        level: 60,
        name: 'Matter Replicator',
        nameRu: 'Репликатор Материи',
        multiplier: 10,
        description: 'Создаёт любые материалы из энергии',
        visualUpgrade: '⚛️',
        cost: { credits: new Decimal(6.5e10), quantum_points: new Decimal(6500) },
      },
    ],
  },
};

/*
 * Пороги уровней — общие для всех зданий и в редакторе игры. Было 100/250/500: даже с полем
 * складов потолок уровня — 66 у плавильни, 76 у майнера, 99 у солнечной панели, то есть до
 * второй ступени не доживал никто (аудит 12.2026, п. 50).
 */
const EVOLUTION_LEVELS = [20, 40, 60].map((level, i) =>
  balanceNumber({
    key: `evolution.level_${i + 1}`,
    group: 'Престиж',
    section: 'Эволюция зданий',
    label: `Уровень здания для ступени ${i + 1}`,
    default: level,
    int: true,
    min: 2,
    max: 1000,
    step: 1,
  }),
);

for (const { tiers } of Object.values(BUILDING_EVOLUTIONS)) {
  tiers.forEach((tier, i) => {
    const param = EVOLUTION_LEVELS[i];
    if (param) Object.defineProperty(tier, 'level', { enumerable: true, configurable: true, get: param.get });
  });
}

/**
 * Ступени для справки: уровень и множитель. Они общие для всех зданий (сторожит gameStore.evolution.test.ts),
 * поэтому хватает первого. Справка держала свои числа, и после снижения порогов до 20/40/60 обещала
 * 100/250/500 (bigplan 73).
 */
export const evolutionSteps = (): Array<{ level: number; multiplier: number }> =>
  Object.values(BUILDING_EVOLUTIONS)[0].tiers.map(({ level, multiplier }) => ({ level, multiplier }));

/**
 * Получить следующую доступную эволюцию для здания
 * @param buildingId - ID здания
 * @param evolutionLevel - текущий уровень эволюции (0, 1, 2...)
 */
export function getNextEvolution(buildingId: string, evolutionLevel: number): BuildingEvolutionTier | null {
  const evolution = BUILDING_EVOLUTIONS[buildingId];
  if (!evolution) return null;

  // Следующий тир эволюции = evolutionLevel
  return evolution.tiers[evolutionLevel] || null;
}

/**
 * Получить текущую эволюцию здания
 * @param buildingId - ID здания
 * @param evolutionLevel - текущий уровень эволюции (0, 1, 2...)
 */
export function getCurrentEvolution(buildingId: string, evolutionLevel: number): BuildingEvolutionTier | null {
  const evolution = BUILDING_EVOLUTIONS[buildingId];
  if (!evolution) return null;

  // Если evolutionLevel = 0, эволюции нет
  if (evolutionLevel === 0) return null;
  
  // Текущий тир = evolutionLevel - 1 (т.к. после эволюции уровень увеличивается)
  return evolution.tiers[evolutionLevel - 1] || null;
}

/**
 * Рассчитать общий множитель от эволюции
 * @param buildingId - ID здания
 * @param evolutionLevel - текущий уровень эволюции (0, 1, 2...)
 */
export function getEvolutionMultiplier(buildingId: string, evolutionLevel: number): number {
  const currentEvolution = getCurrentEvolution(buildingId, evolutionLevel);
  return currentEvolution ? currentEvolution.multiplier : 1;
}

/**
 * Проверить может ли здание эволюционировать
 */
export function canEvolve(buildingId: string, currentLevel: number, evolutionLevel: number): boolean {
  const evolution = BUILDING_EVOLUTIONS[buildingId];
  if (!evolution) return false;

  // Найти следующий тир эволюции
  const nextTier = evolution.tiers.find(tier => tier.level > currentLevel && evolutionLevel < evolution.tiers.indexOf(tier));
  
  return nextTier !== undefined && currentLevel >= nextTier.level;
}

/**
 * Получить прогресс до следующей эволюции
 */
export function getEvolutionProgress(buildingId: string, currentLevel: number): {
  current: number;
  next: number;
  progress: number;
} | null {
  const evolution = BUILDING_EVOLUTIONS[buildingId];
  if (!evolution) return null;

  // Найти текущую и следующую эволюцию
  const currentEvolution = getCurrentEvolution(buildingId, currentLevel);
  const currentTierIndex = currentEvolution 
    ? evolution.tiers.indexOf(currentEvolution) 
    : -1;

  const nextTier = evolution.tiers[currentTierIndex + 1];
  if (!nextTier) return null; // Уже максимальная эволюция

  const previousLevel = currentEvolution ? currentEvolution.level : 0;
  const progress = ((currentLevel - previousLevel) / (nextTier.level - previousLevel)) * 100;

  return {
    current: currentLevel,
    next: nextTier.level,
    progress: Math.min(progress, 100),
  };
}
