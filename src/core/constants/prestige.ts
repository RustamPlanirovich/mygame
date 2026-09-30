import Decimal from 'break_eternity.js';
import type { PrestigeUpgrade, PrestigeUpgradeId, PrestigeState } from '../gameTypes';
import { quantumPointsForPeak } from '../systems/runPeak';
import { balanceNumber, tuneFields, type BalanceSpec } from '../tuning/balance';
import { subscribeTuning } from '../tuning/tuning';

const CHAPTER_CLEAR_QP_PARAM = balanceNumber({
  key: 'prestige.chapter_clear_qp',
  group: 'Престиж',
  section: 'Формула очков',
  label: 'Очки за пройденную главу',
  hint: 'Начисляются вне штрафа за повторные престижи',
  unit: 'QP',
  default: 3,
  min: 0,
  max: 1000,
  int: true,
});

/**
 * QP за пройденную главу (Scens/19, этап 0.3). Начисляется вне штрафа за повторные престижи.
 * `let` с подпиской на правки: число читают и тесты, и экран перезапуска, живая привязка ESM
 * доносит до них правку администратора.
 */
export let CHAPTER_CLEAR_QP = CHAPTER_CLEAR_QP_PARAM.get();
subscribeTuning(() => {
  CHAPTER_CLEAR_QP = CHAPTER_CLEAR_QP_PARAM.get();
});

/*
 * Коэффициенты формулы QP — параметры группы «Престиж». Подписи слагаемых на экране
 * перезапуска («1 за 500 k») берутся из кода, пока число не правили, иначе строятся по правке.
 */
const qpParam = (key: string, label: string, def: number, spec: Partial<BalanceSpec> = {}) =>
  balanceNumber({
    key: `prestige.qp.${key}`,
    group: 'Престиж',
    section: 'Формула очков',
    label,
    default: def,
    min: 1,
    max: 1e15,
    step: 1,
    ...spec,
  });

const QP_TECHNOLOGIES_PER_POINT = qpParam('technologies_per_point', 'Технологий на одно очко', 3, { max: 1000, int: true });
const QP_CREDITS_PER_POINT = qpParam('credits_per_point', 'Кредитов забега на одно очко', 500000, { unit: '₡', step: 10000 });
const QP_RESEARCH_PER_POINT = qpParam('research_per_point', 'Остатка очков исследований на одно очко', 50000, { step: 1000 });
const QP_INFLUENCE_PER_POINT = qpParam('influence_per_point', 'Влияния на одно очко', 1000, { step: 100 });
const QP_PER_MEGASTRUCTURE = qpParam('per_megastructure', 'Очков за каждую мегаструктуру', 100, { min: 0, max: 1e6 });
const QP_PER_ENDING = qpParam('per_ending', 'Очков за каждую концовку', 200, { min: 0, max: 1e6 });
const QP_PER_GALAXY = qpParam('per_galaxy', 'Очков за каждую галактику', 50, { min: 0, max: 1e6 });
const QP_REPEAT_PENALTY = qpParam('repeat_penalty', 'Штраф за каждый повторный престиж', 0.92, {
  hint: 'Множитель в степени числа престижей: 0.92 — каждый следующий на 8% скромнее',
  min: 0.01,
  max: 1,
  step: 0.01,
});

/** «1 за 500 k» из кода, пока коэффициент не правили; иначе — по правке. */
const perPointLabel = (base: string, param: { get(): number; default: number }, codeLabel: string): string => {
  const value = param.get();
  return value === param.default ? codeLabel : `${base} (1 за ${value.toLocaleString('ru-RU')})`;
};
const eachLabel = (base: string, param: { get(): number; default: number }, codeLabel: string): string => {
  const value = param.get();
  return value === param.default ? codeLabel : `${base} (${value.toLocaleString('ru-RU')} за каждую)`;
};

