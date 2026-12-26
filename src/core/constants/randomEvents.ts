import type { PlayerStats, RandomEvent, RandomEventType } from '../gameTypes';
import { balanceNumber, tuneFields } from '../tuning/balance';
import { subscribeTuning } from '../tuning/tuning';

export interface EventConfig {
  type: RandomEventType;
  weight: number; // Вес для случайного выбора (чем больше, тем чаще)
  minInterval: number; // Минимальный интервал между событиями этого типа (мс)
  title: string;
  descriptionTemplate: string; // Шаблон описания
  icon: string;
  soundEffect?: string;
}

const EVENT_INTERVAL_MIN_SECONDS = balanceNumber({
  key: 'events.interval_min_seconds',
  group: 'События',
  section: 'Частота',
  label: 'Интервал между случайными событиями: от',
  hint: 'Политики и артефакты делят его на свой множитель частоты',
  unit: 'с',
  default: 5 * 60,
  // Чаще минуты события сыпались бы быстрее, чем игрок успевает их закрыть.
  min: 60,
  max: 7 * 24 * 3600,
  step: 30,
});
const EVENT_INTERVAL_MAX_SECONDS = balanceNumber({
  key: 'events.interval_max_seconds',
  group: 'События',
  section: 'Частота',
  label: 'Интервал между случайными событиями: до',
  unit: 'с',
  default: 15 * 60,
  min: 60,
  max: 7 * 24 * 3600,
  step: 30,
});

/*
 * Базовый интервал между событиями (5-15 минут), в миллисекундах.
 *
 * `let` с подпиской на правки, а не `const`: живая привязка ESM доносит правку
 * администратора до тика (он читает эти имена в момент назначения следующего события) без
 * переписывания потребителей, а замороженная при импорте копия её бы не увидела.
 */
export let BASE_EVENT_INTERVAL_MIN = EVENT_INTERVAL_MIN_SECONDS.get() * 1000; // 5 минут
export let BASE_EVENT_INTERVAL_MAX = EVENT_INTERVAL_MAX_SECONDS.get() * 1000; // 15 минут
subscribeTuning(() => {
  BASE_EVENT_INTERVAL_MIN = EVENT_INTERVAL_MIN_SECONDS.get() * 1000;
  BASE_EVENT_INTERVAL_MAX = EVENT_INTERVAL_MAX_SECONDS.get() * 1000;
});

/**
 * Порог «редкости» по весу. Отдельного поля rarity у событий нет, а вес — единственная
 * величина, которая отражает частоту, поэтому редкими считаем события с весом не больше этого.
 * Нужно для достижения «Везунчик» (bigplan.md, пункт 11): раньше оно не могло выполниться,
 * потому что игра не отличала редкое событие от обычного.
 */
export const RARE_EVENT_MAX_WEIGHT = 5;

