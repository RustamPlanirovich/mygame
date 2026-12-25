/**
 * ПРОИЗВОДСТВО НА ОРБИТАЛЬНОЙ ПЛАТФОРМЕ (bigplan.md, пункт 45).
 *
 * ЧТО БЫЛО СЛОМАНО. Цикл платформ в `tick` прибавлял `building.production` и НИЧЕГО больше:
 * ни `consumption`, ни `energyConsumption`, ни уровня клетки. То есть на платформе
 * «Компьютерная Фабрика» выдавала компьютеры без микросхем, дисплеев, батарей и без единого
 * ватта, а справка при этом обещала, что у платформы «своя энергосеть» и «апгрейд уровня
 * клетки работает так же, как на базе». Игрок платил за апгрейд ресурсами — и не получал
 * ничего, зато любой перерабатывающий завод превращался в бесконечный источник материи.
 *
 * КАК СТАЛО. Платформа — это маленькая база со своим складом:
 *
 *   • энергия считается тем же `computeEnergyBalance`, что и на базе, только по сетке
 *     платформы и с её собственным запасом энергии на складе;
 *   • входы берутся со склада ПЛАТФОРМЫ (у неё нет ни логистики по клеткам, ни поставок
 *     с базы — за это отвечают караваны);
 *   • выпуск умножается на уровень клетки, апгрейд «Добыча» и бонус галактики.
 *
 * НЕХВАТКА ЭНЕРГИИ РЕЖЕТ ЗДАНИЕ ЦЕЛИКОМ: и сырьё, и выпуск, одной долей (аудит 12.2026, п. 57).
 * Раньше сырьё сгорало полностью, а выпуск урезался, — так же вела себя база. Правило у двух
 * сеток по-прежнему одно. Доли для зданий без выпуска (supportUpkeep.ts) здесь нет: на
 * платформе они платили всегда.
 *
 * СТАНЦИЯ БЕЗ ТОПЛИВА ЭНЕРГИИ НЕ ДАЁТ (bigplan 73). Баланс считали до проверки входов: бензиновая
 * станция с пустым баком числилась «без сырья» и всё равно выдавала полную мощность — платформа
 * двадцать пять минут жила на нуле бензина, и возить его было незачем. Теперь сначала считается доля
 * топлива, потом баланс, как на базе. Полный накопитель, наоборот, убавляет станцию вместе с
 * топливом: жечь привезённый бензин впустую платформа не должна.
 *
 * ПОЧЕМУ ВОЗВРАЩАЮТСЯ СТАТУСЫ. Молча стоящее здание неотличимо от сломанной игры — именно
 * с этого начался разбор. Модуль считает, по какой причине встала каждая клетка, а панель
 * платформ показывает это словами и подсказывает, что построить.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type {
  Building,
  GridState,
  ResourceState,
  ResourceType,
  DepositType,
  PlatformStatus,
  PlatformTileState,
} from '../gameTypes';
import { computeEnergyBalance } from './energyBalance';
import { requiredDepositForBuilding } from './deposits';
import { stockCeiling } from './stockCeiling';

// `PlatformStatus` и `PlatformTileState` объявлены в gameTypes рядом с SpacePlatform: их
// носит платформа, а не этот модуль, и импорт оттуда сюда не создаёт цикла.
export type { PlatformStatus, PlatformTileState };

export interface PlatformTickInput {
  /** Клетки платформы: `"x,y"` → id здания. */
  tiles: Record<string, string>;
  /** Идущие работы: такие клетки не производят и не потребляют. */
  tileJobs?: Record<string, unknown>;
  tileLevels?: Record<string, number>;
  deposits?: Record<string, DepositType>;
  /** Каталог зданий по id (общий для базы и платформ). */
  buildingsById: Map<string, Building>;
  /** Склад платформы. Не мутируется. */
  resources: Record<ResourceType, ResourceState>;
  /** Длительность шага в секундах. */
  dt: number;
  /** Множитель апгрейда «Добыча»: 1 + 0.5 за уровень. */
  miningBonus: number;
  /** Бонусы галактики по ресурсам. */
  galaxyBonuses?: Partial<Record<ResourceType, number>>;
  /** Идёт ли бой у платформы: турели и щиты едят энергию только тогда. */
  underAttack: boolean;
  /** Сколько ещё секунд станции работают без топлива (SpacePlatform.fuelGrace). */
  fuelGrace?: number;
}

export interface PlatformTickResult {
  /** Новый склад платформы (новый объект, исходный не тронут). */
  resources: Record<ResourceType, ResourceState>;
  status: PlatformStatus;
  /** Выпущено за шаг, единицы, без энергии: идёт в пожизненный итог (producedTotals.ts). */
  produced: Partial<Record<ResourceType, Decimal>>;
  /** Остаток отсрочки: убывает, только пока станции живут на ней. */
  fuelGrace: number;
}

