/**
 * АВТО-ТРАНСПОРТИРОВКА С ПЛАТФОРМ НА БАЗУ (bigplan 71, А9).
 *
 * Жила в шаге игры и возила всё подряд, кроме энергии: 10 % каждого запаса в секунду. Караван
 * привозил платформе сталь для завода и бензин для станции, а через три секунды они уезжали
 * обратно, — платформа с переработкой не могла работать вовсе. Топливо при этом сгорало и тогда,
 * когда везти было нечего.
 *
 * ПРАВИЛО. Уезжает то, что платформа добывает и производит САМА. Чего её здания не делают, то
 * попало на склад караваном, — и остаётся: это сырьё заводов, топливо станций или груз, который
 * игрок зачем-то привёз. Отдельной памяти «что привёз караван» поэтому не нужно, и в сейве ничего
 * не прибавилось.
 *
 * СВОЁ СЫРЬЁ. Платформа с газовой скважиной и газовой станцией делает газ и сама его жжёт. Не
 * возить его совсем — значит остановить добывающую платформу полным складом; возить весь — гасить
 * станцию. Поэтому нужное своим зданиям держится до половины склада, а на базу едет излишек.
 *
 * ТОПЛИВО платится, только когда рейс что-то везёт: меньше единицы груза ждёт, пока накопится.
 * Без этого порога остаток, тающий на 10 % в секунду, не кончался бы никогда — и топливо горело бы
 * ради миллионных долей.
 *
 * ТОПЛИВО СТАНЦИЯМ — ОБРАТНЫМ РЕЙСОМ (bigplan 77), если игрок это включил. Бака хватает на десять минут, и без
 * этого платформа без солнечных панелей требовала каравана каждые десять минут: ушёл на час — турели молчат.
 * Привозим до той же половины склада, выше которой своё топливо уезжает, — иначе рейс гонял бы его по кругу.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { Building, ResourceState, ResourceType } from '../gameTypes';
import { balanceNumber } from '../tuning/balance';
import { payTransportFuel, type TransportFuelSources } from './transportFuel';

export const AUTO_TRANSPORT_FUEL_PER_SECOND = balanceNumber({
  key: 'platform.auto_transport_fuel',
  group: 'Платформы',
  section: 'Авто-транспортировка',
  label: 'Расход топлива, пока есть что везти',
  unit: 'ед./с',
  default: 0.1,
  min: 0,
  max: 1000,
  step: 0.05,
});
export const AUTO_TRANSPORT_SHARE_PER_SECOND = balanceNumber({
  key: 'platform.auto_transport_share',
  group: 'Платформы',
  section: 'Авто-транспортировка',
  label: 'Доля груза, уходящая на базу за секунду',
  default: 0.1,
  min: 0,
  max: 1,
  step: 0.01,
});
export const AUTO_TRANSPORT_KEEP_SHARE = balanceNumber({
  key: 'platform.auto_transport_keep_share',
  group: 'Платформы',
  section: 'Авто-транспортировка',
  label: 'Доля склада, которая остаётся зданиям платформы',
  hint: 'Для ресурса, который платформа и делает, и тратит: на базу едет только излишек сверх этой доли',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});

/** Груз меньше единицы рейса не стоит. */
const MIN_CARGO = 1;
const ZERO = D(0);

/** Что платформа делает и что тратят её здания. Энергия — не груз: у платформы своя сеть. */
export function platformFlows(
  tiles: Record<string, string>,
  buildingsById: ReadonlyMap<string, Building>,
): { makes: Set<ResourceType>; uses: Set<ResourceType> } {
  const makes = new Set<ResourceType>();
  const uses = new Set<ResourceType>();
  const collect = (into: Set<ResourceType>, flow: Building['production'] | undefined) => {
    for (const [res, perSecond] of Object.entries(flow ?? {})) {
      if (res !== 'energy' && perSecond && D(perSecond).gt(0)) into.add(res as ResourceType);
    }
  };
  // Выключенные и строящиеся — тоже: сырьё для них уже привезли, и увозить его рано.
  for (const id of new Set(Object.values(tiles))) {
    const building = buildingsById.get(id);
    collect(makes, building?.production);
    collect(uses, building?.consumption);
  }
  return { makes, uses };
}

/** Что жгут электростанции платформы — работающие и выключенные. */
export function stationFuels(tiles: Record<string, string>, buildingsById: ReadonlyMap<string, Building>): Set<ResourceType> {
  const fuels = new Set<ResourceType>();
  for (const id of new Set(Object.values(tiles))) {
    const building = buildingsById.get(id);
    if (!building?.production?.energy?.gt(0)) continue;
    for (const [res, perSecond] of Object.entries(building.consumption ?? {})) {
      if (res !== 'energy' && perSecond && D(perSecond).gt(0)) fuels.add(res as ResourceType);
    }
  }
  return fuels;
}

/** Сколько ресурса может уехать: всё сделанное платформой, а нужное ей самой — сверх запаса. */
export function exportableAmount(
  resource: ResourceType,
  stock: ResourceState | undefined,
  flows: ReturnType<typeof platformFlows>,
): Decimal {
  if (!stock || !flows.makes.has(resource)) return ZERO;
  const keep = flows.uses.has(resource) ? stock.max.mul(AUTO_TRANSPORT_KEEP_SHARE.get()) : ZERO;
  const spare = stock.amount.sub(keep);
  return spare.gte(MIN_CARGO) ? spare : ZERO;
}

