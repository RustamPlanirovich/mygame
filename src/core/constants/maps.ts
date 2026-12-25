/**
 * Определения карт (Фаза 4)
 *
 * Сетка у всех карт гексовая (bigplan 50): поля `gridType` больше нет, геометрия одна на игру —
 * см. шапку core/math/hexGeometry.ts.
 */

import type { MapDefinition, MapDifficulty } from '../gameTypes.maps';
import { resourceName, tuneFields } from '../tuning/balance';

/**
 * Все доступные карты в игре
 */
export const MAP_DEFINITIONS: MapDefinition[] = [
  // ═══════════════════════════════════════════════════════════════
  // 🛰️ МЕСТО КРУШЕНИЯ — стартовая планета новой партии (Scens/18, §0)
  // ═══════════════════════════════════════════════════════════════
  /*
   * Новая партия начиналась на «Тренировочной площадке» — а она `peaceful`: волн там не
   * бывает. При этом первая глава сценария строится на четырёх системах, и оборона — одна из
   * них: шаг «сигнатуры на подходе», реплика ИКАРа за 30 секунд до волны, поручение «первая
   * кровь» — всё это на стартовой карте не случалось никогда. Здесь та же стартовая раскладка
   * (18×18, жилы из STARTER_MAP_DEPOSITS, поле генерируется до выбора карты), но без мирного
   * модификатора и без учебных бонусов. Тренировочная площадка остаётся в каталоге как
   * песочница для тех, кто выберет её сам.
   */
  {
    id: 'map_crash_site',
    name: 'Место крушения',
    emoji: '🛰️',
    description: 'Планета, на которую упал корабль. Руда, лёд и углерод под ногами; редких металлов нет. Сигнатуры на орбите есть.',
    size: 'medium',
    difficulty: 'normal',
    modifiers: [],
    gridDimensions: { width: 18, height: 18 },
    startingResources: {
      energy: 50,
    },
    startingCredits: 1000,
    availableDeposits: ['ore', 'ice', 'carbon', 'sand', 'natural_gas', 'oil', 'copper'],
    depositDensity: 0.14,
    unlockRequirement: { type: 'none' },
    theme: {
      name: 'Пески крушения',
      backgroundColor: '#1e1f28',
      tileColors: {
        empty: '#3a3424',
        deposit: '#6a5a34',
        building: '#4a4a5a',
        base: '#5a8a5a',
      },
      ambientParticles: 'none',
      borderColor: '#8a7a4a',
    },
    bonuses: [],
  },

  // ═══════════════════════════════════════════════════════════════
  // 🏕️ ТРЕНИРОВОЧНАЯ ПЛОЩАДКА - Учебная песочница
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'map_training_ground',
    name: 'Тренировочная Площадка',
    emoji: '🏕️',
    description: 'Идеальное место для обучения. Богатые жилы, нет врагов, стройка дешевле.',
    size: 'tiny',
    difficulty: 'easy',
    modifiers: ['peaceful', 'rich_deposits'],
    gridDimensions: { width: 8, height: 8 },
    startingResources: {
      energy: 500,
      ore: 200,
      ice: 100,
      carbon: 50,
    },
    startingCredits: 1000,
    availableDeposits: ['ore', 'ice', 'carbon', 'copper'],
    depositDensity: 0.25,
    unlockRequirement: { type: 'none' },
    theme: {
      name: 'Учебная база',
      backgroundColor: '#1a2a1a',
      tileColors: {
        empty: '#2a3a2a',
        deposit: '#4a6a3a',
        building: '#3a5a4a',
        base: '#5a8a5a',
      },
      ambientParticles: 'none',
      borderColor: '#4a8a4a',
    },
    bonuses: [
      { type: 'production', modifier: 1.2 },
      { type: 'building_cost', modifier: 0.8 },
    ],
  },

  // ═══════════════════════════════════════════════════════════════
  // 🌑 БЕСПЛОДНАЯ ЛУНА - Первый вызов
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'map_barren_moon',
    name: 'Бесплодная Луна',
    emoji: '🌑',
    description: 'Суровый мир с минимумом ресурсов. Жилы бедные, зато исследования идут быстрее.',
    size: 'small',
    difficulty: 'normal',
    modifiers: ['poor_deposits'],
    gridDimensions: { width: 12, height: 12 },
    startingResources: {
      energy: 350,
      ore: 150,
    },
    startingCredits: 300,
    availableDeposits: ['ore', 'sand', 'titanium'],
    depositDensity: 0.12,
    unlockRequirement: { type: 'playtime', playtimeHours: 1 },
    theme: {
      name: 'Лунная пустошь',
      backgroundColor: '#1a1a1f',
      tileColors: {
        empty: '#2a2a2f',
        deposit: '#4a4a5f',
        building: '#3a3a4f',
        base: '#5a5a7f',
      },
      ambientParticles: 'dust',
      borderColor: '#3a3a4a',
    },
    bonuses: [
      { type: 'research', modifier: 1.15 },
    ],
  },

  // ═══════════════════════════════════════════════════════════════
  // 💎 КРИСТАЛЬНЫЕ ПЕЩЕРЫ - Полупроводниковый рай
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'map_crystal_caves',
    name: 'Кристальные Пещеры',
    emoji: '💎',
    description: 'Подземный мир, богатый кристаллами и редкими минералами.',
    size: 'medium',
    difficulty: 'normal',
    modifiers: ['rich_deposits'],
    gridDimensions: { width: 16, height: 16 },
    startingResources: {
      energy: 300,
      ore: 150,
      sand: 200,
    },
    startingCredits: 500,
    availableDeposits: ['sand', 'copper', 'chrome', 'titanium'],
    depositDensity: 0.22,
    unlockRequirement: { type: 'technology', technologyId: 'semiconductors' },
    theme: {
      name: 'Кристальные глубины',
      backgroundColor: '#1a1a2a',
      tileColors: {
        empty: '#2a2a4a',
        deposit: '#5a4a8a',
        building: '#4a3a6a',
        base: '#7a5aaa',
      },
      ambientParticles: 'sparkles',
      borderColor: '#6a4a9a',
    },
    bonuses: [
      { type: 'production', resource: 'semiconductors', modifier: 2.0 },
      { type: 'production', resource: 'copper', modifier: 1.5 },
    ],
  },

  // ═══════════════════════════════════════════════════════════════
  // 🌋 ВУЛКАНИЧЕСКИЙ МИР - Огненный вызов
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'map_volcanic_world',
    name: 'Вулканический Мир',
    emoji: '🌋',
    description: 'Мир расплавленной лавы. Тепло недр поднимает выработку станций, уран добывается быстрее.',
    size: 'medium',
    difficulty: 'hard',
    modifiers: [],
    gridDimensions: { width: 16, height: 16 },
    startingResources: {
      energy: 1000,
      ore: 100,
    },
    startingCredits: 400,
    availableDeposits: ['ore', 'uranium', 'chrome', 'titanium'],
    depositDensity: 0.18,
    unlockRequirement: { type: 'technology', technologyId: 'nuclear_physics' },
    theme: {
      name: 'Вулканические земли',
      backgroundColor: '#2a1a1a',
      tileColors: {
        empty: '#3a2a2a',
        deposit: '#8a4a2a',
        building: '#5a3a2a',
        base: '#aa5a3a',
        blocked: '#1a0a0a',
      },
      ambientParticles: 'ash',
      borderColor: '#aa4a2a',
    },
    bonuses: [
      { type: 'energy', modifier: 1.5 },
      { type: 'production', resource: 'uranium', modifier: 1.3 },
    ],
  },

  // ═══════════════════════════════════════════════════════════════
  // 🧊 ЛЕДЯНОЙ ГИГАНТ - Морозный вызов
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'map_ice_giant',
    name: 'Ледяной Гигант',
    emoji: '🧊',
    description: 'Замёрзшая луна: жилы богатые, а лёд добывается в разы быстрее обычного.',
    size: 'large',
    difficulty: 'hard',
    modifiers: ['rich_deposits'],
    gridDimensions: { width: 20, height: 20 },
    startingResources: {
      energy: 400,
      ore: 100,
      ice: 500,
    },
    startingCredits: 350,
    availableDeposits: ['ice', 'natural_gas', 'carbon'],
    depositDensity: 0.28,
    unlockRequirement: { type: 'technology', technologyId: 'first_colony' },
    theme: {
      name: 'Ледяные пустоши',
      backgroundColor: '#1a2a3a',
      tileColors: {
        empty: '#2a3a5a',
        deposit: '#5a7aaa',
        building: '#3a5a7a',
        base: '#7a9aca',
      },
      ambientParticles: 'snow',
      borderColor: '#5a8aba',
    },
    bonuses: [
      { type: 'production', resource: 'ice', modifier: 3.0 },
    ],
  },

  // ═══════════════════════════════════════════════════════════════
  // ☠️ ТОКСИЧНЫЕ БОЛОТА - Экстремальный вызов
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'map_toxic_swamp',
    name: 'Токсичные Болота',
    emoji: '☠️',
    description: 'Ядовитые топи без руды и металлов. Химикаты и нефть здесь идут быстрее.',
    size: 'medium',
    difficulty: 'extreme',
    modifiers: [],
    gridDimensions: { width: 16, height: 16 },
    startingResources: {
      energy: 350,
      ore: 150,
      chemicals: 100,
    },
    startingCredits: 500,
    availableDeposits: ['chemicals', 'oil', 'natural_gas'],
    depositDensity: 0.2,
    unlockRequirement: { type: 'ascension', ascensionLevel: 1 },
    theme: {
      name: 'Ядовитые топи',
      backgroundColor: '#1a2a1a',
      tileColors: {
        empty: '#2a4a2a',
        deposit: '#4a6a2a',
        building: '#3a5a2a',
        base: '#5a8a3a',
        blocked: '#1a1a0a',
      },
      ambientParticles: 'toxic',
      borderColor: '#4a8a2a',
    },
    bonuses: [
      { type: 'production', resource: 'chemicals', modifier: 2.0 },
      { type: 'production', resource: 'oil', modifier: 1.5 },
    ],
  },

  // ═══════════════════════════════════════════════════════════════
  // 🪨 АСТЕРОИДНЫЙ ПОЯС - Космический архипелаг
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'map_asteroid_belt',
    name: 'Астероидный Пояс',
    emoji: '🪨',
    description: 'Россыпь астероидов: редкие жилы, зато титан и хром добываются быстрее.',
    size: 'huge',
    difficulty: 'hard',
    modifiers: [],
    gridDimensions: { width: 24, height: 24 },
    startingResources: {
      energy: 500,
      ore: 300,
      titanium: 200,
    },
    startingCredits: 200,
    availableDeposits: ['ore', 'chrome', 'titanium', 'uranium'],
    depositDensity: 0.15,
    unlockRequirement: { type: 'technology', technologyId: 'spaceships' },
    theme: {
      name: 'Космический пояс',
      backgroundColor: '#0a0a1a',
      tileColors: {
        empty: '#1a1a2a',
        deposit: '#4a4a6a',
        building: '#2a2a4a',
        base: '#5a5a8a',
        blocked: '#000005',
      },
      ambientParticles: 'dust',
      borderColor: '#3a3a5a',
    },
    bonuses: [
      { type: 'production', resource: 'titanium', modifier: 1.5 },
      { type: 'production', resource: 'chrome', modifier: 1.5 },
    ],
  },

  // ═══════════════════════════════════════════════════════════════
  // 🏛️ ДРЕВНИЕ РУИНЫ - Высший вызов
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'map_ancient_ruins',
    name: 'Древние Руины',
    emoji: '🏛️',
    description: 'Остатки древней цивилизации. Жилы редкие, но встречается тёмная материя, а исследования идут быстрее.',
    size: 'large',
    difficulty: 'nightmare',
    modifiers: [],
    gridDimensions: { width: 20, height: 20 },
    startingResources: {
      energy: 250,
      ore: 100,
    },
    startingCredits: 100,
    availableDeposits: ['ore', 'ice', 'carbon', 'uranium', 'chrome', 'titanium', 'dark_matter'],
    depositDensity: 0.1,
    unlockRequirement: { type: 'ascension', ascensionLevel: 3 },
    theme: {
      name: 'Забытые руины',
      backgroundColor: '#1a1a15',
      tileColors: {
        empty: '#2a2a20',
        deposit: '#5a5a40',
        building: '#3a3a30',
        base: '#7a7a50',
      },
      ambientParticles: 'sparkles',
      borderColor: '#6a6a40',
    },
    bonuses: [
      { type: 'research', modifier: 1.5 },
    ],
  },

  // ═══════════════════════════════════════════════════════════════
  // 🎨 ТВОРЧЕСКИЙ РЕЖИМ - Песочница без ограничений
  // ═══════════════════════════════════════════════════════════════
  {
    id: 'map_creative',
    name: 'Творческий Режим',
    emoji: '🎨',
    description: 'Песочница для экспериментов: стройка почти бесплатна, производство ускорено, врагов нет.',
    size: 'huge',
    difficulty: 'easy',
    modifiers: ['peaceful', 'rich_deposits'],
    gridDimensions: { width: 200, height: 200 },
    startingResources: {
      energy: 1000000,
      ore: 100000,
      ice: 100000,
      carbon: 100000,
      copper: 100000,
      sand: 100000,
      titanium: 50000,
      chrome: 50000,
      uranium: 25000,
      oil: 50000,
    },
    startingCredits: 1000000,
    availableDeposits: ['ore', 'ice', 'carbon', 'copper', 'sand', 'titanium', 'chrome', 'uranium', 'oil'],
    depositDensity: 0.35,
    unlockRequirement: { type: 'none' },
    theme: {
      name: 'Творческая мастерская',
      backgroundColor: '#1a1a2a',
      tileColors: {
        empty: '#2a2a3a',
        deposit: '#5a5a7a',
        building: '#4a4a6a',
        base: '#7a7aaa',
      },
      ambientParticles: 'sparkles',
      borderColor: '#6a6a9a',
    },
    bonuses: [
      { type: 'production', modifier: 10.0 },
      { type: 'research', modifier: 10.0 },
      { type: 'building_cost', modifier: 0.01 },
      { type: 'energy', modifier: 10.0 },
    ],
  },
];

