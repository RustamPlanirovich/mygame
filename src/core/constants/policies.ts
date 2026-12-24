import type { Policy, PolicyCategory, PolicyId, TechnologyId } from '../gameTypes';
import { D } from '../math/format';
import { technologyLabel } from '../i18n/label';
import { balanceNumber, tuneFields } from '../tuning/balance';

/**
 * Как часто в среднем срабатывают «случайные» политики, с. Здесь, а не в policyEffects: карточка
 * писала «шанс», не называя его, а раз в десять минут при содержании 1,6/с — это 960 влияния, и
 * решать без этого числа не о чем (bigplan 71). Шаг берёт из этих же чисел свой шанс в секунду.
 */
export const FREE_TECH_EVERY_SECONDS = 600;
export const RESEARCH_BONUS_EVERY_SECONDS = 120;

/**
 * Дороже какой технологии «Инновации» не дарят (bigplan 72). Без предела подешевевшая политика стала бы
 * бесплатным исследованием: раз в десять минут — любая технология, хоть за пятьдесят миллионов очков.
 * Предел привязан к своим лабораториям, поэтому политика ускоряет науку не больше чем на 150 %
 * (15 минут работы за 10), какой бы ни была глава.
 */
export const FREE_TECH_LAB_MINUTES = balanceNumber({
  key: 'policy.free_tech_lab_minutes',
  group: 'Политики',
  section: 'Инновации',
  label: 'Предел подарка: сколько минут работы лабораторий',
  hint: 'Технологии дороже не дарятся; нет подходящей — игрок получает столько же минут очками',
  unit: 'мин',
  default: 15,
  min: 0,
  max: 1e6,
  step: 1,
});

/*
 * СОДЕРЖАНИЕ (bigplan 72). Стоило 2 % цены включения в секунду: самая дешёвая политика брала 1,5–2/с при
 * 0,2/с с центра, то есть просила десять центров, и стартовых пятисот влияния хватало на три минуты.
 * Теперь политику за 80–100 влияния держит один Политический Центр первого уровня, за 120–150 — два,
 * средние (180–400) — центры, прокачанные до 3–8 уровней в сумме. Содержание растёт быстрее цены:
 * 0,2 % цены в секунду у дешёвых, 0,4 % у средних, 0,6 % у «Временного ускорителя», — дорогие остаются
 * роскошью. Порядок «дороже включить — дороже держать» сторожит policies.test.ts.
 */

