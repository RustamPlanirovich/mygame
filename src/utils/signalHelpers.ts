/**
 * Signal Interception Helpers
 * 
 * Логика для системы "Перехват Сигналов" (Active Play Bonuses)
 * Аналог Golden Cookie из Cookie Clicker
 */

import Decimal from 'break_eternity.js';
import { UI_COLOR, UI_EXTRA, UI_SET } from '../core/tuning/colorParams';
import type { ColorParam } from '../core/tuning/tuning';
import { tuneFields } from '../core/tuning/balance';
import { CHAPTERS } from '../core/constants/chapters';
import { formatRemaining } from '../core/systems/jobs';
import { plural } from '../core/i18n/plural';
import { wholeNumber } from '../core/i18n/rewardLabel';
import { resourceLabel } from '../core/i18n/label';
import { MARKET_BASE_PRICES_BY_RESOURCE } from '../core/constants/market';
import type { 
  SignalType, 
  ActiveSignal, 
  SignalReward, 
  SignalInterceptionState,
  ActiveBoost,
  ResourceType 
} from '../core/gameTypes';

// ============================================================================
// Constants
// ============================================================================

export const SIGNAL_CONFIG = {
  BASE_FREQUENCY_MIN: 2 * 60 * 1000,        // 2 минуты минимум
  BASE_FREQUENCY_MAX: 5 * 60 * 1000,        // 5 минут максимум
  SIGNAL_DURATION: 30 * 1000,               // 30 секунд на клик: за 15 его не успевали заметить (bigplan 78)
  PRODUCTION_BOOST_MULTIPLIER: 7,           // x7 производство
  PRODUCTION_BOOST_DURATION: 30 * 1000,     // 30 секунд
  TIME_WARP_MULTIPLIER: 2,                  // x2 скорость
  TIME_WARP_DURATION: 60 * 1000,            // 60 секунд
  ENERGY_SURGE_DURATION: 60 * 1000,         // 60 секунд энергия бесплатна
  GOLDEN_COMET_CHANCE: 0.05,                // 5% шанс золотой кометы
  // Награды последней главы; раньше неё — доля, см. signalChapterShare.
  COMET_CREDITS: 100_000,
  COMET_RESEARCH: 100,
  COMET_DARK_MATTER: 10,
  FIND_CREDITS: 10_000,
  CHAPTER_POWER: 2,
};
// Бусты начали действовать только с п. 61 — их силу и длину администратор должен уметь поправить.
tuneFields(SIGNAL_CONFIG, {
  prefix: 'signals',
  group: 'Награды',
  section: 'Перехват сигналов',
  fields: {
    BASE_FREQUENCY_MIN: { label: 'Интервал между сигналами: от', unit: 'мс', min: 1000, max: 86_400_000, step: 1000 },
    BASE_FREQUENCY_MAX: { label: 'Интервал между сигналами: до', unit: 'мс', min: 1000, max: 86_400_000, step: 1000 },
    SIGNAL_DURATION: { label: 'Сколько сигнал ждёт клика', unit: 'мс', min: 1000, max: 600_000, step: 1000 },
    PRODUCTION_BOOST_MULTIPLIER: { label: 'Буст производства: множитель', hint: '7 — выпуск базы в семь раз выше', min: 1, max: 1000, step: 0.5 },
    PRODUCTION_BOOST_DURATION: { label: 'Буст производства: длительность', unit: 'мс', min: 1000, max: 86_400_000, step: 1000 },
    TIME_WARP_MULTIPLIER: { label: 'Искажение времени: множитель', min: 1, max: 1000, step: 0.5 },
    TIME_WARP_DURATION: { label: 'Искажение времени: длительность', unit: 'мс', min: 1000, max: 86_400_000, step: 1000 },
    ENERGY_SURGE_DURATION: { label: 'Энергетический скачок: сколько энергия бесплатна', unit: 'мс', min: 1000, max: 86_400_000, step: 1000 },
    GOLDEN_COMET_CHANCE: { label: 'Шанс золотой кометы', hint: '0.05 — каждый двадцатый сигнал', min: 0, max: 1, step: 0.01 },
    COMET_CREDITS: { label: 'Золотая комета: кредиты в последней главе', hint: 'В ранних главах — доля от этого числа', unit: '₡', min: 0, max: 1e12, step: 1000 },
    COMET_RESEARCH: { label: 'Золотая комета: очки исследований в последней главе', min: 0, max: 1e9, step: 10 },
    COMET_DARK_MATTER: { label: 'Золотая комета: тёмная материя в последней главе', min: 0, max: 1e6, step: 1 },
    FIND_CREDITS: { label: 'Удачная находка: кредиты в последней главе', hint: 'Её ресурсы растут по главам так же', unit: '₡', min: 0, max: 1e12, step: 1000 },
    CHAPTER_POWER: { label: 'Рост наград по главам: степень', hint: 'Доля награды = (глава / число глав) в этой степени. 2 — в первой главе 1/49; 0 — одна сумма во всех главах', min: 0, max: 6, step: 0.5 },
  },
});