/*
 * Бонусы планет — параметры редактора (группа «Планеты»). Подпись на карточке строится из этого же
 * числа (describeMapBonus), поэтому правка не разведёт обещание с делом. Снизу не ноль — по той же
 * причине, что у политик: нулевой множитель останавливал бы базу целиком.
 */
const BONUS_LABEL = {
  production: 'Производство',
  research: 'Скорость исследований',
  building_cost: 'Цена зданий на этой планете',
  energy: 'Выработка энергии',
} as const;
for (const map of MAP_DEFINITIONS) {
  for (const bonus of map.bonuses ?? []) {
    tuneFields(bonus, {
      prefix: ['maps', map.id, bonus.type, bonus.resource].filter(Boolean).join('.'),
      group: 'Планеты',
      section: map.name,
      fields: {
        modifier: {
          label: bonus.resource ? `Выпуск: ${resourceName(bonus.resource)}` : BONUS_LABEL[bonus.type],
          hint: '1 — без бонуса, 1.5 — в полтора раза больше',
          min: 0.01,
          max: 100,
          step: 0.05,
        },
      },
    });
  }
}

/**
 * ПЕСОЧНИЦА (аудит 12.2026, п. 68): забег на «Творческом режиме» не приносит QP и рейтинга —
 * решение владельца. С выпуском ×10 и почти бесплатной стройкой любой счёт, который забег выносит
 * наружу, обесценился бы.
 *
 * Признак — сама карта, отдельного флага в сейве нет: сменить планету, не начав забег заново,
 * нельзя (это делают только престиж и вознесение; `startMap` доступен лишь в панели разработчика).
 */