// Престиж-улучшения (покупаются за Quantum Points)
export const PRESTIGE_UPGRADES: Record<PrestigeUpgradeId, PrestigeUpgrade> = {
  // TIER 1: Базовые улучшения (доступны сразу)
  quantum_starter: {
    id: 'quantum_starter',
    name: 'Квантовый Стартер',
    description: 'Начинайте каждый прогон с бонусом: 10k кредитов, 1k RP и 500 влияния',
    icon: '🚀',
    cost: 3,
    maxLevel: 5,
    prerequisites: [],
    effects: {
      startingCredits: new Decimal(10000),
      startingInfluence: new Decimal(500),
      special: '+1000 RP при старте за каждый уровень',
    },
    tier: 1,
    category: 'economy',
  },

  quantum_production: {
    id: 'quantum_production',
    name: 'Квантовое Производство',
    description: 'Постоянно увеличивает производство всех ресурсов на 10% за уровень',
    icon: '📦',
    cost: 8,
    maxLevel: 10,
    prerequisites: [],
    effects: {
      productionMultiplier: 1.1, // +10% per level
    },
    tier: 1,
    category: 'production',
  },

  quantum_research: {
    id: 'quantum_research',
    name: 'Квантовые Исследования',
    description: 'Увеличивает скорость исследований на 15% за уровень',
    icon: '🔬',
    cost: 4,
    maxLevel: 10,
    prerequisites: [],
    effects: {
      researchMultiplier: 1.15, // +15% per level
    },
    tier: 1,
    category: 'research',
  },

  quantum_energy: {
    id: 'quantum_energy',
    name: 'Квантовая Энергетика',
    description: 'Снижает потребление энергии всеми зданиями на 5% за уровень',
    icon: '⚡',
    cost: 5,
    maxLevel: 10,
    prerequisites: [],
    effects: {
      energyEfficiency: 5, // 5% reduction per level
    },
    tier: 1,
    category: 'production',
  },

  // TIER 2: Продвинутые улучшения
  quantum_credits: {
    id: 'quantum_credits',
    name: 'Квантовый Капитал',
    description: 'Начинайте с 100k кредитов за уровень',
    icon: '💰',
    cost: 12,
    maxLevel: 5,
    prerequisites: ['quantum_starter'],
    effects: {
      startingCredits: new Decimal(100000),
    },
    tier: 2,
    category: 'economy',
  },

  quantum_influence: {
    id: 'quantum_influence',
    name: 'Квантовое Влияние',
    description: 'Начинайте с 5k влияния за уровень',
    icon: '👑',
    cost: 12,
    maxLevel: 5,
    prerequisites: ['quantum_starter'],
    effects: {
      startingInfluence: new Decimal(5000),
    },
    tier: 2,
    category: 'economy',
  },

  quantum_buildings: {
    id: 'quantum_buildings',
    name: 'Квантовое Строительство',
    description: 'Снижает стоимость всех зданий на 5% за уровень',
    icon: '🏗️',
    cost: 16,
    maxLevel: 10,
    prerequisites: ['quantum_production'],
    effects: {
      buildingCostReduction: 5, // 5% per level
    },
    tier: 2,
    category: 'economy',
  },

  quantum_fast_mode: {
    id: 'quantum_fast_mode',
    name: 'Квантовое Ускорение',
    description: 'Разблокирует режим 2x скорости игры для быстрого прохождения',
    icon: '⏩',
    cost: 20,
    maxLevel: 1,
    prerequisites: ['quantum_production', 'quantum_research'],
    effects: {
      gameSpeedMultiplier: 2.0,
      special: 'Включается/выключается в настройках',
    },
    tier: 2,
    category: 'special',
  },

  quantum_resource_retention: {
    id: 'quantum_resource_retention',
    name: 'Квантовая Память',
    description: 'Сохраняет 10% ресурсов при престиже (за каждый уровень)',
    icon: '💾',
    cost: 20,
    maxLevel: 5,
    prerequisites: ['quantum_production'],
    effects: {
      resourceRetention: 10, // 10% per level, max 50%
    },
    tier: 2,
    category: 'special',
  },

  // TIER 3: Мощные улучшения
  quantum_tech_unlock: {
    id: 'quantum_tech_unlock',
    name: 'Квантовая База Знаний',
    description: 'Автоматически разблокирует все технологии Эры 1-3 при старте',
    icon: '📚',
    cost: 30,
    maxLevel: 1,
    prerequisites: ['quantum_research'],
    effects: {
      special: 'Все технологии до Эры 3 разблокированы с самого начала',
    },
    tier: 3,
    category: 'research',
  },

  quantum_auto_policies: {
    id: 'quantum_auto_policies',
    name: 'Квантовая Оптимизация',
    description: 'Автоматически активирует оптимальные политики',
    icon: '🤖',
    cost: 30,
    maxLevel: 1,
    prerequisites: ['quantum_production', 'quantum_energy'],
    effects: {
      special: 'ИИ автоматически выбирает лучшие политики для текущей ситуации',
    },
    tier: 3,
    category: 'special',
  },

  quantum_mega_boost: {
    id: 'quantum_mega_boost',
    name: 'Квантовое Строительство Мегаструктур',
    description: 'Мегаструктуры строятся на 50% быстрее',
    icon: '🏛️',
    cost: 40,
    maxLevel: 1,
    prerequisites: ['quantum_buildings'],
    effects: {
      special: 'Время строительства мегаструктур снижено на 50%',
    },
    tier: 3,
    category: 'special',
  },

  quantum_perfect_efficiency: {
    id: 'quantum_perfect_efficiency',
    name: 'Квантовая Идеальность',
    description: 'Все здания работают с максимальной эффективностью, нет потерь энергии',
    icon: '✨',
    cost: 50,
    maxLevel: 1,
    prerequisites: ['quantum_energy'],
    effects: {
      energyEfficiency: 100, // No energy loss at all
      special: 'Здания всегда работают на 100% эффективности',
    },
    tier: 3,
    category: 'production',
  },

  // TIER 4: Ультимативные улучшения и награды за концовки
  /*
   * ДВА БЕСКОНЕЧНЫХ УЛУЧШЕНИЯ — СТОК QP МЕЖДУ МАГАЗИНОМ И ВОЗНЕСЕНИЕМ (Scens/18, §6).
   *
   * Все конечные улучшения вместе стоят ≈ 2 800 QP, вознесение требует 1 000 000. Между ними
   * очки было не на что тратить: повторяемые исследования и эволюции открываются ПОСЛЕ
   * вознесения. Цена ×1,15 за уровень: 30-й уровень стоит ~530, 60-й ~35 000, 80-й ~570 000 —
   * то есть улучшения тянутся ровно через ту пропасть, что была пустой, а эффект ×1,03 за
   * уровень к 80-му даёт ×10, что ниже любого множителя вознесения. Это временный сток:
   * обещанные Scens/15 «здания внутри главы за QP» остаются отдельной задачей.
   */
  quantum_overdrive: {
    id: 'quantum_overdrive',
    name: 'Квантовый Разгон',
    description: 'Без предела: +3 % ко всему производству за уровень. Цена растёт с каждым уровнем.',
    icon: '♾️',
    cost: 8,
    costGrowth: 1.15,
    maxLevel: 0,
    prerequisites: ['quantum_production'],
    effects: {
      productionMultiplier: 1.03,
    },
    tier: 2,
    category: 'production',
  },

  quantum_archive: {
    id: 'quantum_archive',
    name: 'Квантовый Архив',
    description: 'Без предела: +3 % к скорости исследований за уровень. Цена растёт с каждым уровнем.',
    icon: '♾️',
    cost: 8,
    costGrowth: 1.15,
    maxLevel: 0,
    prerequisites: ['quantum_research'],
    effects: {
      researchMultiplier: 1.03,
    },
    tier: 2,
    category: 'research',
  },

  quantum_transcendence: {
    id: 'quantum_transcendence',
    name: 'Квантовая Трансценденция',
    description: 'Превосходство над всеми ограничениями. Все бонусы престижа удвоены.',
    icon: '🌟',
    cost: 100,
    maxLevel: 1,
    prerequisites: ['quantum_tech_unlock', 'quantum_auto_policies', 'quantum_perfect_efficiency'],
    effects: {
      special: 'Удваивает все бонусы престижа. Требует всех улучшений Tier 3.',
    },
    tier: 4,
    category: 'special',
  },

  // Награды за концовки
  imperial_legacy: {
    id: 'imperial_legacy',
    name: 'Имперское Наследие',
    description: 'Награда за концовку "Император Галактики": +25% энергии навсегда',
    icon: '👑',
    cost: 0, // Free, unlocked by ending
    maxLevel: 1,
    prerequisites: [],
    effects: {
      special: 'Требует достижения концовки "Император Галактики". +25% энергия.',
    },
    tier: 4,
    category: 'ending',
  },

  divine_machine: {
    id: 'divine_machine',
    name: 'Божественная Машина',
    description: 'Награда за концовку "Цифровой Бог": +50% скорость исследований навсегда',
    icon: '🧠',
    cost: 0,
    maxLevel: 1,
    prerequisites: [],
    effects: {
      researchMultiplier: 1.5,
      special: 'Требует достижения концовки "Цифровой Бог".',
    },
    tier: 4,
    category: 'ending',
  },

  enlightened_one: {
    id: 'enlightened_one',
    name: 'Просветленный',
    description: 'Награда за концовку "Освободитель": +100% влияния навсегда',
    icon: '☮️',
    cost: 0,
    maxLevel: 1,
    prerequisites: [],
    effects: {
      special: 'Требует достижения концовки "Освободитель". Удвоенное влияние.',
    },
    tier: 4,
    category: 'ending',
  },

  time_loop_master: {
    id: 'time_loop_master',
    name: 'Мастер Временной Петли',
    description: 'Награда за концовку "Цикл Возрождения": x2 множитель престижа',
    icon: '🔄',
    cost: 0,
    maxLevel: 1,
    prerequisites: [],
    effects: {
      special: 'Требует концовки "Цикл Возрождения". Удваивает все бонусы престижа.',
    },
    tier: 4,
    category: 'ending',
  },
};