// Вероятности типов сигналов
export const SIGNAL_WEIGHTS: Record<SignalType, number> = {
  resource_cache: 30,        // 30% - куча ресурсов
  production_boost: 25,      // 25% - буст производства
  research_burst: 20,        // 20% - мгновенные RP
  energy_surge: 15,          // 15% - бесплатная энергия
  lucky_find: 8,             // 8% - редкий предмет
  time_warp: 2,              // 2% - ускорение времени
  golden_comet: 0,           // Расчитывается отдельно
};

// ============================================================================
// Signal Generation
// ============================================================================

/**
 * Генерирует случайный тип сигнала на основе весов. `without` — тип, которому сейчас нечего дать.
 */
export function generateRandomSignalType(without?: SignalType): SignalType {
  // Сначала проверяем шанс золотой кометы
  if (Math.random() < SIGNAL_CONFIG.GOLDEN_COMET_CHANCE) {
    return 'golden_comet';
  }

  // Иначе выбираем из обычных типов
  const weights = Object.entries(SIGNAL_WEIGHTS).filter(([type]) => type !== without);
  const totalWeight = weights.reduce((sum, [, w]) => sum + w, 0);
  let random = Math.random() * totalWeight;

  for (const [type, weight] of weights) {
    random -= weight;
    if (random <= 0) {
      return type as SignalType;
    }
  }

  return 'production_boost'; // Fallback
}

/**
 * Какая доля «последней главы» достаётся игроку главы `chapter` (bigplan 72).
 *
 * Суммы были одни на всю игру: комета приносила 100 000 ₡ и в первой главе, где весь забег зарабатывает
 * меньше, — и бюджет главы решал один клик. Дальше последней главы награда не растёт, но и не падает.
 */
export function signalChapterShare(chapter: number): number {
  return Math.min(1, Math.max(0, chapter / CHAPTERS.length)) ** SIGNAL_CONFIG.CHAPTER_POWER;
}

/** Сколько база сделает за `seconds`. Меньше единицы — не подарок: «Нефть 0.00» никому не нужна. */
function outputFor(production: Partial<Record<ResourceType, Decimal>>, seconds: number): Partial<Record<ResourceType, Decimal>> {
  const resources: Partial<Record<ResourceType, Decimal>> = {};
  for (const [resource, rate] of Object.entries(production)) {
    const amount = rate?.mul(seconds).floor();
    if (amount?.gte(1)) resources[resource as ResourceType] = amount;
  }
  return resources;
}

/**
 * Генерирует награду для сигнала. `chapter` — номер главы сюжета: по нему растут суммы, которые не
 * считаются от производства. `researchPerSecond` — обычный приход очков исследований.
 */