export const SANDBOX_MAP_ID = 'map_creative';
export const isSandboxMap = (mapId: string | null | undefined): boolean => mapId === SANDBOX_MAP_ID;

/** Что песочница не засчитывает — одна фраза на карточку карты, экран престижа и справку. */
export const SANDBOX_RULES =
  'Песочница: Quantum Points, шаги главы и достижения здесь не засчитываются. Нельзя вознестись, открыть процедурную галактику и внести ресурсы в сейф общей биржи или в повторяемые исследования. Усиления гильдии не действуют.';
export const SANDBOX_DEPOSIT_REFUSED =
  'На «Творческом режиме» внести ресурсы в сейф биржи нельзя: их добыча здесь ускорена. Забрать своё из сейфа можно.';

/**
 * Получить определение карты по ID
 */
export function getMapDefinition(mapId: string): MapDefinition | undefined {
  return MAP_DEFINITIONS.find(m => m.id === mapId);
}

/** Прогресс игрока в терминах требований к разблокировке карт. */
export interface MapUnlockProgress {
  unlockedTechnologies: Set<string>;
  ascensionLevel: number;
  playtimeHours: number;
  /** Карты, открытые событием или прошлым забегом на них (`maps.unlockedMaps`). */
  openedMaps: readonly string[];
}

