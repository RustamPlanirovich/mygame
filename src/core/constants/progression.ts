import type Decimal from 'break_eternity.js';
import type { DemonId, ResourceType, UpgradeId } from '../gameTypes';
import { D } from '../math/format.ts';
import { balanceDecimal, balanceNumber, resourceName, tuneFields, tuneRecord } from '../tuning/balance';

export const UPGRADE_DEFS: Record<
  UpgradeId,
  {
    name: string;
    description: string;
    maxLevel: number;
    baseCost: Partial<Record<ResourceType, Decimal>>;
    costFactor: number;
  }
> = {
  kernel_speed: {
    name: 'Системное Ядро: Частота',
    description: 'Ускоряет работу всех зданий (производство/потребление).',
    maxLevel: 10,
    baseCost: { energy: D(250), steel: D(8) },
    costFactor: 1.55,
  },
  logistics_bandwidth: {
    name: 'Логистика: Пропускная',
    description: 'Автопродажа, закупка и отгрузка зданий и Брокер проводят больше единиц в секунду.',
    maxLevel: 10,
    baseCost: { energy: D(220), steel: D(10) },
    costFactor: 1.55,
  },
  storage_caps: {
    name: 'Склады: Контейнеры',
    description: 'Увеличивает множитель вместимости центральной БАЗЫ для всех ресурсов (работает со складскими модулями).',
    maxLevel: 10,
    baseCost: { energy: D(200), steel: D(12) },
    costFactor: 1.55,
  },
  trade_margin: {
    name: 'Биржа: Маржа',
    description: 'Любая продажа ресурсов на рынке базы приносит больше.',
    maxLevel: 10,
    baseCost: { energy: D(180), steel: D(6) },
    costFactor: 1.55,
  },
  combat_protocols: {
    name: 'Протоколы Обороны',
    description: 'Усиляет турели и регенерацию щита.',
    maxLevel: 10,
    baseCost: { energy: D(260), steel: D(14) },
    costFactor: 1.55,
  },
  sector_expansion: {
    name: 'Сектор: Расширение',
    description: 'Увеличивает размер сетки фабрики (+2×2 клеток за уровень).',
    maxLevel: 8,
    baseCost: { energy: D(450), steel: D(40) },
    costFactor: 1.75,
  },
};

/*
 * Исследования базы: цена, рост цены и предел уровня — параметры (группа «Исследования»,
 * подгруппа — исследование). Поля становятся геттерами, upgradeCost и панели читают их как
 * раньше. Уровни, уже купленные сверх уменьшенного предела, у игрока не отнимаются.
 */
for (const [id, def] of Object.entries(UPGRADE_DEFS) as Array<[UpgradeId, (typeof UPGRADE_DEFS)[UpgradeId]]>) {
  tuneFields(def, {
    prefix: `research.${id}`,
    group: 'Исследования',
    section: def.name,
    fields: {
      maxLevel: {
        label: 'Предел уровня',
        min: 0,
        // «Сектор: Расширение» растит поле: дальше 12 уровней рендер карты начинает тяжелеть.
        max: id === 'sector_expansion' ? 12 : 100,
        int: true,
      },
      costFactor: { label: 'Рост цены за уровень', hint: 'Множитель: 1.55 — +55% за уровень', min: 1, max: 10, step: 0.01 },
    },
  });
  tuneRecord(def.baseCost, {
    prefix: `research.${id}.cost`,
    group: 'Исследования',
    section: def.name,
    label: (res) => `Цена первого уровня: ${resourceName(res)}`,
    min: 0,
    max: 1e15,
    step: 10,
  });
}