export function generateSignalReward(
  type: SignalType,
  currentProduction: Partial<Record<ResourceType, Decimal>>,
  chapter: number,
  researchPerSecond = 0,
): SignalReward {
  // Вниз до целого: «1.8 тёмной материи» на плашке и на счёте не бывает.
  const byChapter = (full: number) => new Decimal(Math.floor(full * signalChapterShare(chapter)));
  switch (type) {
    case 'resource_cache': {
      // Награда = 5 минут текущего производства
      return { type: 'resources', resources: outputFor(currentProduction, 5 * 60) };
    }

    case 'production_boost': {
      return {
        type: 'boost',
        productionMultiplier: SIGNAL_CONFIG.PRODUCTION_BOOST_MULTIPLIER,
        boostDuration: SIGNAL_CONFIG.PRODUCTION_BOOST_DURATION,
      };
    }

    case 'research_burst': {
      // 30 минут исследований. Было ровно 30 очков в любой главе: полторы секунды развитых лабораторий (bigplan 77).
      const researchPoints = new Decimal(Math.max(30, Math.floor(researchPerSecond * 30 * 60)));
      return {
        type: 'instant',
        researchPoints,
      };
    }

    case 'energy_surge': {
      // Буст энергии на 1 минуту
      return {
        type: 'boost',
        // Множитель 1 не менял ничего, а карточка честно писала «x1 производство» (п. 61).
        productionMultiplier: 1,
        energyCost: 0,
        boostDuration: SIGNAL_CONFIG.ENERGY_SURGE_DURATION,
      };
    }

    case 'lucky_find': {
      // Случайные ресурсы + немного credits
      const resources: Partial<Record<ResourceType, Decimal>> = {
        ore: byChapter(5000),
        ice: byChapter(3000),
        carbon: byChapter(2000),
        steel: byChapter(1000),
      };
      
      return {
        type: 'resources',
        resources,
        // По главам, как комета: иначе в начале игры частая находка стоила бы впятеро дороже редкой кометы.
        credits: byChapter(SIGNAL_CONFIG.FIND_CREDITS),
      };
    }

    case 'time_warp': {
      return {
        type: 'boost',
        productionMultiplier: SIGNAL_CONFIG.TIME_WARP_MULTIPLIER,
        boostDuration: SIGNAL_CONFIG.TIME_WARP_DURATION,
      };
    }

    case 'golden_comet': {
      // Мега-награда: всё понемногу
      return {
        type: 'resources',
        resources: outputFor(currentProduction, 30 * 60), // 30 минут производства
        credits: byChapter(SIGNAL_CONFIG.COMET_CREDITS),
        researchPoints: byChapter(SIGNAL_CONFIG.COMET_RESEARCH),
        darkMatter: byChapter(SIGNAL_CONFIG.COMET_DARK_MATTER),
      };
    }

    default:
      return { type: 'resources', resources: {} };
  }
}

/**
 * Создаёт новый сигнал
 */
export function spawnSignal(
  currentProduction: Partial<Record<ResourceType, Decimal>>,
  chapter: number,
  researchPerSecond = 0,
  without?: SignalType,
): ActiveSignal {
  const type = generateRandomSignalType(without);
  const now = Date.now();
  const duration = SIGNAL_CONFIG.SIGNAL_DURATION;

  // Случайная позиция на карте (избегаем краёв)
  const position = {
    x: 0.2 + Math.random() * 0.6,  // 20%-80% ширины
    y: 0.2 + Math.random() * 0.6,  // 20%-80% высоты
  };

  return {
    id: `signal_${now}_${Math.random()}`,
    type,
    position,
    spawnedAt: now,
    expiresAt: now + duration,
    duration,
    reward: generateSignalReward(type, currentProduction, chapter, researchPerSecond),
    claimed: false,
  };
}

/**
 * Когда придёт следующий сигнал.
 *
 * Раньше интервал делился на «частоту» 3,5 из сейва. Задумана она была как минуты, поэтому вместо
 * 2–5 минут сигнал приходил раз в 34–86 секунд; пока бусты не действовали, это не мешало, а потом
 * «×7» стал почти постоянным (решение владельца 24.12.2026 — вернуть 2–5 минут).
 */