/**
 * Выполнено ли требование карты.
 *
 * ЕДИНСТВЕННЫЙ ИСТОЧНИК ПРАВДЫ. Раньше правило жило только здесь и работало на экране выбора
 * карты, а startMap в сторе проверял ДРУГОЕ — массив maps.unlockedMaps. Массив же пополнялся
 * ровно в одном месте (completeMap), которое ниоткуда не вызывается. Поэтому «доступную» карту
 * можно было выбрать, а запустить нельзя: startMap молча возвращал состояние без изменений.
 * Все четыре тогдашние гексагональные карты были закрыты требованиями (технологии и
 * вознесение) — из-за этого гексагональная сетка была недостижима в игре в принципе.
 *
 * Планета, где игрок уже был, открыта всегда (bigplan 73). Стор это знал и пускал, а экран выбора смотрел
 * только на требование: технологии сбрасывает каждый престиж, и вчерашняя планета значилась «заблокированной».
 */
export function isMapUnlocked(map: MapDefinition, progress: MapUnlockProgress): boolean {
  if (progress.openedMaps.includes(map.id)) return true;
  const req = map.unlockRequirement;
  switch (req.type) {
    case 'none':
      return true;
    case 'technology':
      return req.technologyId ? progress.unlockedTechnologies.has(req.technologyId) : true;
    case 'ascension':
      return progress.ascensionLevel >= (req.ascensionLevel ?? 0);
    case 'playtime':
      return progress.playtimeHours >= (req.playtimeHours ?? 0);
    default:
      return false;
  }
}