/**
 * Расчет получаемых Quantum Points при престиже.
 *
 * ВАЖНО: на вход идёт прогресс ТЕКУЩЕГО забега, а не суммарный за всё время. Раньше сюда
 * передавался пожизненный `prestige.stats.totalCreditsEarned`, который престиж не сбрасывает,
 * — поэтому сразу после престижа формула снова видела весь прошлый прогресс и выдавала почти
 * столько же QP. Кнопку можно было жать сколько угодно раз, получая очки за один и тот же
 * прогресс. Значения забега (кредиты, RP, влияние, мегаструктуры, концовки) обнуляются при
 * сбросе, поэтому после престижа честный результат — 0 QP.
 */
export interface QuantumPointsInput {
  /** Кредиты, заработанные за текущий забег (без стартового бонуса престижа). */
  runCredits: Decimal;
  researchPoints: Decimal;
  influence: Decimal;
  megastructuresBuilt: number;
  endingsAchieved: number;
  galaxiesUnlocked?: number;
  /** Пик стоимости производства за забег, ₡/с (Scens/19, этап 0.2; core/systems/runPeak.ts). */
  peakValuePerSec?: Decimal;
  /** Исследованных технологий (Scens/18, §1). */
  technologiesResearched?: number;
  /** Шаги главы пройдены — престиж как финал главы (Scens/19, этап 0.3). */
  chapterCleared?: boolean;
  prestigeCount: number;
}

