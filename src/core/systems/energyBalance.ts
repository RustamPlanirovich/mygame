/**
 * ЭНЕРГОБАЛАНС — единственная формула энергии на базе и платформах (bigplan.md, пункт 22;
 * аудит 12.2026, п. 55–57).
 *
 * ЧТО БЫЛО СЛОМАНО. Баланс считал паспортные числа, а цикл производства списывал энергию по
 * своей формуле. В показанном не было ускорения базы (нанорой, исследования), режима здания,
 * соседства и холодного синтеза; в списанном — политик «энергосбережение» и «сверхурочные» и
 * исследования «Оптимизация энергии». Шапка показывала две разные скорости, и обе не совпадали с
 * тем, как менялся запас. Теперь цикл не считает энергию вовсе: он берёт отсюда спрос и
 * выработку КЛЕТКИ (`demand`, `output`), а шапка — их сумму.
 *
 * ОДНА ДОЛЯ НА ВСЕХ. При нехватке цикл брал энергию из накопителя по очереди каталога, а потом
 * ещё раз умножал выпуск на эффективность: половина энергии давала четверть выпуска, а первые в
 * каталоге здания работали на полную, пока остальные стояли. Теперь доля считается здесь один
 * раз, до цикла, и режет всё здание целиком: энергию, сырьё и выпуск.
 *
 * ПРОСТОЙ НЕ СЧИТАЕТСЯ. Здание без сырья или с полным складом энергию не тратит, и в спросе его
 * быть не должно — иначе мнимый спрос режет остальных. Сколько клетка работает, известно только
 * из цикла, поэтому берётся среднее за последние секунды (`EnergyMeter`).
 *
 * ШАГ НЕ ВАЖЕН. Всё, кроме `dt`, — единицы в секунду. Выработка и расход шага сводятся одной
 * операцией (`settleEnergy`), а не вперемешку: иначе при маленьком накопителе часть выработки
 * упиралась бы в потолок посреди шага, и длина шага меняла бы итог.
 *
 * ПОЧЕМУ ЧИСЛА, А НЕ DECIMAL. Ставки каталога и множители далеки от границ double, а клеток
 * сотни и шаг идёт десятки раз в секунду. Decimal остаётся у запаса и у итогов.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { Building } from '../gameTypes';
import { BUILDING_MODES, type BuildingMode } from '../gameTypes.buildings';
import { getEvolutionMultiplier } from '../constants/buildingEvolutions';
import { NET_RATE_SMOOTHING_SECONDS, smoothRate } from './netRate';
import { supportLevel, supportRole } from './supportUpkeep';

export interface EnergyBalanceInput {
  /** Здания с посчитанным множителем близости — те же, что идут в производство. */
  buildings: readonly Building[];
  /** id здания → ключи клеток, где оно стоит (результат скана сетки). */
  tilesByBuildingId: Map<string, string[]>;
  /**
   * Остановленные клетки: выключенные игроком или правилом, строящиеся, вне энергосети.
   * ЕДИНСТВЕННЫЙ источник правды об остановке (bigplan 42).
   */
  tileDisabled: Record<string, boolean>;
  tileLevels: Record<string, number>;
  tileEvolutionLevels: Record<string, number>;
  /** Настройки клеток: из них берётся режим работы. */
  tileSettings?: Readonly<Record<string, { mode?: BuildingMode } | undefined>>;
  /** Здания, заглушенные политикой: не потребляют и не вырабатывают. */
  autoStoppedBuildingIds: Set<string> | null;
  /** Множители выпуска по id здания от политик. */
  buildingTypeMultipliers: Record<string, number>;
  /** Идёт ли волна: боевые здания потребляют энергию только в бою. */
  waveActive: boolean;
  /**
   * Сколько энергии просит бой прямо сейчас, /с. У базы бой считает и списывает её сам
   * (турели — только по врагам, щит — только пока не полон), поэтому сюда приходит готовое
   * число. Не задано (платформа) — берётся паспорт боевых зданий при `waveActive`.
   */
  combatDemand?: number;
  /** Множитель расхода от повторяемых исследований. */
  repeatableEnergyEfficiency: number;
  /** Множители расхода и выработки от политик. */
  policyEnergyConsumption: number;
  policyEnergyProduction: number;
  /** Отдельный множитель расхода из спецэффектов политик. */
  specialConsumption: number;
  /**
   * Престиж (bigplan 59): «Квантовая Энергетика» и «Идеальность» режут расход, «Имперское
   * Наследие» поднимает выработку. Не задан — эффекта нет.
   */
  prestigeEnergyConsumption?: number;
  prestigeEnergyProduction?: number;
  /** Сфера Дайсона: здания тратят меньше (аудит 12.2026, п. 69). Не задан — эффекта нет. */
  megastructureEnergyConsumption?: number;
  /** «Холодный синтез» матрицы производства. */
  matrixEnergyConsumption?: number;
  /** Бонус текущей галактики на энергию. */
  galaxyEnergyBonus?: number;
  /** Бонус планеты на выработку (mapBonuses.ts). Не задан — его нет. */
  mapEnergyBonus?: number;
  /** Выработка мегаструктур, /с: от уровня и ускорения базы не зависит. */
  bonusOutput?: number;
  /**
   * Какую долю платят здания без выпуска (supportUpkeep.ts). Не задано — платят полностью, как
   * на платформе.
   */
  supportShare?: number;
  /** Какую часть времени клетка работала, 0..1 (`EnergyMeter`). Не задано — всё время. */
  workOf?: (key: string, buildingId: string) => number;
  /** Доля прощаемой недостачи при дефиците: 0.5 — половина провала. */
  energyDeficitRelief: number;
  /** Сколько энергии уже лежит в буфере базы. */
  storedEnergy: Decimal;
  /** Вместимость накопителя. Не задана — станции работают на полную. */
  energyCap?: Decimal;
  /** Недоплаченное за прошлый шаг (`EnergyMeter.debt`). */
  debt?: number;
  /** Длительность шага с учётом ускорений базы. */
  dtFacilities: number;
  /** Настоящая длительность шага, с. Не задана — ускорения нет. */
  dt?: number;
}