export function calculateNextSignalTime(): number {
  const { BASE_FREQUENCY_MIN: min, BASE_FREQUENCY_MAX: max } = SIGNAL_CONFIG;
  return Date.now() + min + Math.random() * (max - min);
}

/**
 * Проверяет, нужно ли создать новый сигнал
 */
export function shouldSpawnSignal(state: SignalInterceptionState): boolean {
  if (!state.signalsEnabled) return false;
  if (state.activeSignal !== null) return false; // Уже есть активный сигнал
  
  const now = Date.now();
  return now >= state.nextSignalAt;
}

/**
 * Проверяет, истёк ли сигнал
 */
export function isSignalExpired(signal: ActiveSignal): boolean {
  return Date.now() >= signal.expiresAt;
}

/**
 * Удаляет истёкшие бусты
 */
export function removeExpiredBoosts(boosts: ActiveBoost[]): ActiveBoost[] {
  const now = Date.now();
  return boosts.filter(boost => now < boost.expiresAt);
}

/**
 * Создаёт буст из награды сигнала
 */
export function createBoostFromReward(
  signal: ActiveSignal
): ActiveBoost | null {
  const { reward } = signal;
  
  if (reward.type !== 'boost') return null;
  if (!reward.productionMultiplier || !reward.boostDuration) return null;

  const now = Date.now();
  
  return {
    id: `boost_${signal.id}`,
    type: getBoostTypeName(signal.type),
    startedAt: now,
    expiresAt: now + reward.boostDuration,
    multiplier: reward.productionMultiplier,
    // У сигнала из старого сейва множителя расхода нет — узнаём «скачок» по типу.
    ...(signal.type === 'energy_surge' ? { energyCost: reward.energyCost ?? 0 } : {}),
  };
}

/**
 * Получает название типа буста для отображения
 */
export function getBoostTypeName(signalType: SignalType): string {
  const names: Record<SignalType, string> = {
    // Не «Тайник с ресурсами»: так зовётся случайное событие, а оно приходит само (bigplan 77).
    resource_cache: 'Брошенный контейнер',
    production_boost: 'Буст производства',
    research_burst: 'Всплеск исследований',
    energy_surge: 'Энергетический скачок',
    lucky_find: 'Удачная находка',
    time_warp: 'Искажение времени',
    golden_comet: 'Золотая комета',
  };
  
  return names[signalType] || 'Неизвестный буст';
}

/** Что делает буст — одной строкой. «Буст ×1» у энергетического скачка не говорил ничего (п. 61). */
export function boostLabel(boost: Pick<ActiveBoost, 'multiplier' | 'energyCost'>): string {
  const parts: string[] = [];
  if (boost.multiplier !== 1) parts.push(`Производство ×${boost.multiplier}`);
  if (boost.energyCost === 0) parts.push('Здания не тратят энергию');
  else if (boost.energyCost !== undefined) parts.push(`Расход энергии ×${boost.energyCost}`);
  return parts.join(' · ') || 'Буст';
}

/**
 * Форматирует оставшееся время буста
 */