/** Одно слагаемое формулы — для экрана перезапуска «получишь» (Scens/19, этап 4.2). */
export interface QuantumPointTerm {
  id: 'peak' | 'technologies' | 'credits' | 'research' | 'influence' | 'megastructures' | 'endings' | 'galaxies';
  label: string;
  qp: number;
}

export interface QuantumPointBreakdown {
  /** Слагаемые до штрафа; нулевые опущены. */
  terms: QuantumPointTerm[];
  /** Сумма слагаемых до штрафа. */
  subtotal: number;
  /** Множитель штрафа за повторные престижи, 0..1. */
  penalty: number;
  /** Награда за пройденную главу (вне штрафа). */
  chapterBonus: number;
  total: number;
}

/**
 * Разложение QP по слагаемым — одна формула на кнопку и на экран «получишь».
 *
 * ОЧКИ ЗА ТО, ЧТО ПЕРВЫЙ ЗАБЕГ УМЕЕТ ПРОИЗВОДИТЬ (Scens/18, §1; Scens/19, этап 0.2).
 * Остальные слагаемые в первой главе недостижимы: биржи и контрактов нет (кредиты за забег
 * ~50 k при пороге 500 k), политцентр и влияние — четвёртая глава, галактики — пятая,
 * а очки исследований считаются по ОСТАТКУ — то есть игрок, который тратит их на технологии,
 * как велит цепочка, получал ноль и серую кнопку «недостаточно прогресса».
 *
 * Было «1 QP за 10 зданий» — и десять аварийных генераторов на стартовые кредиты давали
 * престиж на первой минуте. Теперь платит ПИК ПРОИЗВОДСТВА: √(₡/с) — честная база первой
 * главы (~14 ₡/с) даёт те же 3 QP, мёртвые здания — ноль. С 12 технологиями это 7 QP:
 * два улучшения первого тира, престиж остаётся выбором, а не тупиком.
 */