export interface EnergyBalance {
  /** Выработка и спрос за настоящую секунду — те самые числа, что стоят в шапке. */
  production: Decimal;
  consumption: Decimal;
  /** Часть `consumption`: собственные нужды станций, нехватка их не режет. */
  own: number;
  /** 0..1 — какую часть выпуска дают обычные здания. */
  efficiency: number;
  /** 0..1 — какую часть спроса они оплачивают. Меньше `efficiency` только при «снижении потерь». */
  paidShare: number;
  /** То же для культуры и ферм: при нехватке они останавливаются первыми. */
  shedEfficiency: number;
  shedPaidShare: number;
  /** 0..1 — какая часть мощности станций нужна: при полном накопителе лишнее не вырабатывается. */
  generation: number;
  /** Клетка → выработка, /с, если топлива хватает. */
  output: Map<string, number>;
  /** Клетка → спрос, /с, если здание работает на полную. Зданий поддержки здесь нет. */
  demand: Map<string, number>;
  /** Спрос зданий поддержки с учётом доли, /с. */
  supportMain: number;
  supportShed: number;
  /** Сколько здания поддержки попросят при доле 100 %, /с. */
  supportFull: number;
  /** Клетка → вклад в баланс прямо сейчас, /с: плюс — выработка, минус — спрос. */
  tiles: Record<string, number>;
  /** Во сколько раз станция даёт больше паспорта: ускорение базы, политики, престиж. */
  outputBoost: number;
  /** 0..1 — какая часть выработки идёт от солнца: панели и сфера Дайсона. За неё прибавляют счастье. */
  cleanShare: number;
}

/** Источники без топлива и отходов. */
const CLEAN_SOURCES: ReadonlySet<string> = new Set(['solar_panel_mk1']);

/**
 * Клетки, которые для энергобаланса считаются простаивающими: к уже остановленным добавляются
 * здания вне зоны энергосети.
 *
 * Тик такие здания пропускает целиком («не производят и не потребляют»), а баланс их расход
 * считал. Шапка показывала «−7/с» и «дефицит», хотя накопитель рос; вкладка «Цепочки» писала
 * «не хватает 12/с» при полном складе. А когда накопитель пустел, мнимый спрос резал
 * эффективность всей базы. Источники энергии проверку не проходят: они сами задают сеть.
 *
 * Нет таких клеток — возвращается ИСХОДНАЯ ссылка: по ней кэшируются ставки производства.
 */