/**
 * ДЕМОНЫ — наёмная автоматизация за ⚡.
 *
 * ПРАВИЛО БАЛАНСА, ради которого здесь два вида цены. Демон, который делает за игрока
 * работу, обязан стоить дороже, чем эта работа делается руками, иначе он превращается в
 * «включил и забыл» и выключает целый слой игры. Поэтому:
 *
 *   - `energyPerSecond` — АРЕНДА: постоянная плата за то, что демон вообще подключён.
 *     Списывается в начале тика; не хватило — демон в этом тике не работает вообще
 *     (`rentPaid = false`), а не работает вполсилы.
 *   - `variableCost` — СДЕЛЬНАЯ часть: платится за каждую единицу сделанного (сожжённый
 *     мусор, сохранённая руда, докупленный вход). Именно она держит баланс: чем больше
 *     демон упрощает игру, тем больше он стоит, и на масштабе развитой базы сдельная
 *     часть всегда крупнее аренды. Числа — в DEMON_BALANCE ниже.
 *
 * Демон без сдельной части (`Oracle`) ничего не делает за игрока — он только показывает
 * цифру, поэтому там достаточно аренды.
 */
export const DEMON_DEFS: Record<
  DemonId,
  {
    name: string;
    description: string;
    energyPerSecond: Decimal;
    /** Подпись сдельной части для панели. undefined — платы за результат нет. */
    variableCost?: string;
  }
> = {
  smart_broker: {
    // Названия подпрограмм — по функции, а не по мифологии (Scens/17, §4.5).
    name: 'Брокер',
    description: 'Автопродажа излишков: сначала за ⚡, потом за 💰 кредиты.',
    energyPerSecond: D(2.0),
  },
  overclocker: {
    name: 'Разгон',
    description: 'Ускоряет заводы в 2 раза, но ест ⚡ каждую секунду.',
    energyPerSecond: D(6.0),
  },
  oracle: {
    name: 'Аналитик',
    description: 'Подсказывает, какое из доступных зданий окупится быстрее всех. Совет — в этой карточке и меткой 🔮 в «Строительстве».',
    energyPerSecond: D(2.5),
  },
  supplier: {
    name: 'Снабженец',
    description:
      'Докупает на бирже недостающие входы для ВСЕХ заводов сразу — вручную это настраивается по клетке и ресурсу.',
    energyPerSecond: D(5.0),
    variableCost: 'закупка по цене ×1.75 к рынку (ручной импорт дешевле)',
  },
  scrubber: {
    name: 'Санитар',
    description: 'Жжёт мусор и радиоактивные отходы, снимая штраф к эффективности без переработчиков на карте.',
    energyPerSecond: D(1.5),
    variableCost: '0.25 ⚡ за мусор, 6 ⚡ за радиоактивные отходы',
  },
  geologist: {
    name: 'Геолог',
    description: 'Жила расходуется на 30% медленнее: добыча прежняя, месторождение живёт дольше.',
    energyPerSecond: D(4.0),
    variableCost: '2.5 рыночной цены за каждую сохранённую единицу',
  },
  archivist: {
    name: 'Архивариус',
    description:
      'Сливает энергию сверх 95% ёмкости (та, что и так теряется) в очки исследований по грабительскому курсу.',
    energyPerSecond: D(3.0),
    variableCost: '300 ⚡ за одно 🔬, не больше 3 🔬/с',
  },
  night_shift: {
    name: 'Ночная смена',
    description:
      'Пока вас нет, база работает на 95% вместо 75%. Аренду за ночь платит из наработанной офлайн энергии.',
    energyPerSecond: D(1.0),
    variableCost: '12 ⚡/с за всё время отсутствия — только из офлайн-выработки',
  },
};

/*
 * Аренда демонов — параметры (группа «Демоны», подгруппа — демон). Подписи сдельной части
 * (`variableCost`) — текст для панели; числа в них правятся вместе с DEMON_BALANCE ниже.
 */
for (const [id, def] of Object.entries(DEMON_DEFS) as Array<[DemonId, (typeof DEMON_DEFS)[DemonId]]>) {
  tuneFields(def, {
    prefix: `demons.${id}`,
    group: 'Демоны',
    section: def.name,
    fields: {
      energyPerSecond: { label: 'Аренда', unit: '⚡/с', min: 0, max: 1e9, step: 0.5 },
    },
  });
}