export function quantumPointBreakdown(state: QuantumPointsInput): QuantumPointBreakdown {
  const raw: QuantumPointTerm[] = [
    { id: 'peak', label: 'пик производства', qp: quantumPointsForPeak(state.peakValuePerSec) },
    {
      id: 'technologies',
      label: perPointLabel('технологии', QP_TECHNOLOGIES_PER_POINT, 'технологии (1 за 3)'),
      qp: Math.floor((state.technologiesResearched ?? 0) / QP_TECHNOLOGIES_PER_POINT.get()),
    },
    // Базовые очки от прогресса (удвоенные коэффициенты): 1 QP за 500k кредитов, 50k 🔬, 1k влияния.
    {
      id: 'credits',
      label: perPointLabel('кредиты забега', QP_CREDITS_PER_POINT, 'кредиты забега (1 за 500 k)'),
      qp: Math.floor(state.runCredits.div(QP_CREDITS_PER_POINT.get()).toNumber()),
    },
    {
      id: 'research',
      label: perPointLabel('остаток очков исследований', QP_RESEARCH_PER_POINT, 'остаток очков исследований (1 за 50 k)'),
      qp: Math.floor(state.researchPoints.div(QP_RESEARCH_PER_POINT.get()).toNumber()),
    },
    {
      id: 'influence',
      label: perPointLabel('влияние', QP_INFLUENCE_PER_POINT, 'влияние (1 за 1 k)'),
      qp: Math.floor(state.influence.div(QP_INFLUENCE_PER_POINT.get()).toNumber()),
    },
    {
      id: 'megastructures',
      label: eachLabel('мегаструктуры', QP_PER_MEGASTRUCTURE, 'мегаструктуры (100 за каждую)'),
      qp: state.megastructuresBuilt * QP_PER_MEGASTRUCTURE.get(),
    },
    {
      id: 'endings',
      label: eachLabel('концовки', QP_PER_ENDING, 'концовки (200 за каждую)'),
      qp: state.endingsAchieved * QP_PER_ENDING.get(),
    },
    {
      id: 'galaxies',
      label: eachLabel('галактики', QP_PER_GALAXY, 'галактики (50 за каждую)'),
      qp: (state.galaxiesUnlocked || 0) * QP_PER_GALAXY.get(),
    },
  ];
  const terms = raw.filter((t) => t.qp > 0);
  const subtotal = raw.reduce((sum, t) => sum + t.qp, 0);

  // Уменьшающаяся отдача от повторных престижей (улучшен с 0.9 до 0.92)
  const penalty = Math.pow(QP_REPEAT_PENALTY.get(), state.prestigeCount);

  /*
   * Награда за пройденную главу (Scens/19, этап 0.3) — вне штрафа за повторы: глава пройдена
   * или нет, и это не «прогресс, который обесценивается». Три, а не семь: честный первый забег
   * с воротами уже даёт ~7 QP пиком и технологиями, и семь сверху удвоили бы экономику
   * магазина, откалиброванную в Scens/18 §6.
   */
  const chapterBonus = state.chapterCleared ? CHAPTER_CLEAR_QP_PARAM.get() : 0;
  const total = Math.max(0, Math.floor(subtotal * penalty) + chapterBonus);
  return { terms, subtotal, penalty, chapterBonus, total };
}