// All available policies in the game
export const POLICIES: Record<PolicyId, Policy> = {
  // ============ PRODUCTION POLICIES (10) ============
  overtime: {
    id: 'overtime',
    name: 'Сверхурочная работа',
    description: '+30% производства всех ресурсов и выработки электростанций, но +50% потребления энергии',
    category: 'production',
    influenceCost: 100,
    influenceUpkeep: 0.2,
    effects: {
      productionMultiplier: 1.3,
      energyConsumptionMultiplier: 1.5,
    },
    risks: ['Высокая нагрузка на энергосистему'],
  },

  production_efficiency: {
    id: 'production_efficiency',
    name: 'Эффективность производства',
    description: '-20% сырья и энергии на единицу продукции, но -10% скорость производства, у электростанций тоже',
    category: 'production',
    influenceCost: 80,
    influenceUpkeep: 0.15,
    effects: {
      productionMultiplier: 0.9,
      specialEffect: 'reduces_consumption_20',
    },
  },

  gas_synthesis: {
    id: 'gas_synthesis',
    name: 'Газовый синтез',
    description: 'Газовые электростанции теперь производят бензин в качестве побочного продукта',
    category: 'production',
    influenceCost: 150,
    influenceUpkeep: 0.35,
    prerequisites: ['gas_power'],
    effects: {
      specialEffect: 'gas_power_produces_gasoline',
    },
  },

  double_silicon: {
    id: 'double_silicon',
    name: 'Двойной кремний',
    // Ресурса `silicon` в игре нет; кремниевая цепочка — sand -> semiconductors -> ИС.
    description: '+100% выпуска полупроводников, но +50% потребления энергии',
    category: 'production',
    influenceCost: 200,
    influenceUpkeep: 0.6,
    prerequisites: ['semiconductors'],
    effects: {
      specialEffect: 'double_silicon_production',
      energyConsumptionMultiplier: 1.5,
    },
  },

  smart_production: {
    id: 'smart_production',
    name: 'Умное производство',
    description: 'Автоматически останавливает убыточные производства',
    category: 'production',
    influenceCost: 250,
    influenceUpkeep: 0.8,
    prerequisites: ['automation'],
    effects: {
      specialEffect: 'auto_stop_unprofitable',
    },
  },

  waste_recycling: {
    id: 'waste_recycling',
    name: 'Переработка отходов',
    description: '10% израсходованных материалов возвращается обратно',
    category: 'production',
    influenceCost: 180,
    influenceUpkeep: 0.5,
    prerequisites: ['advanced_processing'],
    effects: {
      specialEffect: 'recycle_10_percent',
    },
  },

  robotization: {
    id: 'robotization',
    name: 'Роботизация',
    description: 'Каждый робот добавляет +5% к производству всех ресурсов',
    category: 'production',
    influenceCost: 300,
    influenceUpkeep: 1,
    prerequisites: ['robotics'],
    effects: {
      specialEffect: 'robots_boost_production',
    },
  },

  mass_production: {
    id: 'mass_production',
    name: 'Массовое производство',
    description: '+20% производство всех ресурсов и выработка электростанций, но сырья и энергии на единицу продукции на 10% больше',
    category: 'production',
    influenceCost: 150,
    influenceUpkeep: 0.35,
    effects: {
      productionMultiplier: 1.2,
      specialEffect: 'quality_penalty_10',
    },
  },

  industrial_revolution: {
    id: 'industrial_revolution',
    name: 'Промышленная революция',
    description: '+15% производство всех ресурсов',
    category: 'production',
    influenceCost: 200,
    influenceUpkeep: 0.6,
    prerequisites: ['advanced_processing'],
    effects: {
      productionMultiplier: 1.15,
    },
  },

  chain_optimization: {
    id: 'chain_optimization',
    name: 'Оптимизация цепочек',
    description: '-15% время производства в производственных цепочках',
    category: 'production',
    influenceCost: 250,
    influenceUpkeep: 0.8,
    prerequisites: ['automation'],
    effects: {
      specialEffect: 'production_speed_15',
    },
  },

  // ============ ENERGY POLICIES (6) ============
  energy_saving: {
    id: 'energy_saving',
    name: 'Энергосбережение',
    description: '-30% потребление энергии, но -20% производство всех ресурсов и выработка электростанций',
    category: 'energy',
    influenceCost: 100,
    influenceUpkeep: 0.2,
    effects: {
      energyConsumptionMultiplier: 0.7,
      productionMultiplier: 0.8,
    },
  },

  energy_priority: {
    id: 'energy_priority',
    name: 'Приоритет энергии',
    description: 'Электростанции +50% производства, но +100% стоимость постройки',
    category: 'energy',
    influenceCost: 200,
    influenceUpkeep: 0.6,
    effects: {
      specialEffect: 'power_plants_boost_50',
      buildingCostMultiplier: 2.0,
    },
  },

  backup_energy: {
    id: 'backup_energy',
    name: 'Резервная энергия',
    description: 'Энергохранилища +100% емкость',
    category: 'energy',
    influenceCost: 150,
    influenceUpkeep: 0.35,
    effects: {
      specialEffect: 'energy_storage_double',
    },
  },

  atomic_boost: {
    id: 'atomic_boost',
    name: 'Атомный форсаж',
    description: 'Атомные электростанции +200% производства',
    category: 'energy',
    influenceCost: 300,
    influenceUpkeep: 1,
    prerequisites: ['nuclear_power'],
    effects: {
      specialEffect: 'nuclear_boost_200',
    },
  },

  solar_grid: {
    id: 'solar_grid',
    name: 'Солнечная сеть',
    description: 'Солнечные панели +50% производства энергии',
    category: 'energy',
    influenceCost: 120,
    influenceUpkeep: 0.25,
    prerequisites: ['solar_panels'],
    effects: {
      specialEffect: 'solar_boost_50',
    },
  },

  energy_independence: {
    id: 'energy_independence',
    name: 'Энергетическая независимость',
    // Потерь при передаче в игре нет — сеть бинарная, здание либо запитано, либо нет.
    // Единственная настоящая потеря энергии — дефицит, режущий всё производство.
    description: 'Просадка производства при нехватке энергии вдвое слабее',
    category: 'energy',
    influenceCost: 250,
    influenceUpkeep: 0.8,
    effects: {
      specialEffect: 'reduce_energy_loss',
    },
  },

  // ============ ECONOMIC POLICIES (6) ============
  free_market: {
    id: 'free_market',
    name: 'Свободный рынок',
    description: 'Продажа ресурсов на рынке базы дороже на 25%, покупка дорожает вслед за ней',
    category: 'economic',
    influenceCost: 150,
    influenceUpkeep: 0.35,
    effects: {
      /*
       * Было 0.8 при описании «цены -20%, выгоднее покупать». В сторе множитель работает
       * в одну сторону для обеих операций: выручка `price * tradeMult` (gameStore ~3385),
       * закупка `price / tradeMult` (~3441). То есть 0.8 делало продажу на 20% хуже И
       * закупку на 25% дороже — политика была строго вредной, хотя стоила 150 влияния
       * и содержание. Значение >1 — единственное, что соответствует названию.
       *
       * Удешевление закупки уступило правилу «покупка всегда дороже продажи» (marketPrice.ts):
       * вместе они давали прибыль за круг «купил — продал» (аудит 12.2026, п. 27).
       */
      tradePriceMultiplier: 1.25,
    },
  },

  export_economy: {
    id: 'export_economy',
    name: 'Экспортная экономика',
    description: 'Продажа ресурсов приносит +30% кредитов, покупка дорожает вслед за ней',
    category: 'economic',
    influenceCost: 180,
    influenceUpkeep: 0.5,
    effects: {
      specialEffect: 'export_bonus_30',
    },
  },

  tax_benefits: {
    id: 'tax_benefits',
    name: 'Налоговые льготы',
    description: 'Стоимость постройки зданий -15%',
    category: 'economic',
    influenceCost: 200,
    influenceUpkeep: 0.6,
    effects: {
      buildingCostMultiplier: 0.85,
    },
  },

  bitcoin_boom: {
    id: 'bitcoin_boom',
    name: 'Биткоин-бум',
    description: 'Биткоин-фермы и майнинг-риги производят +100% кредитов',
    category: 'economic',
    influenceCost: 250,
    influenceUpkeep: 0.8,
    effects: {
      specialEffect: 'bitcoin_farm_double',
    },
  },

  credit_program: {
    id: 'credit_program',
    name: 'Кредитная программа',
    description: '+10 кредитов в секунду пассивно',
    category: 'economic',
    influenceCost: 300,
    influenceUpkeep: 1,
    effects: {
      creditsPerSecond: D(10),
    },
  },

  trade_routes: {
    id: 'trade_routes',
    name: 'Торговые пути',
    description: 'Межгалактическая торговля дешевле на 25%',
    category: 'economic',
    influenceCost: 500,
    influenceUpkeep: 2,
    prerequisites: ['intergalactic_gates'],
    effects: {
      specialEffect: 'intergalactic_trade_discount',
    },
  },

  // ============ SCIENCE POLICIES (4) ============
  scientific_breakthrough: {
    id: 'scientific_breakthrough',
    name: 'Научный прорыв',
    description: '+50% производства очков исследований',
    category: 'science',
    influenceCost: 200,
    influenceUpkeep: 0.6,
    effects: {
      researchMultiplier: 1.5,
    },
  },

  quantum_computing: {
    id: 'quantum_computing',
    name: 'Квантовые вычисления',
    description: 'Квантовые компьютеры: +100% очков исследований',
    category: 'science',
    influenceCost: 300,
    influenceUpkeep: 1,
    prerequisites: ['quantum_tech'],
    effects: {
      specialEffect: 'quantum_computer_double',
    },
  },

  experimental_science: {
    id: 'experimental_science',
    name: 'Экспериментальная наука',
    description: '+100% очков исследований',
    category: 'science',
    influenceCost: 250,
    influenceUpkeep: 0.8,
    effects: {
      researchMultiplier: 2.0,
    },
  },

  academic_freedom: {
    id: 'academic_freedom',
    name: 'Академическая свобода',
    description: `Разовый бонус очков исследований в среднем раз в ${RESEARCH_BONUS_EVERY_SECONDS / 60} минуты: минута выпуска лабораторий, но не меньше 50`,
    category: 'science',
    influenceCost: 150,
    influenceUpkeep: 0.35,
    effects: {
      specialEffect: 'random_research_bonus',
    },
  },

  // ============ MILITARY POLICIES (4) ============
  military_economy: {
    id: 'military_economy',
    name: 'Военная экономика',
    description: 'Производство оружия и военных ресурсов +50%',
    category: 'military',
    influenceCost: 250,
    influenceUpkeep: 0.8,
    prerequisites: ['advanced_weapons'],
    effects: {
      specialEffect: 'military_production_50',
    },
  },

  defense_reinforcement: {
    id: 'defense_reinforcement',
    name: 'Укрепление обороны',
    description: 'Турели стреляют вдвое сильнее, щит базы вдвое прочнее, платформы получают вдвое меньше урона',
    category: 'military',
    influenceCost: 300,
    influenceUpkeep: 1,
    prerequisites: ['defense_systems'],
    effects: {
      specialEffect: 'defense_double',
    },
  },

  aggressive_expansion: {
    id: 'aggressive_expansion',
    name: 'Агрессивная экспансия',
    description: '+50% урона по врагам',
    category: 'military',
    influenceCost: 350,
    influenceUpkeep: 1.3,
    effects: {
      specialEffect: 'damage_boost_50',
    },
  },

  peaceful_coexistence: {
    id: 'peaceful_coexistence',
    name: 'Мирное сосуществование',
    description: 'Меньше нападений демонов, но -30% военное производство',
    category: 'military',
    influenceCost: 200,
    influenceUpkeep: 0.6,
    effects: {
      specialEffect: 'reduce_demon_attacks',
    },
  },

  // ============ SPACE POLICIES (1) ============
  terraforming: {
    id: 'terraforming',
    name: 'Терраформирование',
    description: 'Новые планеты дают дополнительные ресурсы',
    category: 'space',
    influenceCost: 500,
    influenceUpkeep: 2,
    prerequisites: ['advanced_colonies'],
    effects: {
      specialEffect: 'planet_bonus_resources',
    },
  },

  // ============ SPECIAL POLICIES (6) ============
  eco_friendly: {
    id: 'eco_friendly',
    name: 'Экологичность',
    description: 'Мусор автоматически перерабатывается',
    category: 'special',
    influenceCost: 250,
    influenceUpkeep: 0.8,
    effects: {
      specialEffect: 'auto_recycle_waste',
    },
  },

  innovations: {
    id: 'innovations',
    name: 'Инновации',
    // Геттер, а не строка: предел правится в редакторе, и описание обязано называть действующий.
    get description() {
      return `Открывает бесплатно, в среднем раз в ${FREE_TECH_EVERY_SECONDS / 60} минут, случайную технологию не дороже ${FREE_TECH_LAB_MINUTES.get()} минут работы ваших лабораторий. Если такой нет — приносит эти очки исследований`;
    },
    category: 'special',
    influenceCost: 400,
    influenceUpkeep: 1.6,
    effects: {
      specialEffect: 'random_tech_unlock',
    },
  },

  megaprojects: {
    id: 'megaprojects',
    name: 'Мегапроекты',
    description: 'Разблокирует уникальные мегаструктуры',
    category: 'special',
    influenceCost: 600,
    influenceUpkeep: 3,
    prerequisites: ['megastructures'],
    effects: {
      specialEffect: 'unlock_megastructures',
    },
  },

  time_accelerator: {
    id: 'time_accelerator',
    name: 'Временной ускоритель',
    description: '+20% скорость игры, но огромные затраты энергии и влияния',
    category: 'special',
    influenceCost: 1000,
    influenceUpkeep: 6,
    prerequisites: ['time_control'],
    effects: {
      specialEffect: 'game_speed_20',
      energyConsumptionMultiplier: 2.0,
    },
    risks: ['Огромное потребление энергии и влияния'],
  },

  quantum_stability: {
    id: 'quantum_stability',
    name: 'Квантовая стабильность',
    description: 'Меньше случайных событий, более предсказуемая игра',
    category: 'special',
    influenceCost: 300,
    influenceUpkeep: 1,
    prerequisites: ['quantum_tech'],
    effects: {
      specialEffect: 'reduce_random_events',
    },
  },

  divine_machine: {
    id: 'divine_machine',
    name: 'Божественная машина',
    description: 'Финальная политика: небольшие бонусы ко всем параметрам',
    category: 'special',
    influenceCost: 2000,
    influenceUpkeep: 12,
    prerequisites: ['galactic_rule'],
    effects: {
      productionMultiplier: 1.1,
      researchMultiplier: 1.1,
      energyProductionMultiplier: 1.1,
      specialEffect: 'divine_machine_all_bonus',
    },
  },
};

