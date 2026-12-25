/**
 * ЗАГРЯЗНЕНИЕ — подсистема тика как чистая функция (bigplan.md, пункт 22).
 *
 * Была врезана прямо в `tick` (~90 строк из 3400 внутри одного `set`). Вынос сюда даёт
 * три вещи, которых внутри тика не было и быть не могло:
 *
 *  1. её можно ПРОТЕСТИРОВАТЬ, не заводя весь стор;
 *  2. видно, что она читает: сетка, здания, эффекты политик — и ничего больше;
 *  3. она возвращает ИСХОДНУЮ ссылку, когда ничего не изменилось, а внутри тика на её
 *     месте безусловно создавался новый объект `{...state.pollution}` — 20 раз в секунду,
 *     то есть каждый подписчик загрязнения перерисовывался всегда, даже на пустой базе.
 *
 * ЧАСТОТА. Вызывается раз в секунду, а не 20 (см. tickSchedule): мусор копится единицами
 * в секунду, и считать его 20 раз ради одной и той же цифры незачем. `dt` при этом
 * передаётся накопленный за интервал, поэтому итог за минуту не меняется.
 */

import Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { Building, PollutionState } from '../gameTypes';
import { getEvolutionMultiplier } from '../constants/buildingEvolutions';
import { balanceNumber } from '../tuning/balance';

export interface PollutionInput {
  /** Здания с посчитанным множителем близости — то же, что использует производство. */
  buildings: readonly Building[];
  /** Клетки: `"x,y"` → id здания. */
  tiles: Record<string, string>;
  /** Уровни эволюции по клеткам: усиливают переработку. */
  tileEvolutionLevels?: Record<string, number>;
  /** Секунды, прошедшие с прошлого запуска подсистемы. */
  dt: number;
  /** Политика «автопереработка»: вдвое меньше отходов. */
  autoRecycleWaste: boolean;
  /**
   * Парки и ботанические сады (bigplan 52): множитель ОБЫЧНЫХ отходов, меньше единицы — меньше
   * мусора. Радиоактивные не трогает: зелёная зона не дезактивирует уран. Не задан — 1.
   */
  cultureWasteMultiplier?: number;
}