/**
 * Прогноз входа формулы через `seconds` секунд при текущих ставках валют (Scens/19, этап 4.2).
 * Пик производства не растёт сам: он уже максимум забега. Растут только валюты — и только
 * если у станции есть их ставка (в первой главе — нет, и прогноз честно плоский).
 */
export function forecastQuantumPointsInput(
  input: QuantumPointsInput,
  ratesPerSec: { credits: Decimal; researchPoints: Decimal; influence: Decimal },
  seconds: number,
): QuantumPointsInput {
  const s = Math.max(0, seconds);
  return {
    ...input,
    runCredits: input.runCredits.add(ratesPerSec.credits.mul(s)),
    researchPoints: input.researchPoints.add(ratesPerSec.researchPoints.mul(s)),
    influence: input.influence.add(ratesPerSec.influence.mul(s)),
  };
}

export function calculateQuantumPoints(state: QuantumPointsInput): number {
  const quantumPoints = quantumPointBreakdown(state).total;

  /*
   * Ноль — допустимый результат: без прогресса престиж не даёт ничего и кнопка гаснет.
   * Прежний `Math.max(1, …)` гарантировал минимум 1 QP даже на пустом забеге, то есть
   * бесплатное очко за каждый клик сразу после сброса.
   */
  return Math.max(0, quantumPoints);
}

/*
 * Улучшения престижа: цена в QP, рост цены, предел уровня и числа эффектов — параметры
 * (группа «Престиж», подгруппа — улучшение). Описания улучшений — текст («+10% за уровень»)
 * и за правкой чисел сами не следуют. Цена улучшений за концовки (0 — выдаются концовкой)
 * не параметризуется: платить за них нечем и незачем.
 */
const PRESTIGE_EFFECT_SPECS: Partial<Record<keyof PrestigeUpgrade['effects'], BalanceSpec>> = {
  productionMultiplier: { label: 'Множитель производства за уровень', min: 1, max: 100, step: 0.01 },
  researchMultiplier: { label: 'Множитель исследований за уровень', min: 1, max: 100, step: 0.01 },
  energyEfficiency: { label: 'Снижение расхода энергии за уровень', unit: '%', min: 0, max: 100, step: 1 },
  startingCredits: { label: 'Стартовые кредиты за уровень', unit: '₡', min: 0, max: 1e15, step: 1000 },
  startingInfluence: { label: 'Стартовое влияние за уровень', min: 0, max: 1e12, step: 100 },
  buildingCostReduction: { label: 'Скидка на здания за уровень', unit: '%', min: 0, max: 95, step: 1 },
  gameSpeedMultiplier: { label: 'Множитель скорости игры', min: 1, max: 10, step: 0.5 },
  resourceRetention: { label: 'Сохранение ресурсов за уровень', hint: 'Всего не больше 50%', unit: '%', min: 0, max: 50, step: 1 },
};