export function withUnpoweredTiles(
  tileDisabled: Record<string, boolean>,
  tilesByBuildingId: Map<string, string[]>,
  buildingsById: Map<string, Pick<Building, 'powerGridRadius'>>,
  isPowered: (x: number, y: number) => boolean,
): Record<string, boolean> {
  let out: Record<string, boolean> | null = null;
  for (const [buildingId, keys] of tilesByBuildingId) {
    const building = buildingsById.get(buildingId);
    if (!building || (building.powerGridRadius ?? 0) > 0) continue;
    for (const key of keys) {
      if (tileDisabled[key]) continue;
      const comma = key.indexOf(',');
      if (comma < 0) continue;
      const x = Number(key.slice(0, comma));
      const y = Number(key.slice(comma + 1));
      if (!Number.isFinite(x) || !Number.isFinite(y) || isPowered(x, y)) continue;
      if (!out) out = { ...tileDisabled };
      out[key] = true;
    }
  }
  return out ?? tileDisabled;
}

const positive = (value: Decimal | undefined): number => {
  if (!value) return 0;
  const n = D(value).toNumber();
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function computeEnergyBalance(input: EnergyBalanceInput): EnergyBalance {
  const { buildings, tilesByBuildingId, tileDisabled, tileLevels, tileEvolutionLevels, autoStoppedBuildingIds } = input;
  const dt = input.dt ?? input.dtFacilities;
  const speed = input.dt !== undefined ? (input.dt > 0 ? input.dtFacilities / input.dt : 1) : 1;
  const workOf = input.workOf ?? (() => 1);
  const share = input.supportShare;

  /*
   * Множители, общие для всех зданий, собраны в ОДНОМ месте. Раскиданные по циклу, они и
   * разошлись: половину знал показ, половину — списание.
   */
  const demandBoost =
    speed *
    input.repeatableEnergyEfficiency *
    input.policyEnergyConsumption *
    input.specialConsumption *
    Math.max(0, input.prestigeEnergyConsumption ?? 1) *
    Math.max(0, input.megastructureEnergyConsumption ?? 1) *
    (input.matrixEnergyConsumption ?? 1);
  const outputBoost =
    speed *
    input.policyEnergyProduction *
    Math.max(0, input.prestigeEnergyProduction ?? 1) *
    (input.galaxyEnergyBonus ?? 1) *
    (input.mapEnergyBonus ?? 1);

  const output = new Map<string, number>();
  const demand = new Map<string, number>();
  const tiles: Record<string, number> = {};
  let production = Math.max(0, input.bonusOutput ?? 0);
  let clean = production;
  let main = 0;
  /** Собственные нужды станций: платятся первыми, иначе нехватка гасила бы сами станции. */
  let own = 0;
  let supportMain = 0;
  let supportShed = 0;
  let supportFull = 0;
  let combat = Math.max(0, input.combatDemand ?? 0);

  for (const b of buildings) {
    if (b.count <= 0) continue;
    const placedKeys = tilesByBuildingId.get(b.id);
    if (!placedKeys || placedKeys.length === 0) continue;

    // Роли есть только у базы: на платформе все здания платят одинаково.
    const role = share === undefined ? 'main' : supportRole(b);
    const isSupport = role === 'support' || role === 'shed';
    /*
     * Заглушенное политикой здание не потребляет и не висит в итогах. Поддержку политика не
     * глушит: лаборатория без выпуска по ценам биржи всегда «убыточна».
     */
    if (!isSupport && autoStoppedBuildingIds?.has(b.id)) continue;

    const outputRate = positive(b.production?.energy);
    const demandRate = role === 'combat' ? 0 : positive(b.energyConsumption) + positive(b.consumption?.energy);
    const combatRate =
      input.combatDemand === undefined && input.waveActive
        ? positive(b.combat?.energyPerSecond) + positive(b.defense?.energyPerSecond)
        : 0;
    const typeOutput = (input.buildingTypeMultipliers[b.id] ?? 1) * (b.proximityMultiplier || 1) * outputBoost;

    for (const key of placedKeys) {
      if (tileDisabled[key]) continue;
      const level = tileLevels[key] || 1;
      const work = workOf(key, b.id);
      let flow = 0;

      if (isSupport) {
        const full = demandRate * supportLevel(b, level) * demandBoost * work;
        const asked = full * share!;
        supportFull += full;
        if (role === 'shed') supportShed += asked;
        else supportMain += asked;
        flow -= asked;
      } else {
        const mode = BUILDING_MODES[input.tileSettings?.[key]?.mode ?? 'normal'] ?? BUILDING_MODES.normal;
        if (outputRate > 0) {
          const evolution = tileEvolutionLevels[key] || 0;
          const out =
            outputRate * level * mode.productionMultiplier * typeOutput *
            (evolution > 0 ? getEvolutionMultiplier(b.id, evolution) : 1);
          output.set(key, out);
          production += out * work;
          if (CLEAN_SOURCES.has(b.id)) clean += out * work;
          flow += out * work;
        }
        const asked = demandRate * level * mode.energyMultiplier * demandBoost;
        demand.set(key, asked);
        if (outputRate > 0) own += asked * work;
        else main += asked * work;
        flow -= asked * work;
      }

      // Бой — по числу клеток: уровень ему ничего не даёт.
      if (combatRate > 0) {
        combat += combatRate * demandBoost;
        flow -= combatRate * demandBoost;
      }
      tiles[key] = flow;
    }
  }

  const stored = input.storedEnergy.toNumber();
  const debt = input.debt ?? 0;
  const produced = production * dt;
  const mainNeed = (main + supportMain + combat) * dt;
  const shedNeed = supportShed * dt;
  const available = Math.max(0, produced + stored - debt - own * dt);

  /*
   * Запас покрывает недостачу, пока он есть: база с полным накопителем не должна проседать так
   * же, как с пустым. Сначала — добыча, заводы, лаборатории и бой, культуре и фермам — остаток.
   */
  const paidShare = coverage(available, mainNeed);
  const shedPaidShare = paidShare < 1 ? 0 : coverage(available - mainNeed, shedNeed);

  /*
   * При полном накопителе станции дают ровно столько, сколько тратится. Раньше их включало и
   * выключало само наполнение: полон — весь шаг простоя, просел — весь шаг выработки.
   */
  let generation = 1;
  if (input.energyCap && produced > 0) {
    const room = Math.max(0, input.energyCap.toNumber() - stored);
    const wanted = own * dt + mainNeed * paidShare + shedNeed * shedPaidShare + debt + room;
    if (wanted < produced) generation = Math.max(0, wanted / produced);
  }

  return {
    production: D(production),
    consumption: D(own + main + supportMain + supportShed + combat),
    own,
    efficiency: relieved(paidShare, input.energyDeficitRelief),
    paidShare,
    shedEfficiency: relieved(shedPaidShare, input.energyDeficitRelief),
    shedPaidShare,
    generation,
    output,
    demand,
    supportMain,
    supportShed,
    supportFull,
    tiles,
    outputBoost,
    cleanShare: production > 0 ? clean / production : 0,
  };
}

/** Какую долю нужды закрывает доступное. Миллиардная доля — погрешность сложения, а не нехватка. */
export function coverage(available: number, need: number): number {
  if (!(need > 0) || available >= need * (1 - 1e-9)) return 1;
  return Math.max(0, available / need) || 0;
}

/**
 * «Снижение потерь энергии» (specials.energyDeficitRelief): прощает указанную долю недостачи.
 *
 * Не больше, чем в 1,5 раза от оплаченного: недостача теперь режет выпуск один раз, и без этого
 * предела база с одним генератором и политикой давала бы половину выпуска вообще без энергии.
 * До половинной нехватки предел не чувствуется.
 */
function relieved(paid: number, relief: number): number {
  if (!(relief > 0) || paid >= 1) return paid;
  return Math.min(paid + (1 - paid) * relief, paid * (1 + relief));
}

// ============================================================================
// ПАМЯТЬ МЕЖДУ ШАГАМИ
// ============================================================================

/**
 * Что энергобаланс помнит о прошлых шагах. Живёт рядом со стором, как расписание тика: это не
 * прогресс игрока, и в сейв ему незачем.
 */
export interface EnergyMeter {
  runKey: unknown;
  /** Клетка → сколько времени работала (0..1), среднее за последние секунды. */
  work: Map<string, { id: string; value: number }>;
  /**
   * Недоплаченное за прошлый шаг. Спрос оценивается по среднему, и здание, которому только что
   * привезли сырьё, возьмёт больше оценки; без долга разница была бы энергией из воздуха.
   */
  debt: number;
  /** Сдельные траты подпрограмм и закупок минус выручка, /с, среднее. */
  other: Decimal;
  /** Аренда подпрограмм, /с, и сколько ещё секунд её показывать средней (см. noteRent). */
  rent: Decimal;
  rentShort: number;
}

export const createEnergyMeter = (): EnergyMeter => ({
  runKey: undefined, work: new Map(), debt: 0, other: D(0), rent: D(0), rentShort: 0,
});

/** Начать шаг. Другая партия или карта (`runKey`) памяти прежней не наследует. МУТИРУЕТ. */
export function beginEnergyStep(meter: EnergyMeter, runKey: unknown): void {
  if (meter.runKey === runKey) return;
  meter.runKey = runKey;
  meter.work.clear();
  meter.debt = 0;
  meter.other = D(0);
  meter.rent = D(0);
  meter.rentShort = 0;
}

export function workOfTile(meter: EnergyMeter, key: string, buildingId: string): number {
  const seen = meter.work.get(key);
  return seen && seen.id === buildingId ? seen.value : 1;
}

/** Записать, какую часть шага клетка могла работать (сырьё, жила, место на складе). МУТИРУЕТ. */
export function noteTileWork(meter: EnergyMeter, key: string, buildingId: string, ratio: number, dt: number): void {
  const seen = meter.work.get(key);
  if (!seen || seen.id !== buildingId) {
    meter.work.set(key, { id: buildingId, value: ratio });
    return;
  }
  if (seen.value === ratio || !(dt > 0)) return;
  const next = seen.value + (ratio - seen.value) * (1 - Math.exp(-dt / NET_RATE_SMOOTHING_SECONDS));
  seen.value = Math.abs(next - ratio) < 1e-4 ? ratio : next;
}

/** За сколько секунд усредняются сдельные траты: «Санитар» платит раз в прогон экологии. */
const OTHER_SMOOTHING_SECONDS = 5;

/** Учесть сдельные траты шага (минус — выручка) и вернуть их среднюю скорость. МУТИРУЕТ. */
export function noteOtherEnergy(meter: EnergyMeter, spent: Decimal, dt: number): Decimal {
  if (dt > 0) meter.other = smoothRate(meter.other, spent.div(dt), dt, OTHER_SMOOTHING_SECONDS);
  return meter.other;
}

/**
 * Учесть аренду подпрограмм за шаг и вернуть её ставку. Хватает энергии — ставка точная. Пустой
 * накопитель платит через шаг, и баланс в шапке прыгал между «+3» и «−1» при запасе, который не
 * менялся вовсе; поэтому после неоплаченного шага показывается среднее. МУТИРУЕТ.
 */
export function noteRent(meter: EnergyMeter, paid: Decimal, asked: Decimal, dt: number): Decimal {
  if (!(dt > 0)) return meter.rent;
  meter.rentShort = paid.lt(asked) ? OTHER_SMOOTHING_SECONDS : Math.max(0, meter.rentShort - dt);
  const rate = paid.div(dt);
  meter.rent = asked.gt(0) && meter.rentShort > 0 ? smoothRate(meter.rent, rate, dt, NET_RATE_SMOOTHING_SECONDS) : rate;
  return meter.rent;
}

/** Свести шаг: запас + выработка − расход. Чего не хватило, остаётся долгом. МУТИРУЕТ. */
export function settleEnergy(meter: EnergyMeter, stored: Decimal, produced: number, spent: number): Decimal {
  const next = stored.add(produced - spent - meter.debt);
  if (next.lt(0)) {
    // Больше расхода одного шага долг не бывает: пустая сеть не должна копить его бесконечно.
    meter.debt = Math.min(-next.toNumber(), spent);
    return D(0);
  }
  meter.debt = 0;
  return dropResidue(next);
}

/** Остаток вычитания double — не запас: шапка показывала «3.47e-18». */
const dropResidue = (stored: Decimal): Decimal => (stored.lt(1e-9) ? D(0) : stored);

/** Запас после разового списания (щит и турели во время волны). */
export function drainEnergy(stored: Decimal, spent: Decimal): Decimal {
  return dropResidue(stored.sub(spent));
}

// ============================================================================
// ДЛЯ ПОКАЗА
// ============================================================================

/** Части баланса, лежащие в сторе. */
export interface EnergyRates {
  energyProduction: Decimal;
  energyConsumption: Decimal;
  energyDemonRent: Decimal;
  energyOther: Decimal;
}

/**
 * Баланс энергии «±N/с». Единственное место, где он складывается: шапка, панель энергии,
 * закреплённый ресурс, цепочки и правила автоматизации берут его отсюда. Пока накопитель не
 * пуст и не полон, ровно с такой скоростью меняется запас.
 */
export function energyNet(rates: EnergyRates): Decimal {
  return rates.energyProduction.sub(rates.energyConsumption).sub(rates.energyDemonRent).sub(rates.energyOther);
}

/** Подробности баланса для панелей. В сейв не пишутся: их пересчитывает каждый шаг. */
export interface EnergyFlow {
  /** Клетка → вклад, /с: плюс — выработка, минус — спрос. Остановленных клеток нет. */
  tiles: Readonly<Record<string, number>>;
  /** id → какую часть выпуска дают лаборатории, политцентры, фермы и очки культуры. */
  work: Readonly<Record<string, number>>;
  /** То же для очков культуры в секунду и особых эффектов культурных зданий. */
  cultureWork: Readonly<Record<string, number>>;
  supportFull: number;
  /** Лаборатории, фермы и культура вне энергосети. */
  supportOffGrid: number;
  /** 0..1 — какая часть нужного достаётся культуре и фермам: их гасят раньше остальных. */
  shed: number;
  outputBoost: number;
  /** 0..1 — доля выработки от солнца: «Культура» говорит по ней, сколько панелей осталось до прибавки. */
  cleanShare: number;
}

export const EMPTY_ENERGY_FLOW: EnergyFlow = Object.freeze({
  tiles: {},
  work: {},
  cultureWork: {},
  supportFull: 0,
  supportOffGrid: 0,
  shed: 1,
  outputBoost: 1,
  cleanShare: 0,
});

/**
 * Прежний объект, если числа не изменились: новая ссылка 10–20 раз в секунду перерисовывала бы
 * каждую открытую панель впустую.
 */
export function keepRecord(
  prev: Readonly<Record<string, number>>,
  next: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  let count = 0;
  for (const key in next) {
    if (prev[key] !== next[key]) return next;
    count++;
  }
  for (const _key in prev) count--;
  return count === 0 ? prev : next;
}

export const keepDecimal = (prev: Decimal, next: Decimal): Decimal => (prev.eq(next) ? prev : next);

export interface EnergyRow {
  id: string;
  name: string;
  /** Сколько клеток сейчас дают или берут энергию. */
  tiles: number;
  output: number;
  demand: number;
}

/** Вклад по видам зданий — для «Цепочек» и аналитики. */
export function energyByBuilding(
  tiles: Readonly<Record<string, string>>,
  flows: Readonly<Record<string, number>>,
  buildings: readonly Pick<Building, 'id' | 'name'>[],
): EnergyRow[] {
  const rows = new Map<string, EnergyRow>();
  for (const key in flows) {
    const id = tiles[key];
    const flow = flows[key];
    if (!id || !flow) continue;
    let row = rows.get(id);
    if (!row) {
      row = { id, name: buildings.find((b) => b.id === id)?.name ?? '', tiles: 0, output: 0, demand: 0 };
      rows.set(id, row);
    }
    row.tiles += 1;
    if (flow > 0) row.output += flow;
    else row.demand -= flow;
  }
  return [...rows.values()];
}