/**
 * Сдельные тарифы демонов. Отдельная таблица, а не числа по месту вызова: цена — это и есть
 * весь баланс этих демонов, и она обязана быть видна одним взглядом.
 *
 * КАК ПОДБИРАЛОСЬ. Точка отсчёта — рыночная цена ресурса, а не «на глаз»: продажа даёт
 * price × tradeMult энергии за единицу, поэтому любая ставка ВЫШЕ price делает демона
 * заведомо невыгодным как источник ресурса и оставляет ему только ту роль, ради которой он
 * и заводится — снять ручную возню в обмен на энергию.
 */
export const DEMON_BALANCE = {
  /**
   * Наценка Снабженца к рыночной цене. Ручной импорт (marketPolicy на клетке) покупает по
   * price / tradeMult, то есть ДЕШЕВЛЕ рынка: настройка руками обязана оставаться выгоднее,
   * иначе панель торговых политик становится мёртвой.
   */
  SUPPLIER_PRICE_MARKUP: 1.75,
  /** Санитар: сколько отходов сгорает в секунду и по какой цене. */
  SCRUBBER_WASTE_PER_SECOND: 25,
  SCRUBBER_RADIOACTIVE_PER_SECOND: 2,
  SCRUBBER_ENERGY_PER_WASTE: 0.25,
  SCRUBBER_ENERGY_PER_RADIOACTIVE: 6,
  /** Геолог: какую долю расхода жилы он сберегает и во сколько цен обходится единица. */
  GEOLOGIST_SAVE_SHARE: 0.3,
  GEOLOGIST_PRICE_MULTIPLIER: 2.5,
  /** Архивариус: курс обмена и потолок. */
  ARCHIVIST_ENERGY_PER_RP: 300,
  ARCHIVIST_SURPLUS_THRESHOLD: 0.95,
  /**
   * Потолок конверсии. Без него поздняя энергетика (десятки тысяч ⚡/с в переполненном
   * хранилище) печатала бы науку быстрее любого числа лабораторий, то есть обнуляла бы
   * смысл строить их вообще.
   */
  ARCHIVIST_MAX_RP_PER_SECOND: 3,
  /** Ночная смена: эффективность офлайна при полной оплате и её ставка за секунду. */
  NIGHT_SHIFT_EFFICIENCY: 0.95,
  NIGHT_SHIFT_ENERGY_PER_SECOND: 12,
};