for (const upgrade of Object.values(PRESTIGE_UPGRADES)) {
  const section = upgrade.name;
  tuneFields(upgrade, {
    prefix: `prestige.${upgrade.id}`,
    group: 'Престиж',
    section,
    fields: {
      ...(upgrade.category === 'ending' ? {} : { cost: { label: 'Цена', unit: 'QP', min: 1, max: 1e6, int: true } }),
      costGrowth: { label: 'Рост цены за уровень', hint: 'Множитель для бесконечных улучшений', min: 1, max: 10, step: 0.01 },
      maxLevel: { label: 'Предел уровня', hint: '0 — без предела', min: 0, max: 1000, int: true },
    },
  });
  tuneFields(upgrade.effects, {
    prefix: `prestige.${upgrade.id}.effect`,
    group: 'Престиж',
    section,
    fields: PRESTIGE_EFFECT_SPECS,
  });
}

// Проверка, можно ли купить улучшение престижа
/**
 * Цена следующего уровня улучшения. ЕДИНСТВЕННОЕ место с формулой: раньше она была
 * скопирована в панель (дважды) и в стор, и бесконечные улучшения пришлось бы дописывать
 * в три места.
 */
export function prestigeUpgradeCost(upgradeId: PrestigeUpgradeId, currentLevel: number): number {
  const upgrade = PRESTIGE_UPGRADES[upgradeId];
  if (!upgrade) return Infinity;
  if (upgrade.costGrowth && upgrade.costGrowth > 1) {
    return Math.ceil(upgrade.cost * Math.pow(upgrade.costGrowth, currentLevel));
  }
  return upgrade.cost * (currentLevel + 1);
}

/** Есть ли у улучшения потолок уровней. `maxLevel: 0` — без предела. */
export function isInfinitePrestigeUpgrade(upgradeId: PrestigeUpgradeId): boolean {
  return (PRESTIGE_UPGRADES[upgradeId]?.maxLevel ?? 1) === 0;
}

export function canBuyPrestigeUpgrade(
  upgradeId: PrestigeUpgradeId,
  state: PrestigeState
): { canBuy: boolean; reason?: string } {
  const upgrade = PRESTIGE_UPGRADES[upgradeId];
  if (!upgrade) {
    return { canBuy: false, reason: 'Улучшение не найдено' };
  }

  // Проверка уровня
  const currentLevel = state.upgrades[upgradeId] || 0;
  if (upgrade.maxLevel > 0 && currentLevel >= upgrade.maxLevel) {
    return { canBuy: false, reason: 'Максимальный уровень достигнут' };
  }

  // Проверка стоимости
  const cost = prestigeUpgradeCost(upgradeId, currentLevel);
  if (state.availableQuantumPoints < cost) {
    return { canBuy: false, reason: `Недостаточно Quantum Points (нужно ${cost})` };
  }

  // Проверка prerequisites
  for (const prereqId of upgrade.prerequisites) {
    const prereqLevel = state.upgrades[prereqId] || 0;
    if (prereqLevel === 0) {
      const prereq = PRESTIGE_UPGRADES[prereqId];
      return { canBuy: false, reason: `Требуется: ${prereq.name}` };
    }
  }

  // Проверка для улучшений за концовки
  if (upgrade.category === 'ending') {
    // Эта проверка будет выполнена в gameStore на основе достигнутых концовок
    return { canBuy: true };
  }

  return { canBuy: true };
}