/*
 * Цена активации, содержание и множители эффектов политик — параметры (группа «Политики»,
 * подгруппа — политика). Поля становятся геттерами: агрегатор эффектов (policyEffects) и
 * панель политик читают их как раньше. Описания политик — текст («+30% производства») и за
 * правкой чисел сами не следуют. Множители по отдельным зданиям не выносятся: их подпись —
 * id здания, а сырой id в редакторе — ровно то, от чего правило подписей защищает интерфейс.
 */
// Снизу не ноль: нулевой множитель агрегатор считает негодным и берёт 1, то есть редактор
// обещал «выключить производство», а не менялось ничего (аудит 12.2026, п. 199).
const MULTIPLIER = { min: 0.01, max: 100, step: 0.05 } as const;
for (const policy of Object.values(POLICIES)) {
  tuneFields(policy, {
    prefix: `policies.${policy.id}`,
    group: 'Политики',
    section: policy.name,
    fields: {
      influenceCost: { label: 'Цена активации', unit: 'влияния', min: 0, max: 1e12, step: 10 },
      influenceUpkeep: { label: 'Содержание', unit: 'влияния/с', min: 0, max: 1e9, step: 0.05 },
    },
  });
  tuneFields(policy.effects, {
    prefix: `policies.${policy.id}.effect`,
    group: 'Политики',
    section: policy.name,
    fields: {
      productionMultiplier: { label: 'Множитель производства', ...MULTIPLIER },
      energyConsumptionMultiplier: { label: 'Множитель расхода энергии', ...MULTIPLIER },
      energyProductionMultiplier: { label: 'Множитель выработки энергии', ...MULTIPLIER },
      buildingCostMultiplier: { label: 'Множитель цены зданий', ...MULTIPLIER, min: 0.01 },
      researchMultiplier: { label: 'Множитель исследований', ...MULTIPLIER },
      tradePriceMultiplier: { label: 'Множитель цен биржи', ...MULTIPLIER, min: 0.01 },
      creditsPerSecond: { label: 'Кредиты в секунду', unit: '₡/с', min: 0, max: 1e12, step: 1 },
    },
  });
}