// Конфигурация всех типов событий
export const EVENT_CONFIGS: Record<RandomEventType, EventConfig> = {
  meteor_shower: {
    // Повреждений зданиям событие не наносит — и не обещает (аудит 12.2026, п. 189).
    type: 'meteor_shower',
    weight: 20,
    minInterval: 10 * 60 * 1000, // 10 минут
    title: '☄️ Метеоритный дождь',
    descriptionTemplate: 'Рой метеоритов прошёл рядом с базой. Из обломков собрано {oreGain} руды и {carbonGain} углерода.',
    icon: '☄️',
    soundEffect: 'meteor_impact',
  },
  
  scientific_breakthrough: {
    type: 'scientific_breakthrough',
    weight: 15,
    minInterval: 20 * 60 * 1000, // 20 минут
    title: '🔬 Научный прорыв',
    descriptionTemplate: 'Ваши исследователи совершили важное открытие! Вы получили {rpGain}.',
    icon: '🔬',
    soundEffect: 'breakthrough',
  },
  
  pirate_raid: {
    type: 'pirate_raid',
    weight: 10,
    minInterval: 15 * 60 * 1000, // 15 минут
    title: '🏴‍☠️ Пиратский рейд',
    // Не «атаковали базу»: рейд идёт мимо обороны, и рядом с «Выдержит без потерь» выглядел ошибкой прогноза (bigplan 77).
    descriptionTemplate: 'Пираты перехватили груз на пути к базе: {resourcesLost}. {defense}',
    icon: '🏴‍☠️',
    soundEffect: 'alarm',
  },
  
  cosmic_anomaly: {
    type: 'cosmic_anomaly',
    weight: 8,
    minInterval: 30 * 60 * 1000, // 30 минут
    title: '🌌 Космическая аномалия',
    descriptionTemplate: 'Обнаружена пространственная аномалия! {outcome}',
    icon: '🌌',
    soundEffect: 'anomaly',
  },
  
  chain_reaction: {
    type: 'chain_reaction',
    weight: 5, // Редкое
    minInterval: 25 * 60 * 1000, // 25 минут
    title: '💥 Цепная реакция',
    descriptionTemplate: 'Перегрузка реактора вызвала цепную реакцию! Потеряно {energyLoss} энергии.',
    icon: '💥',
    soundEffect: 'explosion',
  },
  
  synergy_discovery: {
    type: 'synergy_discovery',
    weight: 5, // Редкое
    minInterval: 40 * 60 * 1000, // 40 минут
    title: '✨ Синергетическое открытие',
    descriptionTemplate: 'Ваши системы обнаружили синергию между технологиями! Открыта случайная технология.',
    icon: '✨',
    soundEffect: 'discovery',
  },
  
  power_surge: {
    type: 'power_surge',
    weight: 12,
    minInterval: 15 * 60 * 1000, // 15 минут
    title: '⚡ Скачок энергии',
    descriptionTemplate: 'Солнечная активность повысилась! Получено: {resources}.',
    icon: '⚡',
    soundEffect: 'power_up',
  },
  
  power_outage: {
    type: 'power_outage',
    weight: 8,
    minInterval: 20 * 60 * 1000, // 20 минут
    title: '🔌 Перегрузка сети',
    descriptionTemplate: 'Перегрузка энергосети! Потеряно {energyLoss} энергии.',
    icon: '🔌',
    soundEffect: 'power_down',
  },
  
  resource_cache: {
    type: 'resource_cache',
    weight: 18,
    minInterval: 12 * 60 * 1000, // 12 минут
    title: '📦 Тайник с ресурсами',
    descriptionTemplate: 'Обнаружен заброшенный груз! Получено: {resources}.',
    icon: '📦',
    soundEffect: 'treasure',
  },
  
  solar_flare: {
    type: 'solar_flare',
    weight: 10,
    minInterval: 18 * 60 * 1000, // 18 минут
    title: '🌟 Солнечная вспышка',
    descriptionTemplate: 'Мощная вспышка на ближайшей звезде! Электроника повреждена. Потеряно: {resourcesLost}.',
    icon: '🌟',
    soundEffect: 'flare',
  },
};

/*
 * Вес и собственный интервал каждого события — параметры (группа «События», подгруппа —
 * событие). Вес решает и «редкость» (isRareEvent): событие с весом не больше порога считается
 * редким для достижения «Везунчик».
 */
for (const config of Object.values(EVENT_CONFIGS)) {
  tuneFields(config, {
    prefix: `events.${config.type}`,
    group: 'События',
    section: config.title,
    fields: {
      weight: { label: 'Вес при выборе события', hint: 'Относительная частота среди всех событий', min: 0, max: 1000, step: 1 },
      minInterval: {
        label: 'Не чаще, чем раз в',
        hint: 'Миллисекунды: 600000 — 10 минут',
        unit: 'мс',
        min: 0,
        max: 7 * 24 * 3600 * 1000,
        step: 60000,
      },
    },
  });
}

/**
 * Подарок не меньше стольких минут выпуска базы (bigplan 80). Он был одним и тем же — 30–300 единиц — и у новичка, и у
 * развитой базы, а потери считаются долей запаса: рейд уносил тысячи руды, а тайник возвращал сотню.
 */