// Получить эффект улучшения с учетом уровня
export function getUpgradeEffect(
  upgradeId: PrestigeUpgradeId,
  level: number
): {
  productionMultiplier: number;
  researchMultiplier: number;
  energyEfficiency: number;
  buildingCostReduction: number;
  gameSpeedMultiplier: number;
  resourceRetention: number;
  startingCredits: Decimal;
  startingInfluence: Decimal;
} {
  const upgrade = PRESTIGE_UPGRADES[upgradeId];
  if (!upgrade || level === 0) {
    return {
      productionMultiplier: 1,
      researchMultiplier: 1,
      energyEfficiency: 0,
      buildingCostReduction: 0,
      gameSpeedMultiplier: 1,
      resourceRetention: 0,
      startingCredits: new Decimal(0),
      startingInfluence: new Decimal(0),
    };
  }

  return {
    productionMultiplier: upgrade.effects.productionMultiplier 
      ? Math.pow(upgrade.effects.productionMultiplier, level) 
      : 1,
    researchMultiplier: upgrade.effects.researchMultiplier 
      ? Math.pow(upgrade.effects.researchMultiplier, level) 
      : 1,
    energyEfficiency: (upgrade.effects.energyEfficiency || 0) * level,
    buildingCostReduction: (upgrade.effects.buildingCostReduction || 0) * level,
    gameSpeedMultiplier: upgrade.effects.gameSpeedMultiplier || 1,
    resourceRetention: Math.min(50, (upgrade.effects.resourceRetention || 0) * level), // Max 50%
    startingCredits: (upgrade.effects.startingCredits || new Decimal(0)).mul(level),
    startingInfluence: (upgrade.effects.startingInfluence || new Decimal(0)).mul(level),
  };
}

// Получить все активные бонусы престижа
export function getTotalPrestigeBonuses(state: PrestigeState): {
  productionMultiplier: number;
  researchMultiplier: number;
  energyEfficiency: number;
  buildingCostReduction: number;
  gameSpeedMultiplier: number;
  resourceRetention: number;
  startingCredits: Decimal;
  startingInfluence: Decimal;
} {
  const totalBonuses = {
    productionMultiplier: 1,
    researchMultiplier: 1,
    energyEfficiency: 0,
    buildingCostReduction: 0,
    gameSpeedMultiplier: 1,
    resourceRetention: 0,
    startingCredits: new Decimal(0),
    startingInfluence: new Decimal(0),
  };

  // Суммируем все купленные улучшения
  for (const [upgradeId, level] of Object.entries(state.upgrades)) {
    if (level > 0) {
      const effect = getUpgradeEffect(upgradeId as PrestigeUpgradeId, level);
      
      totalBonuses.productionMultiplier *= effect.productionMultiplier;
      totalBonuses.researchMultiplier *= effect.researchMultiplier;
      totalBonuses.energyEfficiency += effect.energyEfficiency;
      totalBonuses.buildingCostReduction += effect.buildingCostReduction;
      totalBonuses.gameSpeedMultiplier *= effect.gameSpeedMultiplier;
      totalBonuses.resourceRetention += effect.resourceRetention;
      totalBonuses.startingCredits = totalBonuses.startingCredits.add(effect.startingCredits);
      totalBonuses.startingInfluence = totalBonuses.startingInfluence.add(effect.startingInfluence);
    }
  }

  // Квантовая Трансценденция удваивает все бонусы
  if (state.upgrades['quantum_transcendence']) {
    totalBonuses.productionMultiplier = 1 + (totalBonuses.productionMultiplier - 1) * 2;
    totalBonuses.researchMultiplier = 1 + (totalBonuses.researchMultiplier - 1) * 2;
    totalBonuses.energyEfficiency *= 2;
    totalBonuses.buildingCostReduction = Math.min(95, totalBonuses.buildingCostReduction * 2); // Max 95%
    totalBonuses.startingCredits = totalBonuses.startingCredits.mul(2);
    totalBonuses.startingInfluence = totalBonuses.startingInfluence.mul(2);
  }

  // Мастер Временной Петли также удваивает бонусы
  if (state.upgrades['time_loop_master']) {
    totalBonuses.productionMultiplier = 1 + (totalBonuses.productionMultiplier - 1) * 2;
    totalBonuses.researchMultiplier = 1 + (totalBonuses.researchMultiplier - 1) * 2;
  }

  // Cap некоторых значений
  totalBonuses.energyEfficiency = Math.min(100, totalBonuses.energyEfficiency);
  totalBonuses.buildingCostReduction = Math.min(95, totalBonuses.buildingCostReduction);
  totalBonuses.resourceRetention = Math.min(50, totalBonuses.resourceRetention);

  return totalBonuses;
}