/** Число влияния в отказе: целым, «1 000», а не «1.00K». */
const wholeInfluence = (value: number): string => Math.floor(value).toLocaleString('ru-RU');

/** Каких технологий не хватает политике: карточка ставит их ссылками (bigplan 73). */
export const missingTechnologies = (policy: Policy, unlocked: Record<string, boolean>): TechnologyId[] =>
  (policy.prerequisites ?? []).filter((techId) => !unlocked[techId]);

/**
 * Почему политику нельзя включить — все причины сразу, самая долгая первой (bigplan 73).
 *
 * Раньше проверка останавливалась на влиянии: игрок копил 1 000–2 000 на «Временной ускоритель» и только
 * потом узнавал, что нет технологии. Влияние — последнее, на что стоит тратить время, поэтому и в списке
 * оно последнее.
 */
export function policyObstacles(
  policyId: PolicyId,
  currentInfluence: number,
  unlockedTechnologies: Record<string, boolean>,
  activePolicies: PolicyId[],
  maxActivePolicies: number
): string[] {
  const policy = POLICIES[policyId];
  if (activePolicies.includes(policyId)) return ['Политика уже активна'];

  const missing = missingTechnologies(policy, unlockedTechnologies);
  return [
    missing.length > 0 &&
      `${missing.length > 1 ? 'Нужны технологии' : 'Нужна технология'}: ${missing.map((id) => `«${technologyLabel(id)}»`).join(', ')}`,
    activePolicies.length >= maxActivePolicies &&
      `Заняты все места (${activePolicies.length} из ${maxActivePolicies}): сначала отключите одну из политик`,
    currentInfluence < policy.influenceCost &&
      `Не хватает влияния: ${wholeInfluence(currentInfluence)} из ${wholeInfluence(policy.influenceCost)}`,
  ].filter((reason): reason is string => !!reason);
}

/** Можно ли включить политику; `reason` — все причины отказа одной строкой. */
export function canActivatePolicy(
  ...args: Parameters<typeof policyObstacles>
): { can: boolean; reason?: string } {
  const reasons = policyObstacles(...args);
  return reasons.length === 0 ? { can: true } : { can: false, reason: reasons.join('. ') };
}

// Get policies by category
export function getPoliciesByCategory(category: PolicyCategory): Policy[] {
  return Object.values(POLICIES).filter(p => p.category === category);
}