// Сдельные тарифы — параметры той же группы «Демоны»: поля таблицы становятся геттерами.
tuneFields(DEMON_BALANCE, {
  prefix: 'demons.balance',
  group: 'Демоны',
  section: 'Сдельные тарифы',
  fields: {
    SUPPLIER_PRICE_MARKUP: {
      label: 'Снабженец: наценка к рыночной цене',
      hint: 'Множитель: ручной импорт должен оставаться дешевле',
      min: 1,
      max: 100,
      step: 0.05,
    },
    SCRUBBER_WASTE_PER_SECOND: { label: 'Санитар: мусора сжигает', unit: '/с', min: 0, max: 1e9, step: 1 },
    SCRUBBER_RADIOACTIVE_PER_SECOND: { label: 'Санитар: радиоактивных отходов сжигает', unit: '/с', min: 0, max: 1e9, step: 0.5 },
    SCRUBBER_ENERGY_PER_WASTE: { label: 'Санитар: энергия за единицу мусора', unit: '⚡', min: 0, max: 1e6, step: 0.05 },
    SCRUBBER_ENERGY_PER_RADIOACTIVE: {
      label: 'Санитар: энергия за единицу радиоактивных отходов',
      unit: '⚡',
      min: 0,
      max: 1e6,
      step: 0.5,
    },
    GEOLOGIST_SAVE_SHARE: { label: 'Геолог: какую долю расхода жилы сберегает', min: 0, max: 1, step: 0.05 },
    GEOLOGIST_PRICE_MULTIPLIER: {
      label: 'Геолог: цена сохранённой единицы',
      hint: 'В рыночных ценах ресурса',
      min: 0,
      max: 100,
      step: 0.1,
    },
    ARCHIVIST_ENERGY_PER_RP: { label: 'Архивариус: энергии за одно очко исследований', unit: '⚡', min: 1, max: 1e9, step: 10 },
    ARCHIVIST_SURPLUS_THRESHOLD: {
      label: 'Архивариус: порог заполнения хранилища',
      hint: 'Доля ёмкости, сверх которой энергия идёт в науку',
      min: 0,
      max: 1,
      step: 0.01,
    },
    ARCHIVIST_MAX_RP_PER_SECOND: { label: 'Архивариус: потолок очков исследований', unit: '/с', min: 0, max: 1e6, step: 0.5 },
    NIGHT_SHIFT_EFFICIENCY: { label: 'Ночная смена: эффективность офлайна', min: 0, max: 1, step: 0.01 },
    NIGHT_SHIFT_ENERGY_PER_SECOND: { label: 'Ночная смена: плата за секунду отсутствия', unit: '⚡/с', min: 0, max: 1e6, step: 0.5 },
  },
});

/*
 * Коэффициенты формул исследований — параметры группы «Исследования». Decimal-коэффициенты
 * без правки отдают те же экземпляры `D('0.10')`, что стояли в формулах, — арифметика
 * тождественна прежней (см. core/tuning/balance.ts).
 */
const TRADE_MARGIN_PER_LEVEL = balanceNumber({
  key: 'research.trade_margin.per_level',
  group: 'Исследования',
  section: UPGRADE_DEFS.trade_margin.name,
  label: 'Прибавка к выручке биржи за уровень',
  hint: 'Доля: 0.05 — +5% за уровень',
  default: 0.05,
  min: 0,
  max: 10,
  step: 0.01,
});
const STORAGE_CAPS_PER_LEVEL = balanceDecimal(
  {
    key: 'research.storage_caps.per_level',
    group: 'Исследования',
    section: UPGRADE_DEFS.storage_caps.name,
    label: 'Прибавка к вместимости базы за уровень',
    hint: 'Доля: 0.1 — +10% за уровень',
    default: 0.1,
    min: 0,
    max: 10,
    step: 0.01,
  },
  D('0.10'),
);
const STORAGE_CAPS_PER_QUBIT = balanceDecimal(
  {
    key: 'research.storage_caps.per_qubit',
    group: 'Исследования',
    section: UPGRADE_DEFS.storage_caps.name,
    label: 'Прибавка к вместимости за каждый кубит',
    hint: 'Доля: 0.02 — +2% за кубит',
    default: 0.02,
    min: 0,
    max: 10,
    step: 0.005,
  },
  D('0.02'),
);
const KERNEL_SPEED_PER_LEVEL = balanceNumber({
  key: 'research.kernel_speed.per_level',
  group: 'Исследования',
  section: UPGRADE_DEFS.kernel_speed.name,
  label: 'Ускорение зданий за уровень',
  hint: 'Доля: 0.05 — +5% за уровень',
  default: 0.05,
  min: 0,
  max: 10,
  step: 0.01,
});
const KERNEL_SPEED_PER_QUBIT = balanceNumber({
  key: 'research.kernel_speed.per_qubit',
  group: 'Исследования',
  section: UPGRADE_DEFS.kernel_speed.name,
  label: 'Ускорение зданий за каждый кубит',
  hint: 'Доля: 0.02 — +2% за кубит',
  default: 0.02,
  min: 0,
  max: 10,
  step: 0.005,
});
const OVERCLOCKER_SPEED = balanceNumber({
  key: 'demons.overclocker.speed_multiplier',
  group: 'Демоны',
  section: DEMON_DEFS.overclocker.name,
  label: 'Во сколько раз ускоряет заводы',
  default: 2,
  min: 1,
  max: 100,
  step: 0.1,
});
const BANDWIDTH_BASE = balanceDecimal(
  {
    key: 'research.logistics_bandwidth.base',
    group: 'Исследования',
    section: UPGRADE_DEFS.logistics_bandwidth.name,
    label: 'Базовая пропускная способность линий',
    default: 6,
    min: 0,
    max: 1e9,
    step: 1,
  },
  D(6),
);
const BANDWIDTH_PER_LEVEL = balanceDecimal(
  {
    key: 'research.logistics_bandwidth.per_level',
    group: 'Исследования',
    section: UPGRADE_DEFS.logistics_bandwidth.name,
    label: 'Прибавка пропускной способности за уровень',
    hint: 'Доля: 0.25 — +25% за уровень',
    default: 0.25,
    min: 0,
    max: 10,
    step: 0.05,
  },
  D('0.25'),
);
const COMBAT_PER_LEVEL = balanceDecimal(
  {
    key: 'research.combat_protocols.per_level',
    group: 'Исследования',
    section: UPGRADE_DEFS.combat_protocols.name,
    label: 'Усиление обороны за уровень',
    hint: 'Доля: 0.1 — +10% за уровень',
    default: 0.1,
    min: 0,
    max: 10,
    step: 0.01,
  },
  D('0.10'),
);
const COMBAT_PER_QUBIT = balanceDecimal(
  {
    key: 'research.combat_protocols.per_qubit',
    group: 'Исследования',
    section: UPGRADE_DEFS.combat_protocols.name,
    label: 'Усиление обороны за каждый кубит',
    hint: 'Доля: 0.02 — +2% за кубит',
    default: 0.02,
    min: 0,
    max: 10,
    step: 0.005,
  },
  D('0.02'),
);