/** Разбор ключа клетки. Локальный, чтобы модуль не зависел от стора. */
function parseKey(key: string): { x: number; y: number } | null {
  const comma = key.indexOf(',');
  if (comma === -1) return null;
  const x = Number(key.slice(0, comma));
  const y = Number(key.slice(comma + 1));
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

const RECYCLER_ID = 'recycler_mk1';
/** Яркость зоны переработчика на карте — оформление, а не баланс, поэтому не параметр. */
const RECYCLER_INTENSITY = 0.8;

/*
 * Числа загрязнения правит администратор (группа «Загрязнение»). Читаются в момент шага —
 * правка доходит до открытой вкладки на следующей секунде.
 */
const GROUP = 'Загрязнение';

const WASTE_PER_OUTPUT = balanceNumber({
  key: 'pollution.waste_per_output',
  group: GROUP,
  section: 'Отходы',
  label: 'Мусор от выпуска производственных зданий',
  hint: 'Доля суммарного выпуска: 0.01 — единица мусора на сотню продукции',
  default: 0.01,
  min: 0,
  max: 10,
  step: 0.001,
});
const RADIOACTIVE_PER_SECOND = balanceNumber({
  key: 'pollution.radioactive_per_second',
  group: GROUP,
  section: 'Отходы',
  label: 'Радиоактивные отходы от ядерного здания',
  unit: '/с',
  default: 0.05,
  min: 0,
  max: 100,
  step: 0.01,
});
const AUTO_RECYCLE_FACTOR = balanceNumber({
  key: 'pollution.auto_recycle_factor',
  group: GROUP,
  section: 'Отходы',
  label: 'Отходы при политике «автопереработка»',
  hint: 'Множитель: 0.5 — вдвое меньше',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});
const RECYCLER_POWER = balanceNumber({
  key: 'pollution.recycler_power',
  group: GROUP,
  section: 'Переработчик',
  label: 'Сколько мусора снимает один переработчик',
  unit: '/с',
  default: 2,
  min: 0,
  max: 10000,
  step: 0.5,
});
const RECYCLER_RADIUS = balanceNumber({
  key: 'pollution.recycler_radius',
  group: GROUP,
  section: 'Переработчик',
  label: 'Радиус зоны переработчика',
  unit: 'клеток',
  default: 3,
  min: 0,
  max: 20,
  int: true,
});
const WASTE_PENALTY_STEP = balanceNumber({
  key: 'pollution.waste_penalty_step',
  group: GROUP,
  section: 'Штраф к эффективности',
  label: 'Мусор на одну ступень штрафа',
  default: 1000,
  min: 1,
  max: 1e9,
  step: 100,
});
const WASTE_PENALTY = balanceNumber({
  key: 'pollution.waste_penalty',
  group: GROUP,
  section: 'Штраф к эффективности',
  label: 'Штраф за ступень мусора',
  hint: 'Доля: 0.05 — минус 5% эффективности',
  default: 0.05,
  min: 0,
  max: 1,
  step: 0.01,
});
const RADIOACTIVE_PENALTY_STEP = balanceNumber({
  key: 'pollution.radioactive_penalty_step',
  group: GROUP,
  section: 'Штраф к эффективности',
  label: 'Радиоактивные отходы на одну ступень штрафа',
  default: 500,
  min: 1,
  max: 1e9,
  step: 50,
});
const RADIOACTIVE_PENALTY = balanceNumber({
  key: 'pollution.radioactive_penalty',
  group: GROUP,
  section: 'Штраф к эффективности',
  label: 'Штраф за ступень радиоактивных отходов',
  hint: 'Доля: 0.1 — минус 10% эффективности',
  default: 0.1,
  min: 0,
  max: 1,
  step: 0.01,
});
const MIN_EFFICIENCY = balanceNumber({
  key: 'pollution.min_efficiency',
  group: GROUP,
  section: 'Штраф к эффективности',
  label: 'Нижний предел эффективности от загрязнения',
  hint: 'Доля: 0.1 — база не падает ниже 10%',
  default: 0.1,
  min: 0,
  max: 1,
  step: 0.01,
});

/**
 * Штраф к эффективности от накопленных отходов: −5% за каждую 1000 мусора и −10% за каждые
 * 500 радиоактивных, но не ниже 10%.
 *
 * Вынесено из stepPollution отдельной функцией, потому что мусор снимает не только
 * переработчик: демон-Санитар жжёт отходы ПОСЛЕ шага загрязнения (ему нужна энергия базы,
 * которой у чистой функции нет), и пересчитать штраф он обязан по этой же формуле. Второй
 * экземпляр формулы разошёлся бы с первым молча — панель показывала бы одно, тик считал бы
 * другое.
 */
export function pollutionEfficiencyMultiplier(waste: Decimal, radioactive: Decimal): number {
  const wastePenalty = waste.div(WASTE_PENALTY_STEP.get()).mul(WASTE_PENALTY.get()).toNumber();
  const radioactivePenalty = radioactive
    .div(RADIOACTIVE_PENALTY_STEP.get())
    .mul(RADIOACTIVE_PENALTY.get())
    .toNumber();
  return Math.max(MIN_EFFICIENCY.get(), 1.0 - wastePenalty - radioactivePenalty);
}

/**
 * Через сколько секунд экология упадёт до `target`, если отходы прибывают с такой скоростью.
 * null — не упадёт: уборка справляется. 0 — уже там.
 */
export function secondsToEfficiency(state: PollutionState, wastePerSec: number, radioactivePerSec: number, target: number): number | null {
  const perWaste = WASTE_PENALTY.get() / WASTE_PENALTY_STEP.get();
  const perRadioactive = RADIOACTIVE_PENALTY.get() / RADIOACTIVE_PENALTY_STEP.get();
  const left = 1 - target - D(state.wasteAmount).toNumber() * perWaste - D(state.radioactiveWasteAmount).toNumber() * perRadioactive;
  if (!(left > 0)) return 0;
  const drain = Math.max(0, wastePerSec) * perWaste + Math.max(0, radioactivePerSec) * perRadioactive;
  return drain > 0 ? left / drain : null;
}

/** Отходы за `dt`: сколько прибыло и сколько снимут переработчики, если мусора им хватит. */
export interface WasteFlow {
  waste: Decimal;
  radioactive: Decimal;
  recycled: Decimal;
}

/** Отходы одного здания в секунду. Уровень, режим и выключатель на них не влияют: мусорит само здание. */
export function buildingWaste(b: Building): { waste: Decimal; radioactive: number } {
  let waste: Decimal = D(0);
  // Производственные здания мусорят; генераторы и панели — нет.
  if (b.production && !b.id.includes('generator') && !b.id.includes('solar')) {
    for (const amount of Object.values(b.production)) waste = waste.add(amount);
    waste = waste.mul(WASTE_PER_OUTPUT.get());
  }
  return { waste, radioactive: b.id.includes('nuclear') || b.id.includes('enriched_uranium') ? RADIOACTIVE_PER_SECOND.get() : 0 };
}

export interface Polluter {
  buildingId: string;
  name: string;
  tiles: number;
  waste: number;
  radioactive: number;
}

/**
 * Кто мусорит больше всех — первыми (bigplan 77). Ставки шага делятся по паспорту: политика и парки режут
 * мусор всем поровну, и повторять их здесь незачем.
 */
export function polluters(
  buildings: readonly Building[],
  tiles: Record<string, string>,
  rates: { waste: number; radioactive: number },
): Polluter[] {
  const counts = new Map<string, number>();
  for (const id of Object.values(tiles)) counts.set(id, (counts.get(id) ?? 0) + 1);
  const rows = buildings.flatMap((b) => {
    const placed = counts.get(b.id) ?? 0;
    if (placed === 0) return [];
    const own = buildingWaste(b);
    return [{ buildingId: b.id, name: b.name, tiles: placed, waste: own.waste.toNumber() * placed, radioactive: own.radioactive * placed }];
  });
  const total = (side: 'waste' | 'radioactive') => rows.reduce((sum, row) => sum + row[side], 0) || 1;
  const waste = rates.waste / total('waste');
  const radioactive = rates.radioactive / total('radioactive');
  // Меряем тем, сколько отходы отнимают выпуска: единица радиоактивных стоит дороже единицы мусора.
  const perWaste = WASTE_PENALTY.get() / WASTE_PENALTY_STEP.get();
  const perRadioactive = RADIOACTIVE_PENALTY.get() / RADIOACTIVE_PENALTY_STEP.get();
  const harm = (row: Polluter) => row.waste * perWaste + row.radioactive * perRadioactive;
  return rows
    .map((row) => ({ ...row, waste: row.waste * waste, radioactive: row.radioactive * radioactive }))
    .filter((row) => row.waste > 0 || row.radioactive > 0)
    .sort((a, b) => harm(b) - harm(a) || a.name.localeCompare(b.name, 'ru'));
}

/** Сколько отходов даёт поле. Отдельно от шага: ставку показывают и там, где предупреждают о ней. */
export function wasteFlow(input: PollutionInput): WasteFlow {
  const { buildings, tiles, tileEvolutionLevels, dt, autoRecycleWaste } = input;
  const cultureWaste = input.cultureWasteMultiplier ?? 1;

  // Сколько каких зданий стоит. Один проход по сетке вместо прохода на КАЖДОЕ здание
  // каталога: раньше здесь был `Object.values(tiles).filter(...)` внутри цикла по зданиям,
  // то есть O(зданий × клеток) на каждом тике.
  const placedByBuilding: Record<string, number> = {};
  for (const key in tiles) {
    const id = tiles[key];
    placedByBuilding[id] = (placedByBuilding[id] ?? 0) + 1;
  }

  let wasteGenerated = D(0);
  let radioactiveGenerated = D(0);

  for (const b of buildings) {
    if (b.count <= 0) continue;
    const placedCount = placedByBuilding[b.id] ?? 0;
    if (placedCount === 0) continue;

    const own = buildingWaste(b);
    let wastePerBuilding = own.waste.mul(dt);
    let radioactivePerBuilding = D(own.radioactive).mul(dt).mul(placedCount);

    if (autoRecycleWaste) {
      const factor = AUTO_RECYCLE_FACTOR.get();
      wastePerBuilding = wastePerBuilding.mul(factor);
      radioactivePerBuilding = radioactivePerBuilding.mul(factor);
    }

    wasteGenerated = wasteGenerated.add(wastePerBuilding.mul(placedCount));
    radioactiveGenerated = radioactiveGenerated.add(radioactivePerBuilding);
  }

  if (cultureWaste !== 1 && Number.isFinite(cultureWaste) && cultureWaste >= 0) {
    wasteGenerated = wasteGenerated.mul(cultureWaste);
  }

  let recycled = D(0);
  if ((placedByBuilding[RECYCLER_ID] ?? 0) > 0) {
    const basePower = D(RECYCLER_POWER.get()).mul(dt);
    for (const tileKey in tiles) {
      if (tiles[tileKey] !== RECYCLER_ID || !parseKey(tileKey)) continue;
      const evolutionLevel = tileEvolutionLevels?.[tileKey] ?? 0;
      recycled = recycled.add(basePower.mul(evolutionLevel > 0 ? getEvolutionMultiplier(RECYCLER_ID, evolutionLevel) : 1));
    }
  }
  return { waste: wasteGenerated, radioactive: radioactiveGenerated, recycled };
}

/**
 * Один шаг подсистемы загрязнения.
 *
 * @returns прежний объект, если ни одна величина не изменилась.
 */
export function stepPollution(state: PollutionState, input: PollutionInput, flow: WasteFlow = wasteFlow(input)): PollutionState {
  const { tiles } = input;
  const waste = D(state.wasteAmount).add(flow.waste).sub(flow.recycled).max(D(0));
  const radioactive = D(state.radioactiveWasteAmount).add(flow.radioactive);

  // Переработчики рисуют зоны влияния.
  let zones = state.pollutionZones;
  if (Object.values(tiles).includes(RECYCLER_ID)) {
    const radius = RECYCLER_RADIUS.get();
    const nextZones: PollutionState['pollutionZones'] = [];
    for (const tileKey in tiles) {
      if (tiles[tileKey] !== RECYCLER_ID) continue;
      const pos = parseKey(tileKey);
      if (!pos) continue;

      nextZones.push({ x: pos.x, y: pos.y, radius, intensity: RECYCLER_INTENSITY });
    }
    zones = nextZones;
  }

  const efficiencyMultiplier = pollutionEfficiencyMultiplier(waste, radioactive);

  /*
   * Ничего не изменилось — отдаём ИСХОДНУЮ ссылку. Внутри тика на этом месте всегда
   * создавался новый объект, и подписчики загрязнения перерисовывались 20 раз в секунду
   * даже когда на базе нет ни одного мусорящего здания.
   */
  const zonesSame = zones === state.pollutionZones;
  if (
    zonesSame &&
    efficiencyMultiplier === state.efficiencyMultiplier &&
    waste.eq(state.wasteAmount) &&
    radioactive.eq(state.radioactiveWasteAmount)
  ) {
    return state;
  }

  return {
    ...state,
    wasteAmount: waste,
    radioactiveWasteAmount: radioactive,
    pollutionZones: zones,
    efficiencyMultiplier,
  };
}

// --------------------------------------------------------------- демон-Санитар --

export interface ScrubberInput {
  /** Секунды с прошлого запуска — тот же накопленный dt, что у шага загрязнения. */
  dt: number;
  /** Сколько единиц в секунду демон способен сжечь. */
  wastePerSecond: number;
  radioactivePerSecond: number;
  /** Сколько ⚡ стоит одна сожжённая единица. */
  energyPerWaste: number;
  energyPerRadioactive: number;
  /** Энергия базы на этот момент: сдельную часть платят из неё. */
  energyAvailable: Decimal;
}

export interface ScrubberResult {
  /** Остаток мусора после работы демона. */
  wasteAmount: Decimal;
  radioactiveWasteAmount: Decimal;
  /** Пересчитанный штраф к эффективности. */
  efficiencyMultiplier: number;
  /** Сколько ⚡ списать с базы. */
  energySpent: Decimal;
}

/**
 * Санитар: жжёт накопленные отходы за энергию (bigplan: демоны со сдельной оплатой).
 *
 * ПОЧЕМУ ОТДЕЛЬНО ОТ stepPollution. Шаг загрязнения — чистая функция от сетки, у неё нет и
 * не должно быть доступа к энергии базы. Демон же платит именно энергией, поэтому он
 * работает ПОСЛЕ шага, по его результату, и сам пересчитывает штраф общей формулой.
 *
 * ЧАСТИЧНАЯ ОПЛАТА. Если энергии на весь объём не хватает, демон жжёт ровно столько,
 * сколько оплачено, а не отключается целиком: иначе на грязной базе он молча простаивал бы
 * ровно тогда, когда нужнее всего. Радиоактивные отходы разгребаются первыми — они дороже
 * по эффективности (−10% за 500 против −5% за 1000).
 *
 * @returns null, если жечь нечего или платить нечем — вызывающий тогда не трогает состояние.
 */
export function runScrubber(state: PollutionState, input: ScrubberInput): ScrubberResult | null {
  const { dt, energyAvailable } = input;
  if (!(dt > 0) || energyAvailable.lte(0)) return null;

  const waste = D(state.wasteAmount);
  const radioactive = D(state.radioactiveWasteAmount);
  if (waste.lte(0) && radioactive.lte(0)) return null;

  let budget = energyAvailable;
  let spent = D(0);

  // Радиоактивные — первыми: единица радиоактивных отходов бьёт по эффективности в 4 раза
  // сильнее единицы мусора, поэтому при нехватке энергии выгоднее вывезти именно их.
  const radPrice = D(input.energyPerRadioactive);
  let radLeft = radioactive;
  if (radioactive.gt(0) && radPrice.gt(0)) {
    const wanted = radioactive.min(D(input.radioactivePerSecond).mul(dt));
    const affordable = budget.div(radPrice);
    const burned = wanted.min(affordable).max(D(0));
    if (burned.gt(0)) {
      const cost = burned.mul(radPrice);
      radLeft = radioactive.sub(burned).max(D(0));
      budget = budget.sub(cost).max(D(0));
      spent = spent.add(cost);
    }
  }

  const wastePrice = D(input.energyPerWaste);
  let wasteLeft = waste;
  if (waste.gt(0) && wastePrice.gt(0)) {
    const wanted = waste.min(D(input.wastePerSecond).mul(dt));
    const affordable = budget.div(wastePrice);
    const burned = wanted.min(affordable).max(D(0));
    if (burned.gt(0)) {
      const cost = burned.mul(wastePrice);
      wasteLeft = waste.sub(burned).max(D(0));
      budget = budget.sub(cost).max(D(0));
      spent = spent.add(cost);
    }
  }

  if (spent.lte(0)) return null;

  return {
    wasteAmount: wasteLeft,
    radioactiveWasteAmount: radLeft,
    efficiencyMultiplier: pollutionEfficiencyMultiplier(wasteLeft, radLeft),
    energySpent: spent,
  };
}