export const EVENT_GIFT_MINUTES = balanceNumber({
  key: 'events.gift_minutes',
  group: 'События',
  section: 'Подарки',
  label: 'Подарок события — не меньше стольких минут выпуска базы',
  hint: 'Ресурсы, энергия и очки исследований. 0 — подарки одинаковы у любой базы',
  unit: 'мин',
  default: 2,
  min: 0,
  max: 120,
  step: 0.5,
});

// Эффекты событий по типам
export const EVENT_EFFECTS = {
  // Метеоритный дождь: урон + ресурсы
  meteor_shower: {
    damageBuildings: { min: 2, max: 5 }, // Сколько зданий повреждается
    damagePercent: 15, // Процент урона (для будущей системы HP)
    oreGain: { min: 50, max: 200 },
    carbonGain: { min: 30, max: 150 },
  },
  
  // Научный прорыв: бонус RP
  scientific_breakthrough: {
    rpMultiplier: { min: 1.5, max: 3.0 }, // От текущего производства RP
    baserpGain: { min: 100, max: 500 }, // Минимум RP
  },
  
  // Пиратский рейд: атака платформы
  pirate_raid: {
    targetRandomPlatform: true,
    enemyCount: { min: 3, max: 8 },
  },
  
  // Космическая аномалия: случайный эффект
  cosmic_anomaly: {
    effects: [
      { type: 'resource_bonus', weight: 30 },
      { type: 'resource_loss', weight: 20 },
      { type: 'production_boost', weight: 25 },
      { type: 'rp_bonus', weight: 25 },
    ],
  },
  
  // Цепная реакция: повреждение соседних зданий
  chain_reaction: {
    damageRadius: 2, // Радиус в клетках
    damagePercent: 25,
  },
  
  // Синергетическое открытие: разблокировка случайной технологии
  synergy_discovery: {
    unlockRandomTech: true,
  },
  
  // Скачок энергии: временный бонус производства
  power_surge: {
    productionMultiplier: 1.5,
    duration: 60 * 1000, // 60 секунд
  },
  
  // Перегрузка сети: временное отключение производства
  power_outage: {
    productionMultiplier: 0, // Остановка производства
    duration: 30 * 1000, // 30 секунд
    energyLoss: { min: 1000, max: 5000 },
  },
  
  // Тайник с ресурсами
  resource_cache: {
    resourceTypes: ['ore', 'copper', 'steel', 'titanium', 'carbon', 'uranium'],
    amountMultiplier: { min: 50, max: 300 }, // Штук; у развитой базы — больше, см. EVENT_GIFT_MINUTES
  },
  
  // Солнечная вспышка: потеря ресурсов
  solar_flare: {
    resourceLossPercent: { min: 5, max: 15 }, // Процент от текущих запасов
    affectedResources: ['semiconductors', 'computer', 'display'],
  },
};

/**
 * Редкое ли это событие. Опирается на вес из EVENT_CONFIGS — единственную величину,
 * описывающую частоту (см. RARE_EVENT_MAX_WEIGHT).
 */
export function isRareEvent(type: RandomEventType): boolean {
  const config = EVENT_CONFIGS[type];
  return !!config && config.weight <= RARE_EVENT_MAX_WEIGHT;
}

/**
 * Счётчики «Везунчика» и «Выжившего» после события (аудит 12.2026, п. 74).
 *
 * Считались они только в resolveEvent, а события давно применяет сам шаг игры — действие никто не
 * зовёт, и оба достижения были недостижимы. Награда — это положительный эффект; редкое событие с
 * одним уроном в счёт не идёт. Нечего прибавить — возвращается та же ссылка.
 */
export function countEvent(stats: PlayerStats, event: Pick<RandomEvent, 'type' | 'effects'>): PlayerStats {
  const { effects } = event;
  const rewarded =
    isRareEvent(event.type) &&
    !!(effects?.resourceGain || effects?.researchPointsGain || effects?.productionMultiplier || effects?.unlockRandomTechnology);
  const survived = event.type === 'chain_reaction';
  if (!rewarded && !survived) return stats;
  return {
    ...stats,
    rareEventRewards: stats.rareEventRewards + (rewarded ? 1 : 0),
    chainReactionsSurvived: stats.chainReactionsSurvived + (survived ? 1 : 0),
  };
}