export function formatBoostTimeRemaining(boost: ActiveBoost): string {
  const now = Date.now();
  const remaining = Math.max(0, boost.expiresAt - now);
  
  const seconds = Math.ceil(remaining / 1000);
  
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${minutes}м ${secs}с`;
  }
  
  return `${seconds}с`;
}

/**
 * Получает иконку для типа сигнала
 */
export function getSignalIcon(type: SignalType): string {
  const icons: Record<SignalType, string> = {
    resource_cache: '📦',
    production_boost: '⚡',
    research_burst: '🔬',
    energy_surge: '⚡',
    lucky_find: '💎',
    time_warp: '⏰',
    golden_comet: '🌟',
  };
  
  return icons[type] || '❓';
}

/**
 * Получает цвет для типа сигнала
 */
export function getSignalColor(type: SignalType): string {
  // Ступени палитры и свои цвета сигналов (core/tuning/colorParams.ts), а не hex: их правит
  // администратор. Отдаём #rrggbb действующей правки — это обычная строка цвета для style.
  const colors: Record<SignalType, ColorParam> = {
    resource_cache: UI_COLOR.mint[300],
    production_boost: UI_COLOR.amber[300],
    research_burst: UI_EXTRA.info_light,
    energy_surge: UI_COLOR.violet[300],
    lucky_find: UI_SET.signal.lucky_find,
    time_warp: UI_SET.signal.time_warp,
    golden_comet: UI_COLOR.amber[300],
  };

  return (colors[type] ?? UI_COLOR.ink[400]).get();
}

const researchText = (points: number): string =>
  `${wholeNumber(points)} ${plural(points, 'очко', 'очка', 'очков')} исследований`;

const NAMED_FINDS = 2;
const priceOf = (resource: string): number => MARKET_BASE_PRICES_BY_RESOURCE[resource as ResourceType]?.toNumber() ?? 0;

/**
 * «руда 2 551, лёд 1 530 и ещё 2 · всего ≈ 15 800 ₡» (bigplan 77). «5 видов ресурсов» не говорило, стоит ли тянуться
 * к кнопке, а решать надо за пятнадцать секунд. Дорогое — первым, цена — базовая.
 */
function resourcesText(resources: SignalReward['resources'], credits: number): string {
  const lines = Object.entries(resources ?? {})
    .flatMap(([id, amount]) => (amount?.gte(1) ? [{ id, amount, worth: amount.toNumber() * priceOf(id) }] : []))
    .sort((a, b) => b.worth - a.worth);
  if (lines.length === 0) return credits > 0 ? `${wholeNumber(credits)} ₡` : '';
  const named = lines.slice(0, NAMED_FINDS).map(({ id, amount }) => `${resourceLabel(id)} ${wholeNumber(amount)}`);
  const rest = lines.length - named.length;
  const worth = lines.reduce((sum, line) => sum + line.worth, credits);
  // Точная сумма здесь ни к чему: сколько ляжет на склад, а сколько сменится на кредиты, решится при нажатии.
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, worth))) - 1);
  return named.join(', ') + (rest > 0 ? ` и ещё ${rest}` : '') + (worth >= 1 ? ` · всего ≈\u00a0${wholeNumber(Math.round(worth / step) * step)}\u00a0₡` : '');
}

/**
 * Получает описание награды сигнала
 */
export function getSignalRewardDescription(reward: SignalReward): string {
  switch (reward.type) {
    case 'resources': {
      const found = resourcesText(reward.resources, reward.credits?.toNumber() ?? 0);
      const parts: string[] = found ? [found] : [];
      
      if (reward.researchPoints?.gt(0)) {
        parts.push(researchText(reward.researchPoints.toNumber()));
      }
      
      if (reward.darkMatter?.gt(0)) {
        parts.push(`${reward.darkMatter.toNumber()} тёмной материи`);
      }
      
      return parts.join(', ') || 'Ресурсы';
    }
    
    case 'boost': {
      if (reward.productionMultiplier && reward.boostDuration) {
        const time = formatRemaining(reward.boostDuration);
        // Множитель 1 — это «Энергетический скачок», в том числе из сейва, где о цене энергии ни слова.
        if (reward.productionMultiplier === 1) {
          const cost = reward.energyCost ?? 0;
          return cost <= 0 ? `Здания не тратят энергию ${time}` : `Расход энергии ×${cost} на ${time}`;
        }
        return `Производство базы ×${reward.productionMultiplier} на ${time}`;
      }
      return 'Буст производства';
    }
    
    case 'instant': {
      if (reward.researchPoints?.gt(0)) {
        return researchText(reward.researchPoints.toNumber());
      }
      return 'Мгновенная награда';
    }
    
    default:
      return 'Неизвестная награда';
  }
}