interface ExportingPlatform {
  grid: { tiles: Record<string, string> };
  resources: Record<ResourceType, ResourceState>;
}

export interface AutoTransportStep<P> {
  /** Платформы после погрузки: кто ничего не отправил — прежним объектом. */
  platforms: P[];
  /** Привезено на базу. Прибавлять к складу, а не заменять им: топливо платится с того же склада. */
  delivered: Partial<Record<ResourceType, Decimal>>;
  /** Увезено с базы: топливо станциям платформ. */
  taken: Partial<Record<ResourceType, Decimal>>;
  /** Списать с резерва и со склада базы. */
  fuelSpent: TransportFuelSources;
  /** Везти есть что, а топлива нет: об этом надо сказать игроку. */
  stalled: boolean;
}

export function stepAutoTransport<P extends ExportingPlatform>(input: {
  platforms: readonly P[];
  buildingsById: ReadonlyMap<string, Building>;
  /** Везти ли обратным рейсом топливо станциям. */
  bringFuel?: boolean;
  /** Склад базы: сколько лежит и сколько влезает; `max` ≤ 0 — без предела. */
  base: (resource: ResourceType) => { amount: Decimal; max: Decimal };
  fuel: TransportFuelSources;
  dt: number;
}): AutoTransportStep<P> {
  const { buildingsById, base, dt } = input;
  const share = Math.min(1, AUTO_TRANSPORT_SHARE_PER_SECOND.get() * dt);
  const fuelCost = D(AUTO_TRANSPORT_FUEL_PER_SECOND.get() * dt);
  const delivered: Partial<Record<ResourceType, Decimal>> = {};
  const taken: Partial<Record<ResourceType, Decimal>> = {};
  // Остаток топлива — нарастающим итогом: иначе десять платформ платили бы из одного резерва.
  let fuel = input.fuel;
  let stalled = false;

  /** Сколько топлива ещё лежит на базе: из него же платят за сами перевозки. */
  const left = (r: ResourceType): Decimal => {
    if (r === 'gasoline') return fuel.gasoline;
    if (r === 'liquid_fuel') return fuel.liquidFuel;
    return base(r).amount.sub(taken[r] ?? ZERO);
  };
  const take = (r: ResourceType, amount: Decimal) => {
    taken[r] = (taken[r] ?? ZERO).add(amount);
    if (r === 'gasoline') fuel = { ...fuel, gasoline: fuel.gasoline.sub(amount) };
    if (r === 'liquid_fuel') fuel = { ...fuel, liquidFuel: fuel.liquidFuel.sub(amount) };
  };

  const platforms = input.platforms.map((platform) => {
    const flows = platformFlows(platform.grid.tiles, buildingsById);
    const cargo: Array<[ResourceType, Decimal]> = [];
    for (const resource of flows.makes) {
      const spare = exportableAmount(resource, platform.resources[resource], flows);
      if (spare.lte(0)) continue;
      const { amount, max } = base(resource);
      const room = max.gt(0) ? max.sub(amount).sub(delivered[resource] ?? ZERO) : spare;
      const sent = spare.mul(share).min(room);
      if (sent.gt(0)) cargo.push([resource, sent]);
    }
    // Чего станциям не хватает до половины бака; меньше единицы — ждём, как и с грузом на базу.
    const wanted: Array<[ResourceType, Decimal]> = [];
    if (input.bringFuel) {
      for (const resource of stationFuels(platform.grid.tiles, buildingsById)) {
        const tank = platform.resources[resource];
        const lack = tank ? tank.max.mul(AUTO_TRANSPORT_KEEP_SHARE.get()).sub(tank.amount) : ZERO;
        if (lack.gte(MIN_CARGO) && left(resource).gte(MIN_CARGO)) wanted.push([resource, lack.mul(share)]);
      }
    }
    if (cargo.length === 0 && wanted.length === 0) return platform;

    const payment = payTransportFuel(fuel, fuelCost);
    if (!payment.paid) {
      stalled = true;
      return platform;
    }
    fuel = payment.next;

    const resources = { ...platform.resources };
    for (const [resource, sent] of cargo) {
      resources[resource] = { ...resources[resource], amount: resources[resource].amount.sub(sent) };
      delivered[resource] = (delivered[resource] ?? ZERO).add(sent);
    }
    for (const [resource, lack] of wanted) {
      const brought = lack.min(left(resource));
      if (brought.lte(0)) continue;
      resources[resource] = { ...resources[resource], amount: resources[resource].amount.add(brought) };
      take(resource, brought);
    }
    return { ...platform, resources };
  });

  return {
    platforms,
    delivered,
    taken,
    fuelSpent: {
      reserve: input.fuel.reserve.sub(fuel.reserve),
      // Увезённое станциям — не плата за рейс: списывается своей строкой.
      liquidFuel: input.fuel.liquidFuel.sub(fuel.liquidFuel).sub(taken.liquid_fuel ?? ZERO),
      gasoline: input.fuel.gasoline.sub(fuel.gasoline).sub(taken.gasoline ?? ZERO),
    },
    stalled,
  };
}
