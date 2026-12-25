import Decimal from 'break_eternity.js';
import type { EndingId, PrestigeUpgrade, PrestigeUpgradeId, PrestigeState } from '../gameTypes';
import { quantumPointsForPeak } from '../systems/runPeak';
import { balanceNumber, tuneFields, type BalanceSpec } from '../tuning/balance';
import { subscribeTuning } from '../tuning/tuning';
import { formatNumber } from '../math/format';
import { GAME_ENDINGS } from './megastructures';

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
export const QP_INFLUENCE_PER_POINT = qpParam('influence_per_point', 'Влияния на одно очко', 1000, { step: 100 });
/*
 * С КАКОГО ОЧКА ВАЛЮТА ПЛАТИТ ПО КОРНЮ (bigplan 72).
 *
 * Валюты платили поровну с любого остатка: четыре мегаструктуры — 13 000 QP за каждый час простоя, 807 млрд ₡ —
 * миллион QP при магазине в тысячи. Чистый корень, как у пика производства, закрыл бы вознесение: штраф за повторы
 * ограничивает сумму, и 100 000 QP не набрались бы и за сотни часов. Поэтому до порога тариф прежний, а выше
 * отдача падает (softenedPoints) — главы 1–6 до порогов не доходят.
 *
 * Порог у каждой валюты свой, потому что скорости разные в сотни раз. Влияние — главный источник седьмой главы
 * (Кольцо-Мир и Суперкомпьютер, 6 000/с): с порогом 50 000 первое вознесение — около десяти часов работы четырёх
 * мегаструктур, с 20 000 было бы девятнадцать. Кредитов и очков исследований честная база даёт десятки QP в час,
 * и с тем же порогом корень их не коснулся бы никогда.
 */