export const upgradeCost = (id: UpgradeId, level: number) => {
  const def = UPGRADE_DEFS[id];
  const cost: Partial<Record<ResourceType, Decimal>> = {};
  for (const [res, base] of Object.entries(def.baseCost)) {
    cost[res as ResourceType] = D(base).mul(Math.pow(def.costFactor, level));
  }
  return cost;
};

export const computeTradeMultiplier = (levels: Record<UpgradeId, number>) =>
  1 + TRADE_MARGIN_PER_LEVEL.get() * (levels.trade_margin ?? 0);

export const computeCapsMultiplier = (levels: Record<UpgradeId, number>, qubits: Decimal) => {
  const l = levels.storage_caps ?? 0;
  return D(1).add(STORAGE_CAPS_PER_LEVEL.dec().mul(l)).add(STORAGE_CAPS_PER_QUBIT.dec().mul(qubits));
};

export const computeSpeedMultiplier = (levels: Record<UpgradeId, number>, qubits: Decimal, overclockerActive: boolean) => {
  const l = levels.kernel_speed ?? 0;
  const base = 1 + KERNEL_SPEED_PER_LEVEL.get() * l + KERNEL_SPEED_PER_QUBIT.get() * Number(qubits.toString());
  return base * (overclockerActive ? OVERCLOCKER_SPEED.get() : 1);
};

export const computeBandwidth = (levels: Record<UpgradeId, number>) => {
  const l = levels.logistics_bandwidth ?? 0;
  return BANDWIDTH_BASE.dec().mul(D(1).add(BANDWIDTH_PER_LEVEL.dec().mul(l)));
};

export const computeCombatMultiplier = (levels: Record<UpgradeId, number>, qubits: Decimal) => {
  const l = levels.combat_protocols ?? 0;
  return D(1).add(COMBAT_PER_LEVEL.dec().mul(l)).add(COMBAT_PER_QUBIT.dec().mul(qubits));
};