const ZERO = D(0);

/**
 * Пустой статус — для платформы без единого здания. Отдельная функция, потому что нужна и
 * в UI: панель показывает «сетка пуста», а не мигающие нули из предыдущего тика.
 */
export function emptyPlatformStatus(): PlatformStatus {
  return {
    energyProduction: 0,
    energyConsumption: 0,
    energyEfficiency: 1,
    working: 0,
    building: 0,
    noPower: 0,
    noInput: 0,
    noFuel: 0,
    noDeposit: 0,
    storageFull: 0,
    support: 0,
    missingInputs: [],
    fuel: [],
    made: {},
    tileStates: {},
  };
}

/** Клетки без выключенных вручную; выключенных нет — та же ссылка. */
export function withoutDisabledTiles({ tiles, tileDisabled }: Pick<GridState, 'tiles' | 'tileDisabled'>): Record<string, string> {
  if (!tileDisabled || !Object.values(tileDisabled).some(Boolean)) return tiles;
  return Object.fromEntries(Object.entries(tiles).filter(([key]) => !tileDisabled[key]));
}

export function computePlatformTick(input: PlatformTickInput): PlatformTickResult {
  const {
    tiles,
    tileJobs,
    tileLevels,
    deposits,
    buildingsById,
    resources,
    dt,
    miningBonus,
    galaxyBonuses,
    underAttack,
  } = input;

  const status = emptyPlatformStatus();
  const tileStates = status.tileStates;
  const tileKeys = Object.keys(tiles);
  const graceBefore = Math.max(0, input.fuelGrace ?? 0);
  if (tileKeys.length === 0 || dt <= 0) {
    return { resources, status, produced: {}, fuelGrace: graceBefore };
  }

  /*
   * Индекс «здание → клетки» строится по клеткам БЕЗ работ: строящееся здание не должно
   * ни есть энергию, ни считаться в балансе. Ровно так же поступает скан сетки базы,
   * который кладёт строящиеся клетки в `tileDisabled`.
   */
  const tilesByBuildingId = new Map<string, string[]>();
  const placedBuildings: Building[] = [];
  const placedCounts = new Map<string, number>();

  for (const key of tileKeys) {
    const id = tiles[key];
    if (tileJobs?.[key]) {
      tileStates[key] = 'building';
      status.building++;
      continue;
    }
    const list = tilesByBuildingId.get(id);
    if (list) list.push(key);
    else tilesByBuildingId.set(id, [key]);
    placedCounts.set(id, (placedCounts.get(id) ?? 0) + 1);
  }

  for (const [id, count] of placedCounts) {
    const def = buildingsById.get(id);
    // Здание из чужой версии сейва: не считаем его ни в балансе, ни в выпуске.
    if (def) placedBuildings.push({ ...def, count });
  }

  const energyStock = resources.energy?.amount ?? ZERO;

  /*
   * ТОПЛИВО СТАНЦИЙ — до баланса. Одного бака на всех может не хватить, и делят его станции поровну:
   * кто раньше в каталоге, лишнего не берёт.
   */
  const isStation = (def: Building): boolean => Boolean(def.production?.energy?.gt(0));
  const fuelNeed = new Map<ResourceType, Decimal>();
  for (const def of placedBuildings) {
    if (!isStation(def)) continue;
    for (const [res, perSecond] of materialInputs(def)) {
      for (const key of tilesByBuildingId.get(def.id) ?? []) {
        fuelNeed.set(res, (fuelNeed.get(res) ?? ZERO).add(perSecond.mul(tileLevels?.[key] || 1)));
      }
    }
  }
  const fuelShare = new Map<ResourceType, number>();
  for (const [res, need] of fuelNeed) {
    const share = (resources[res]?.amount ?? ZERO).div(need.mul(dt)).toNumber();
    fuelShare.set(res, Number.isFinite(share) ? Math.max(0, Math.min(1, share)) : 1);
  }
  // Отсрочка держит станции, пока игрок везёт топливо: на ней они работают в полную силу.
  const dry = [...fuelShare.values()].some((share) => share < 1);
  const onGrace = dry && graceBefore > 0;
  const fuelGrace = onGrace ? Math.max(0, graceBefore - dt) : graceBefore;
  /** Долю мощности станции даёт самое дефицитное её топливо. */
  const stationWork = (def: Building): number =>
    onGrace ? 1 : materialInputs(def).reduce((work, [res]) => Math.min(work, fuelShare.get(res) ?? 1), 1);

  /*
   * Энергобаланс — тот же модуль, что у базы. Множители политик и исследований сюда не
   * заходят: платформа стоит в другой галактике, и распространять на неё земные политики
   * значило бы придумать правило, которого нет ни в одном другом месте кода.
   *
   * Бонус галактики на энергию передаётся сюда, а не в цикл выпуска: энергию цикл пропускает, и
   * ×2,5 «Туманности» на платформе не действовал вовсе (аудит 12.2026, п. 170).
   */
  const balance = computeEnergyBalance({
    buildings: placedBuildings,
    tilesByBuildingId,
    tileDisabled: {},
    tileLevels: tileLevels ?? {},
    tileEvolutionLevels: {},
    autoStoppedBuildingIds: null,
    buildingTypeMultipliers: {},
    waveActive: underAttack,
    repeatableEnergyEfficiency: 1,
    policyEnergyConsumption: 1,
    policyEnergyProduction: 1,
    specialConsumption: 1,
    galaxyEnergyBonus: galaxyBonuses?.energy,
    energyDeficitRelief: 0,
    storedEnergy: energyStock,
    energyCap: resources.energy?.max,
    workOf: (_key, id) => {
      const def = buildingsById.get(id);
      return def && isStation(def) ? stationWork(def) : 1;
    },
    dtFacilities: dt,
  });

  status.energyProduction = Number(balance.production.toString());
  status.energyConsumption = Number(balance.consumption.toString());
  status.energyEfficiency = balance.efficiency;

  // Работаем на копии склада: тик не имеет права трогать состояние до возврата.
  const next: Record<ResourceType, ResourceState> = { ...resources };
  const produced: Partial<Record<ResourceType, Decimal>> = {};
  const missing = new Set<ResourceType>();
  /** Топливо, ушедшее за шаг, — вместе с тем, что взяли заводы: запас у них общий. */
  const burned = new Map<ResourceType, Decimal>();

  const amountOf = (r: ResourceType): Decimal => next[r]?.amount ?? ZERO;
  const maxOf = (r: ResourceType): Decimal => next[r]?.max ?? ZERO;
  const setAmount = (r: ResourceType, value: Decimal) => {
    const cur = next[r];
    if (!cur) return;
    next[r] = { ...cur, amount: value };
  };

  // Станции — первыми: их топливо уже поделено выше, и завод не должен успеть его съесть.
  const order = [...tilesByBuildingId].sort(([a], [b]) => {
    const first = (id: string): number => (buildingsById.get(id)?.production?.energy ? 0 : 1);
    return first(a) - first(b);
  });
  for (const [buildingId, keys] of order) {
    const def = buildingsById.get(buildingId);
    if (!def) continue;

    const hasOutput = def.production && Object.keys(def.production).length > 0;

    for (const key of keys) {
      if (!hasOutput) {
        tileStates[key] = 'support';
        status.support++;
        continue;
      }

      const requiredDeposit = requiredDepositForBuilding(buildingId);
      if (requiredDeposit && deposits?.[key] !== requiredDeposit) {
        tileStates[key] = 'no_deposit';
        status.noDeposit++;
        continue;
      }

      const level = tileLevels?.[key] || 1;

      /*
       * Доля мощности по входам. Энергия здесь пропускается: она уже учтена в балансе
       * и списывается один раз ниже, а не по разу на каждую клетку.
       */
      const producesEnergy = isStation(def);
      let ratio = D(producesEnergy ? stationWork(def) : 1);
      if (producesEnergy) {
        for (const [res] of materialInputs(def)) if ((fuelShare.get(res) ?? 1) < 1) missing.add(res);
      } else if (def.consumption) {
        for (const [resType, perSecond] of Object.entries(def.consumption)) {
          const rType = resType as ResourceType;
          if (rType === 'energy') continue;
          const need = D(perSecond).mul(dt).mul(level);
          if (need.lte(0)) continue;
          const available = amountOf(rType);
          if (available.lte(0)) {
            ratio = ZERO;
            missing.add(rType);
            break;
          }
          if (available.lt(need)) missing.add(rType);
          ratio = ratio.min(available.div(need));
        }
        ratio = ratio.max(ZERO).min(D(1));
      }

      if (ratio.lte(0)) {
        tileStates[key] = producesEnergy ? 'no_fuel' : 'no_input';
        if (producesEnergy) status.noFuel++;
        else status.noInput++;
        continue;
      }

      // Энергии нет вовсе — выпуск нулевой у всего, кроме самих электростанций.
      if (balance.efficiency <= 0 && !producesEnergy) {
        tileStates[key] = 'no_power';
        status.noPower++;
        continue;
      }

      // Станцию нехватка не режет: иначе дефицит гасил бы сам себя (см. energyBalance).
      if (!producesEnergy && balance.efficiency < 1) ratio = ratio.mul(balance.efficiency);
      // Полный накопитель убавляет станцию вместе с топливом; выпуск колонии, топлива не жгущей, — нет.
      if (producesEnergy && materialInputs(def).length > 0) ratio = ratio.mul(balance.generation);

      if (def.consumption) {
        for (const [resType, perSecond] of Object.entries(def.consumption)) {
          const rType = resType as ResourceType;
          if (rType === 'energy') continue;
          const consume = D(perSecond).mul(dt).mul(level).mul(ratio);
          if (consume.lte(0)) continue;
          if (fuelNeed.has(rType)) burned.set(rType, (burned.get(rType) ?? ZERO).add(consume));
          setAmount(rType, amountOf(rType).sub(consume).max(ZERO));
        }
      }

      let anyRoom = false;
      for (const [resType, perSecond] of Object.entries(def.production)) {
        const rType = resType as ResourceType;
        const isEnergy = rType === 'energy';
        let amount = D(perSecond).mul(dt).mul(level).mul(ratio).mul(miningBonus);
        const galaxyBonus = galaxyBonuses?.[rType];
        if (galaxyBonus && galaxyBonus !== 1) amount = amount.mul(galaxyBonus);
        if (amount.lte(0)) continue;

        /*
         * Энергия не кладётся в склад здесь: её приход и расход сводятся ОДИН раз после
         * цикла, из посчитанного баланса. Иначе она попала бы в запас дважды.
         */
        if (isEnergy) {
          anyRoom = true;
          continue;
        }

        const room = maxOf(rType).sub(amountOf(rType)).max(ZERO);
        if (room.lte(0)) continue;
        anyRoom = true;
        const actual = amount.min(room);
        setAmount(rType, amountOf(rType).add(actual));
        produced[rType] = (produced[rType] ?? ZERO).add(actual);
      }

      if (!anyRoom) {
        tileStates[key] = 'storage_full';
        status.storageFull++;
      } else {
        tileStates[key] = 'working';
        status.working++;
      }
    }
  }

  /*
   * Сведение энергии. Выработка идёт в запас целиком, расход — по той доле, какую сеть
   * оплатила: при дефиците здания работают вполсилы и столько же и потребляют.
   */
  if (next.energy) {
    const producedEnergy = balance.production.mul(dt);
    const consumedEnergy = balance.consumption.sub(balance.own).mul(balance.paidShare).add(balance.own).mul(dt);
    const nextEnergy = next.energy.amount
      .add(producedEnergy)
      .sub(consumedEnergy)
      .max(ZERO)
      .min(stockCeiling(next.energy.amount, next.energy.max));
    next.energy = {
      ...next.energy,
      amount: nextEnergy,
      production: balance.production.sub(balance.consumption),
    };
  }

  /*
   * Ставка у ресурса — разница склада за шаг: приход без сожжённого писал «газ +1.50/с», а рос он на единицу, и при
   * двух станциях пустеющий бак показывал бы зелёный плюс (bigplan 77). Выпуск целиком — в `made`.
   */
  for (const rType of Object.keys(next) as ResourceType[]) {
    if (rType === 'energy') continue;
    const cur = next[rType];
    const before = resources[rType];
    if (cur === before && before.production.eq(0)) continue;
    next[rType] = { ...cur, production: cur.amount.sub(before.amount).div(dt) };
  }
  for (const rType of Object.keys(produced) as ResourceType[]) status.made[rType] = produced[rType]!.div(dt).toNumber();

  status.missingInputs = [...missing];
  status.fuel = [...fuelNeed.keys()].map((resource) => {
    const spent = (burned.get(resource) ?? ZERO).sub(produced[resource] ?? ZERO);
    const seconds = spent.gt(0) ? amountOf(resource).div(spent).toNumber() * dt : null;
    const share = fuelShare.get(resource) ?? 1;
    return {
      resource,
      share: onGrace ? 1 : share,
      // Топливо кончилось — «хватит на» нет: есть либо отсрочка, либо стоящие станции.
      left: share < 1 ? (onGrace ? fuelGrace : 0) : seconds,
      grace: onGrace,
      fill: maxOf(resource).gt(0) ? Math.min(1, amountOf(resource).div(maxOf(resource)).toNumber()) : 1,
    };
  });

  return { resources: next, status, produced, fuelGrace };
}

/** Что здание тратит, кроме энергии, в секунду на первом уровне. */
function materialInputs(def: Building): Array<[ResourceType, Decimal]> {
  return (Object.entries(def.consumption ?? {}) as Array<[ResourceType, Decimal]>)
    .filter(([res, perSecond]) => res !== 'energy' && D(perSecond).gt(0));
}