const QP_KNEE_HINT = 'До порога тариф прежний, выше отдача падает по корню: вчетверо больше валюты — примерно вдвое больше очков';
const QP_CREDITS_KNEE = qpParam('credits_knee', 'Кредиты: с какого очка отдача падает', 1_000, { unit: 'QP', step: 100, hint: QP_KNEE_HINT });
const QP_RESEARCH_KNEE = qpParam('research_knee', 'Очки исследований: с какого очка отдача падает', 1_000, { unit: 'QP', step: 100, hint: QP_KNEE_HINT });
const QP_INFLUENCE_KNEE = qpParam('influence_knee', 'Влияние: с какого очка отдача падает', 50_000, { unit: 'QP', step: 1000, hint: QP_KNEE_HINT });
const QP_PER_MEGASTRUCTURE = qpParam('per_megastructure', 'Очков за каждую мегаструктуру', 100, { min: 0, max: 1e6 });
const QP_PER_ENDING = qpParam('per_ending', 'Очков за каждую концовку', 200, { min: 0, max: 1e6 });
/** Сколько QP даёт концовка при престиже — для текстов панели и сцены, с правками админа. */
export const qpPerEnding = (): number => QP_PER_ENDING.get();
const QP_PER_GALAXY = qpParam('per_galaxy', 'Очков за первое открытие галактики', 50, {
  hint: 'Каждая галактика платит один раз до вознесения',
  min: 0,
  max: 1e6,
});
/** Сколько QP даёт первое открытие галактики — для карточек и вопроса перед покупкой. */
export const qpPerGalaxy = (): number => QP_PER_GALAXY.get();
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
    description: 'Каждый забег начинается с запасом: 10 000 ₡, 1 000 ОИ и 500 влияния',
    icon: '🚀',
    cost: 3,
    maxLevel: 5,
    prerequisites: [],
    effects: {
      startingCredits: new Decimal(10000),
      startingInfluence: new Decimal(500),
      // Обещанные описанием 1k RP раньше были только строкой special — забег начинался с нуля.
      startingResearchPoints: new Decimal(1000),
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
    description: 'Начинайте с 100 000 кредитов за уровень',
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
    description: 'Начинайте с 5 000 влияния за уровень',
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
    /*
     * «Скорость игры» здесь — скорость производства, как у политики game_speed_20: волны,
     * стройка и таймеры идут по часам и не ускоряются. Раньше переключатель «Fast Mode» в
     * панели менял флаг, который не читал никто (bigplan 59).
     */
    description: 'Производство идёт вдвое быстрее, пока включён переключатель ×2. После покупки он включён',
    icon: '⏩',
    cost: 20,
    maxLevel: 1,
    prerequisites: ['quantum_production', 'quantum_research'],
    effects: {
      gameSpeedMultiplier: 2.0,
      special: 'Выключается здесь же, на вкладке «Улучшения»',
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
    /*
     * Механики автоподбора политик нет и не было: улучшение продавалось за 30 QP и ничего не
     * делало. Закрыто, купившим QP возвращены миграцией сейва v4 → v5 (bigplan 59). На вкладке его больше
     * нет (`shownPrestigeUpgrades`): карточка, которую нельзя купить никогда, выглядела обещанием (bigplan 73).
     */
    description: 'Автоподбор политик пока не реализован — улучшение закрыто',
    icon: '🤖',
    cost: 30,
    maxLevel: 1,
    prerequisites: ['quantum_production', 'quantum_energy'],
    effects: {},
    tier: 3,
    category: 'special',
    unavailableReason: 'Пока не действует',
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
      megastructureBuildTimeMultiplier: 0.5,
    },
    tier: 3,
    category: 'special',
  },

  quantum_perfect_efficiency: {
    id: 'quantum_perfect_efficiency',
    name: 'Квантовая Идеальность',
    description: 'Здания больше не тратят энергию: расход базы −100%',
    icon: '✨',
    cost: 50,
    maxLevel: 1,
    prerequisites: ['quantum_energy'],
    effects: {
      energyEfficiency: 100, // −100 % расхода: дефицита энергии больше не бывает
    },
    tier: 3,
    category: 'production',
  },

  // TIER 4: Ультимативные улучшения и награды за концовки
  /*
   * ДВА БЕСКОНЕЧНЫХ УЛУЧШЕНИЯ — СТОК QP МЕЖДУ МАГАЗИНОМ И ВОЗНЕСЕНИЕМ (Scens/18, §6).
   *
   * Все конечные улучшения вместе стоят ≈ 2 800 QP, вознесение требует 100 000. Между ними
   * очки было не на что тратить: повторяемые исследования и эволюции открываются ПОСЛЕ
   * вознесения. Цена ×1,15 за уровень: 30-й уровень стоит ~530, 60-й ~35 000 —
   * то есть улучшения тянутся ровно через ту пропасть, что была пустой, а эффект ×1,03 за
   * уровень к 60-му даёт ×6. Это временный сток:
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
    description: 'Удваивает бонусы престижа к производству, исследованиям, экономии энергии, скидке на здания и стартовым валютам',
    icon: '🌟',
    cost: 100,
    maxLevel: 1,
    // «Квантовая Оптимизация» закрыта (нет механики), и требовать её значило бы закрыть и это.
    prerequisites: ['quantum_tech_unlock', 'quantum_mega_boost', 'quantum_perfect_efficiency'],
    effects: {},
    tier: 4,
    category: 'special',
  },

  /*
   * НАГРАДЫ ЗА КОНЦОВКИ (bigplan 59). Каждая — за СВОЮ концовку (`endingId`): раньше связи в
   * данных не было, и любая одна концовка открывала все четыре. Эффекты — числами, которые
   * читает тик (prestigeRunMultipliers): у «Имперского Наследия» и «Просветлённого» эффект
   * был только строкой special, у «Божественной Машины» — числом, которое тик не читал.
   * Цена 0: награду выдаёт концовка, в QP она не продаётся.
   */
  imperial_legacy: {
    id: 'imperial_legacy',
    name: 'Имперское Наследие',
    description: 'Электростанции вырабатывают на 25% больше энергии',
    icon: '👑',
    cost: 0,
    maxLevel: 1,
    prerequisites: [],
    effects: {
      energyProductionMultiplier: 1.25,
    },
    tier: 4,
    category: 'ending',
    endingId: 'galactic_emperor',
  },

  divine_machine: {
    id: 'divine_machine',
    name: 'Божественная Машина',
    description: '+50% к скорости исследований',
    icon: '🧠',
    cost: 0,
    maxLevel: 1,
    prerequisites: [],
    effects: {
      researchMultiplier: 1.5,
    },
    tier: 4,
    category: 'ending',
    endingId: 'digital_god',
  },

  enlightened_one: {
    id: 'enlightened_one',
    name: 'Просветленный',
    description: 'Приток влияния удвоен',
    icon: '☮️',
    cost: 0,
    maxLevel: 1,
    prerequisites: [],
    effects: {
      influenceMultiplier: 2,
    },
    tier: 4,
    category: 'ending',
    endingId: 'liberator',
  },

  /*
   * Обещала «удваивает все бонусы престижа», а удваивала (в getTotalPrestigeBonuses) только
   * производство и исследования. Описание приведено к коду, а не наоборот: удвоение ещё и
   * экономии энергии и скидки на здания поверх «Трансценденции» упирало бы их в потолки.
   */
  time_loop_master: {
    id: 'time_loop_master',
    name: 'Мастер Временной Петли',
    description: 'Бонусы престижа к производству и исследованиям ×2',
    icon: '🔄',
    cost: 0,
    maxLevel: 1,
    prerequisites: [],
    effects: {},
    tier: 4,
    category: 'ending',
    endingId: 'rebirth_cycle',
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
  /** Галактики, за открытие которых в этом цикле вознесения ещё не платили (galaxyReward.ts). */
  newGalaxies?: number;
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
 * Очки за накопленную валюту: до порога — по тарифу, выше — `порог × (2√(очки / порог) − 1)`. В самом пороге
 * обе части равны и растут с одной скоростью, поэтому лишний кредит никогда не уменьшает итог (bigplan 72).
 */
export function softenedPoints(amount: Decimal, perPoint: number, knee: number): number {
  const linear = amount.div(perPoint);
  if (linear.lte(knee)) return Math.max(0, Math.floor(linear.toNumber()));
  return Math.floor(knee * (2 * linear.div(knee).sqrt().toNumber() - 1));
}

/** Сколько валюты нужно на `points` очков — `softenedPoints` наоборот. */
export function amountForPoints(points: number, perPoint: number, knee: number): Decimal {
  if (points <= knee) return new Decimal(points).mul(perPoint);
  return new Decimal(Math.pow((points / knee + 1) / 2, 2)).mul(knee).mul(perPoint);
}

/** С сотни очков одно лишнее уже ничего не решает: порог до него только удлинял бы строку. */
const NEXT_POINT_UP_TO = 100;

/** Слагаемое валюты. О пороге подпись говорит, только когда он пройден: в первых главах это лишний шум. */
function currencyTerm(
  id: 'credits' | 'research' | 'influence',
  amount: Decimal,
  perPoint: { get(): number },
  knee: { get(): number },
  label: string,
): QuantumPointTerm {
  const softened = amount.div(perPoint.get()).gt(knee.get());
  return {
    id,
    label: softened ? `${label}, выше ${knee.get().toLocaleString('ru-RU')} QP — медленнее` : label,
    qp: softenedPoints(amount, perPoint.get(), knee.get()),
  };
}

/** Источник очков, который растит сам забег: сколько есть, по какому тарифу и сколько это QP. */
export interface QuantumPointSource {
  id: 'peak' | 'technologies' | 'credits' | 'research' | 'influence';
  label: string;
  /** Сколько набрано, вместе с единицей: «136K ₡». */
  amount: string;
  /** «1 QP за 500K ₡»; за порогом — ещё и о том, что отдача упала. */
  tariff: string;
  qp: number;
  /** «до +4 — 16 ₡/с»: сколько осталось до следующего очка (bigplan 77); у больших чисел — пусто. */
  next: string;
}

/** «500K», а не «500.00K»: у круглого числа сотые ничего не значат. */
export const formatRound = (value: Decimal | number): string => formatNumber(value).replace(/\.0+(?=\D|$)/, '');

const nextPoint = (qp: number, left: string): string => (qp < NEXT_POINT_UP_TO ? `до +${qp + 1} — ${left}` : '');

/**
 * Все пять источников, и с нулём тоже (bigplan 73). Разложение ниже нули опускает, и экран перезапуска молчал
 * о том, что кредиты и влияние вообще платят: «Получите» состояло из двух строк, а чем поднять число, было не узнать.
 */
export function quantumPointSources(state: QuantumPointsInput): QuantumPointSource[] {
  const currency = (
    id: 'credits' | 'research' | 'influence',
    label: string,
    amount: Decimal,
    unit: string,
    perPoint: { get(): number },
    knee: { get(): number },
  ): QuantumPointSource => {
    const qp = softenedPoints(amount, perPoint.get(), knee.get());
    const left = amountForPoints(qp + 1, perPoint.get(), knee.get()).sub(Decimal.max(amount, 0));
    return {
      id,
      label,
      amount: `${formatNumber(Decimal.max(amount, 0))}${unit}`,
      tariff: `1 QP за ${formatRound(perPoint.get())}${unit}${
        amount.div(perPoint.get()).gt(knee.get()) ? `, выше ${knee.get().toLocaleString('ru-RU')} QP — медленнее` : ''
      }`,
      qp,
      next: nextPoint(qp, `ещё ${formatRound(left)}${unit}`),
    };
  };
  const technologies = state.technologiesResearched ?? 0;
  const peakPoints = quantumPointsForPeak(state.peakValuePerSec);
  const technologyStep = QP_TECHNOLOGIES_PER_POINT.get();
  const technologyQp = Math.floor(technologies / technologyStep);
  return [
    {
      id: 'peak',
      label: 'Пик производства',
      amount: `${formatNumber(state.peakValuePerSec ?? 0)} ₡/с`,
      tariff: 'корень из этого числа',
      qp: peakPoints,
      next: nextPoint(peakPoints, `${formatRound((peakPoints + 1) ** 2)} ₡/с`),
    },
    {
      id: 'technologies',
      label: 'Технологии',
      amount: String(technologies),
      // Рядом стоит «Уйдёт: 3 исследованные»: без оговорки числа спорили друг с другом (bigplan 77).
      tariff: `1 QP за ${technologyStep}, стартовые не в счёт`,
      qp: technologyQp,
      next: nextPoint(technologyQp, `ещё ${technologyStep * (technologyQp + 1) - technologies}`),
    },
    currency('credits', 'Кредиты забега', state.runCredits, ' ₡', QP_CREDITS_PER_POINT, QP_CREDITS_KNEE),
    currency('research', 'Остаток очков исследований', state.researchPoints, ' ОИ', QP_RESEARCH_PER_POINT, QP_RESEARCH_KNEE),
    currency('influence', 'Влияние', state.influence, '', QP_INFLUENCE_PER_POINT, QP_INFLUENCE_KNEE),
  ];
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
    // Валюты: 1 QP за 500k кредитов, 50k 🔬, 1k влияния, а выше порога — по корню.
    currencyTerm(
      'credits', state.runCredits, QP_CREDITS_PER_POINT, QP_CREDITS_KNEE,
      perPointLabel('кредиты забега', QP_CREDITS_PER_POINT, 'кредиты забега (1 за 500 k)'),
    ),
    currencyTerm(
      'research', state.researchPoints, QP_RESEARCH_PER_POINT, QP_RESEARCH_KNEE,
      perPointLabel('остаток очков исследований', QP_RESEARCH_PER_POINT, 'остаток очков исследований (1 за 50 k)'),
    ),
    currencyTerm(
      'influence', state.influence, QP_INFLUENCE_PER_POINT, QP_INFLUENCE_KNEE,
      perPointLabel('влияние', QP_INFLUENCE_PER_POINT, 'влияние (1 за 1 k)'),
    ),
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
      label: eachLabel('новые галактики', QP_PER_GALAXY, 'новые галактики (50 за каждую)'),
      qp: (state.newGalaxies || 0) * QP_PER_GALAXY.get(),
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
  startingResearchPoints: { label: 'Стартовые очки исследований за уровень', min: 0, max: 1e15, step: 100 },
  energyProductionMultiplier: { label: 'Множитель выработки энергии', min: 1, max: 100, step: 0.05 },
  influenceMultiplier: { label: 'Множитель притока влияния', min: 1, max: 100, step: 0.05 },
  megastructureBuildTimeMultiplier: { label: 'Множитель времени постройки мегаструктур', hint: '0.5 — вдвое быстрее', min: 0.01, max: 1, step: 0.01 },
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

/** Предел одной покупки: цену без роста администратор может поставить любую, и счёт уровней шёл бы без конца. */
const MAX_LEVELS_AT_ONCE = 1000;

/**
 * Сколько уровней купят `want` нажатий и во что они обойдутся: не больше, чем хватает очков и чем осталось до
 * предела (bigplan 77). Со 123 тысячами QP до упора было полторы сотни нажатий. Можно ли купить вообще, решает
 * `canBuyPrestigeUpgrade`: тут только счёт.
 */
export function prestigeLevelsFor(
  upgradeId: PrestigeUpgradeId,
  prestige: Pick<PrestigeState, 'upgrades' | 'availableQuantumPoints'>,
  want: number,
): { levels: number; cost: number } {
  const level = prestige.upgrades[upgradeId] ?? 0;
  const { maxLevel } = PRESTIGE_UPGRADES[upgradeId];
  const left = Math.min(want, maxLevel > 0 ? maxLevel - level : Infinity, MAX_LEVELS_AT_ONCE);
  let levels = 0;
  let cost = 0;
  while (levels < left) {
    const next = cost + prestigeUpgradeCost(upgradeId, level + levels);
    if (next > prestige.availableQuantumPoints) break;
    cost = next;
    levels += 1;
  }
  return { levels, cost };
}

/** Есть ли у улучшения потолок уровней. `maxLevel: 0` — без предела. */
export function isInfinitePrestigeUpgrade(upgradeId: PrestigeUpgradeId): boolean {
  return (PRESTIGE_UPGRADES[upgradeId]?.maxLevel ?? 1) === 0;
}

/** Улучшения, которые показывает вкладка: закрытые навсегда (`unavailableReason`) — нет. */
export const shownPrestigeUpgrades = (): PrestigeUpgradeId[] =>
  (Object.keys(PRESTIGE_UPGRADES) as PrestigeUpgradeId[]).filter((id) => !PRESTIGE_UPGRADES[id].unavailableReason);

/**
 * Можно ли купить улучшение — ОДНА проверка на кнопку панели и на действие стора.
 *
 * @param achievedEndings концовки, достигнутые в этом цикле вознесения (achievedEndingIds):
 *        награда тира 4 открывается только своей концовкой. Раньше здесь стояло «проверка
 *        будет в gameStore», а стор пускал к любой награде, если открыта хоть одна концовка.
 */
export function canBuyPrestigeUpgrade(
  upgradeId: PrestigeUpgradeId,
  state: PrestigeState,
  achievedEndings: readonly EndingId[],
): { canBuy: boolean; reason?: string } {
  const upgrade = PRESTIGE_UPGRADES[upgradeId];
  if (!upgrade) {
    return { canBuy: false, reason: 'Улучшение не найдено' };
  }

  if (upgrade.unavailableReason) {
    return { canBuy: false, reason: upgrade.unavailableReason };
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

  if (upgrade.category === 'ending') {
    if (!upgrade.endingId || !achievedEndings.includes(upgrade.endingId)) {
      const name = upgrade.endingId ? GAME_ENDINGS[upgrade.endingId]?.name : undefined;
      return { canBuy: false, reason: name ? `Нужна концовка «${name}»` : 'Нужна концовка' };
    }
  }

  return { canBuy: true };
}

/** Улучшение-награда за концовку. Связь живёт в данных улучшения (`endingId`). */
export function endingRewardUpgrade(endingId: EndingId): PrestigeUpgrade | undefined {
  return Object.values(PRESTIGE_UPGRADES).find((u) => u.category === 'ending' && u.endingId === endingId);
}

/** Сумма эффектов купленных улучшений. Поля — те, что читают тик, сброс и панель. */
export interface PrestigeBonuses {
  productionMultiplier: number;
  researchMultiplier: number;
  /** Снижение расхода энергии, % (0..100). */
  energyEfficiency: number;
  /** Скидка на постройку, % (0..95). */
  buildingCostReduction: number;
  gameSpeedMultiplier: number;
  resourceRetention: number;
  startingCredits: Decimal;
  startingInfluence: Decimal;
  startingResearchPoints: Decimal;
  energyProductionMultiplier: number;
  influenceMultiplier: number;
  megastructureBuildTimeMultiplier: number;
}

const neutralBonuses = (): PrestigeBonuses => ({
  productionMultiplier: 1,
  researchMultiplier: 1,
  energyEfficiency: 0,
  buildingCostReduction: 0,
  gameSpeedMultiplier: 1,
  resourceRetention: 0,
  startingCredits: new Decimal(0),
  startingInfluence: new Decimal(0),
  startingResearchPoints: new Decimal(0),
  energyProductionMultiplier: 1,
  influenceMultiplier: 1,
  megastructureBuildTimeMultiplier: 1,
});

// Получить эффект улучшения с учетом уровня
export function getUpgradeEffect(upgradeId: PrestigeUpgradeId, level: number): PrestigeBonuses {
  const upgrade = PRESTIGE_UPGRADES[upgradeId];
  if (!upgrade || level === 0) return neutralBonuses();

  const e = upgrade.effects;
  return {
    productionMultiplier: e.productionMultiplier ? Math.pow(e.productionMultiplier, level) : 1,
    researchMultiplier: e.researchMultiplier ? Math.pow(e.researchMultiplier, level) : 1,
    energyEfficiency: (e.energyEfficiency || 0) * level,
    buildingCostReduction: (e.buildingCostReduction || 0) * level,
    gameSpeedMultiplier: e.gameSpeedMultiplier || 1,
    resourceRetention: Math.min(50, (e.resourceRetention || 0) * level), // Max 50%
    startingCredits: (e.startingCredits || new Decimal(0)).mul(level),
    startingInfluence: (e.startingInfluence || new Decimal(0)).mul(level),
    startingResearchPoints: (e.startingResearchPoints || new Decimal(0)).mul(level),
    // Одноразовые награды: уровень не степень, а флаг.
    energyProductionMultiplier: e.energyProductionMultiplier || 1,
    influenceMultiplier: e.influenceMultiplier || 1,
    megastructureBuildTimeMultiplier: e.megastructureBuildTimeMultiplier || 1,
  };
}

// Получить все активные бонусы престижа
export function getTotalPrestigeBonuses(state: PrestigeState): PrestigeBonuses {
  const totalBonuses = neutralBonuses();

  // Суммируем все купленные улучшения
  for (const [upgradeId, level] of Object.entries(state.upgrades)) {
    if (level && level > 0) {
      const effect = getUpgradeEffect(upgradeId as PrestigeUpgradeId, level);

      totalBonuses.productionMultiplier *= effect.productionMultiplier;
      totalBonuses.researchMultiplier *= effect.researchMultiplier;
      totalBonuses.energyEfficiency += effect.energyEfficiency;
      totalBonuses.buildingCostReduction += effect.buildingCostReduction;
      totalBonuses.gameSpeedMultiplier *= effect.gameSpeedMultiplier;
      totalBonuses.resourceRetention += effect.resourceRetention;
      totalBonuses.startingCredits = totalBonuses.startingCredits.add(effect.startingCredits);
      totalBonuses.startingInfluence = totalBonuses.startingInfluence.add(effect.startingInfluence);
      totalBonuses.startingResearchPoints = totalBonuses.startingResearchPoints.add(effect.startingResearchPoints);
      totalBonuses.energyProductionMultiplier *= effect.energyProductionMultiplier;
      totalBonuses.influenceMultiplier *= effect.influenceMultiplier;
      totalBonuses.megastructureBuildTimeMultiplier *= effect.megastructureBuildTimeMultiplier;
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
    totalBonuses.startingResearchPoints = totalBonuses.startingResearchPoints.mul(2);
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

/** Множители, которые применяет забег. Все 1 — бонусов нет. */
export interface PrestigeRunMultipliers {
  /** К выпуску зданий (в dtFacilities тика), вместе с переключателем ×2. */
  production: number;
  /** К приросту очков исследований. */
  research: number;
  /** К расходу энергии зданиями: 0.5 — вдвое меньше, 0 — не тратят вовсе. */
  energyConsumption: number;
  /** К выработке энергии электростанциями. */
  energyProduction: number;
  /** К притоку влияния. */
  influence: number;
  /** К цене постройки здания. */
  buildingCost: number;
  /** К времени постройки мегаструктуры. */
  megastructureBuildTime: number;
}

let runMultipliersCache: {
  upgrades: PrestigeState['upgrades'];
  fastMode: boolean;
  value: PrestigeRunMultipliers;
} | null = null;

/**
 * ЧТО ИЗ ПРЕСТИЖА ДЕЙСТВУЕТ В ЗАБЕГЕ (bigplan 59).
 *
 * До этой функции getTotalPrestigeBonuses читался только при сбросе — ради стартовых валют и
 * сохранения ресурсов. Множители производства, исследований, расхода энергии, скидка на здания
 * и «Fast Mode» в тик не попадали ни разу за историю репозитория: игрок платил QP, панель
 * показывала «Производство ×2,59», а выпуск не менялся. Тик, цена здания и очередь мегаструктур
 * читают множители ЗДЕСЬ — одна точка, чтобы показанное и применённое не разъехались.
 *
 * Кэш — по ссылке на `upgrades` и флагу ×2: тик и цена здания зовут функцию много раз в секунду,
 * а покупка улучшения всегда даёт новый объект `upgrades`. Правка параметров в редакторе игры
 * кэш сбрасывает (subscribeTuning ниже).
 */
export function prestigeRunMultipliers(prestige: PrestigeState): PrestigeRunMultipliers {
  const fastMode = Boolean(prestige.fastModeEnabled && prestige.upgrades['quantum_fast_mode']);
  if (runMultipliersCache && runMultipliersCache.upgrades === prestige.upgrades && runMultipliersCache.fastMode === fastMode) {
    return runMultipliersCache.value;
  }
  const b = getTotalPrestigeBonuses(prestige);
  const value: PrestigeRunMultipliers = {
    production: b.productionMultiplier * (fastMode ? b.gameSpeedMultiplier : 1),
    research: b.researchMultiplier,
    energyConsumption: Math.max(0, 1 - b.energyEfficiency / 100),
    energyProduction: b.energyProductionMultiplier,
    influence: b.influenceMultiplier,
    buildingCost: Math.max(0.05, 1 - b.buildingCostReduction / 100),
    megastructureBuildTime: Math.max(0.01, b.megastructureBuildTimeMultiplier),
  };
  runMultipliersCache = { upgrades: prestige.upgrades, fastMode, value };
  return value;
}

subscribeTuning(() => {
  runMultipliersCache = null;
});