/**
 * Получить список разблокированных карт
 */
export function getUnlockedMaps(progress: MapUnlockProgress): MapDefinition[] {
  return MAP_DEFINITIONS.filter((map) => isMapUnlocked(map, progress));
}

/**
 * Получить карты по сложности
 */
export function getMapsByDifficulty(difficulty: string): MapDefinition[] {
  return MAP_DEFINITIONS.filter(m => m.difficulty === difficulty);
}

// ============================================================================
// ПРОХОЖДЕНИЕ КАРТЫ
// ============================================================================

/*
 * ЧТО ЗНАЧИТ «ПРОЙТИ КАРТУ» (bigplan.md, замечание к итерации 11).
 *
 * Раньше этого понятия не существовало: `completeMap` был написан, но не вызывался
 * ниоткуда, `mapProgress` не рос, а `unlockedMaps` навсегда оставался стартовой парой.
 *
 * Критерий — РАЗВЁРНУТАЯ БАЗА, то есть число построенных зданий на карте. Почему именно
 * он, а не «победить босса» или «накопить X ресурса»:
 *   - его видно прямо в состоянии (`grid.tiles`), не нужен ни один новый счётчик, который
 *     мог бы разойтись с реальностью;
 *   - он не зависит от боя: мирные карты проходимы так же, как враждебные;
 *   - он растёт монотонно и не «отваливается» от сноса одного здания задним числом —
 *     прохождение засчитывается один раз и навсегда.
 *
 * Игра бесконечная, поэтому прохождение НЕ заканчивает партию: оно отмечает веху и
 * открывает следующую карту, а игрок продолжает строить здесь же.
 */
export const MAP_COMPLETION_BUILDINGS: Record<MapDifficulty, number> = {
  easy: 15,
  normal: 25,
  hard: 40,
  extreme: 60,
  nightmare: 80,
};

/** Сколько зданий нужно построить, чтобы карта считалась пройденной. */
export function mapCompletionGoal(map: MapDefinition | undefined | null): number {
  if (!map) return Number.POSITIVE_INFINITY;
  return MAP_COMPLETION_BUILDINGS[map.difficulty] ?? MAP_COMPLETION_BUILDINGS.normal;
}

/**
 * Порядок карт для разблокировки «следующей».
 *
 * Берётся из самого каталога, а не из отдельного списка id: раньше такой список был
 * захардкожен внутри `completeMap`, и новая карта в каталоге в него не попадала —
 * то есть цепочка молча обрывалась.
 */
export function nextMapAfter(mapId: string): string | null {
  const index = MAP_DEFINITIONS.findIndex((m) => m.id === mapId);
  if (index === -1) return null;
  return MAP_DEFINITIONS[index + 1]?.id ?? null;
}

// Экспорт ID карт для типизации
export const MAP_IDS = MAP_DEFINITIONS.map(m => m.id);
export type MapId = typeof MAP_IDS[number];
