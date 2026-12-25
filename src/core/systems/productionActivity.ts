/**
 * КАКУЮ ДОЛЮ ВРЕМЕНИ ЗДАНИЯ РАБОТАЮТ НА ДЕЛЕ (bigplan 73).
 *
 * Граф поля знает мощность: сколько завод выпустит, если ему ничего не мешает. Мешают две вещи —
 * продукт некуда складывать и вход пуст, — и обе передаются по цепочке: полный склад стали
 * останавливает плавильню, та перестаёт есть руду, и следом встают шахты. Здесь эта цепочка
 * просчитывается до равновесия.
 *
 * Один расчёт на всех: по нему «Цепочки» пишут «простаивает», и по нему же шапка выбирает, что
 * держит выпуск (productionHold.ts). Пока каждый экран решал это сам, шапка звала искать хром, а
 * 95 % выпуска съедали полные склады.
 *
 * Считается на ТИПАХ зданий, а не на клетках: их десятки, и расчёт стоит доли миллисекунды.
 */

import type Decimal from 'break_eternity.js';
import type { ResourceType } from '../gameTypes';
import type { ProductionGraph } from './productionGraph';
import { isStorageFull } from './storageAlarm';

export interface Flow {
  /** Номер ресурса в `ActivityPlan.resources`. */
  res: number;
  rate: number;
}

export interface MakerPlan {
  key: string;
  label: string;
  tiles: number;
  outs: Flow[];
  ins: Flow[];
}

/** Граф поля, переложенный в числа: расчёт идёт раз в секунду, а поле меняется редко. */
export interface ActivityPlan {
  resources: ResourceType[];
  makers: MakerPlan[];
  /** Сколько ресурса делают и тратят в секунду, если ничто не стоит. */
  made: number[];
  eaten: number[];
}

export interface Stock {
  amount: Decimal;
  max: Decimal;
}

export interface ActivityInput {
  /** Склады, на которые смотрит расчёт. `true` — полон / пуст. */
  full: readonly boolean[];
  empty: readonly boolean[];
  /** Доля мощности здания сверх сырья и склада: энергосеть. Не задана — вся. */
  power?: (key: string) => number;
  /** Во сколько раз изменить выпуск при том же расходе: снятый штраф экологии. */
  boost?: number;
  /**
   * Считать до последнего знака. Экрану хватает сотых долей процента, а отлучка держит эти доли
   * часами: погрешность накопилась бы в сырьё, которого не было (awayRun.ts, bigplan 77).
   */
  exact?: boolean;
}

export interface Activity {
  /** По номеру здания в `plan.makers`: на какую часть мощности его пускают сырьё и склад. */
  share: number[];
  /** Доля мощности, которую даёт энергосеть, — сверх `share`. */
  cap: number[];
  /** Из-за чего меньше единицы: номер ресурса, который мешает. −1 — ничего. */
  by: number[];
  /** true — мешает полный склад `by`, false — пустой вход. */
  blocked: boolean[];
  /** По номеру ресурса: какую часть выпуска принимает его склад. */
  room: number[];
  /** По номеру ресурса: сколько его делают и тратят на деле, в секунду. */
  made: number[];
  eaten: number[];
}

const finite = (value: Decimal): number => {
  const n = value.toNumber();
  // Числа за пределом double на доли не влияют, а бесконечность дала бы NaN.
  return Number.isFinite(n) ? n : 1e300;
};

function buildPlan(field: ProductionGraph): ActivityPlan {
  const resources: ResourceType[] = [];
  const makers = new Map<string, MakerPlan>();
  const made: number[] = [];
  const eaten: number[] = [];
  const makerOf = (row: { key: string; label: string; tiles: number }): MakerPlan => {
    let maker = makers.get(row.key);
    if (!maker) makers.set(row.key, (maker = { key: row.key, label: row.label, tiles: row.tiles, outs: [], ins: [] }));
    return maker;
  };
  for (const node of field.values()) {
    if (node.resource === 'energy') continue;
    const res = resources.push(node.resource) - 1;
    made.push(finite(node.production));
    eaten.push(finite(node.consumption));
    for (const row of node.producers) makerOf(row).outs.push({ res, rate: finite(row.rate) });
    for (const row of node.consumers) makerOf(row).ins.push({ res, rate: finite(row.rate) });
  }
  return { resources, makers: [...makers.values()], made, eaten };
}

/** Поле меняется редко, а спрашивают раз в секунду: числа готовим один раз на граф. */
const plans = new WeakMap<ProductionGraph, ActivityPlan>();
export function activityPlan(field: ProductionGraph): ActivityPlan {
  let plan = plans.get(field);
  if (!plan) plans.set(field, (plan = buildPlan(field)));
  return plan;
}

/** Какие склады полны и какие пусты: пусто — это меньше секунды расхода, остаток у нуля дрожит. */
export function stockLimits(
  plan: ActivityPlan,
  stockOf: (resource: ResourceType) => Stock | undefined | null,
): { full: boolean[]; empty: boolean[] } {
  const full: boolean[] = [];
  const empty: boolean[] = [];
  plan.resources.forEach((resource, i) => {
    const stock = stockOf(resource);
    full.push(!!stock && isStorageFull(stock));
    empty.push(!!stock && plan.eaten[i] > 0 && stock.amount.lt(plan.eaten[i]));
  });
  return { full, empty };
}

/** Длиннее цепочек производства в каталоге нет, а кольцо переработки за столько проходов затухает. */
const MAX_ROUNDS = 40;
/** Обычная база сходится за длину своей цепочки; дальше идём полшагами. */
const FULL_ROUNDS = 12;
const SETTLED = 1e-4;
const EXACT_ROUNDS = 240;
const EXACT_SETTLED = 1e-9;

/**
 * Равновесие: сколько выдаёт каждое здание при таких складах.
 *
 * Полный склад пропускает ровно столько, сколько из него едят, пустой отдаёт ровно столько, сколько
 * в него делают. Поток делится между зданиями поровну (одна доля мощности на всех), но кого другая
 * причина держит ещё сильнее, тот лишнего не занимает: завод без хрома не отбирает углерод у плавильни.
 */
export function solveActivity(plan: ActivityPlan, input: ActivityInput): Activity {
  const { makers } = plan;
  const { full, empty, power, boost = 1 } = input;
  const settled = input.exact ? EXACT_SETTLED : SETTLED;
  const rounds = input.exact ? EXACT_ROUNDS : MAX_ROUNDS;
  const count = plan.resources.length;
  const cap = makers.map((m) => Math.max(0, Math.min(1, power?.(m.key) ?? 1)));
  /** Доля мощности, на которую здание пускают сырьё и склад; `cap` — сверх неё. */
  const share = makers.map(() => 1);
  const by = makers.map(() => -1);
  const blocked = makers.map(() => false);
  let room = new Array<number>(count).fill(1);
  let supply = new Array<number>(count).fill(1);

  /** Самое строгое ограничение здания, не считая ресурса `skip` на той же стороне. */
  const limitOf = (maker: MakerPlan, skipOut: number, skipIn: number): number => {
    let limit = 1;
    for (const eat of maker.ins) if (eat.res !== skipIn && supply[eat.res] < limit) limit = supply[eat.res];
    // Без сырья здание выпускает каждый продукт сам по себе: полный склад одного другой не держит.
    if (maker.ins.length > 0) {
      for (const out of maker.outs) if (out.res !== skipOut && room[out.res] < limit) limit = room[out.res];
    }
    return limit;
  };

  const flows = (): { made: number[]; eaten: number[] } => {
    const made = new Array<number>(count).fill(0);
    const eaten = new Array<number>(count).fill(0);
    makers.forEach((maker, i) => {
      for (const out of maker.outs) {
        const open = maker.ins.length > 0 ? share[i] : room[out.res];
        made[out.res] += out.rate * boost * cap[i] * open;
      }
      for (const eat of maker.ins) eaten[eat.res] += eat.rate * cap[i] * share[i];
    });
    return { made, eaten };
  };

  for (let round = 0; round < rounds; round += 1) {
    const { made, eaten } = flows();
    // Сколько занимают те, кого сильнее держит другое, и сколько просят остальные.
    const heldMade = new Array<number>(count).fill(0);
    const freeMade = new Array<number>(count).fill(0);
    const allMade = new Array<number>(count).fill(0);
    const heldAsk = new Array<number>(count).fill(0);
    const freeAsk = new Array<number>(count).fill(0);
    const allAsk = new Array<number>(count).fill(0);
    makers.forEach((maker, i) => {
      for (const out of maker.outs) {
        if (!full[out.res]) continue;
        const rate = out.rate * boost * cap[i];
        allMade[out.res] += rate;
        const other = limitOf(maker, out.res, -1);
        if (other < room[out.res]) heldMade[out.res] += rate * other;
        else freeMade[out.res] += rate;
      }
      for (const eat of maker.ins) {
        if (!empty[eat.res]) continue;
        const rate = eat.rate * cap[i];
        allAsk[eat.res] += rate;
        const other = limitOf(maker, -1, eat.res);
        if (other < supply[eat.res]) heldAsk[eat.res] += rate * other;
        else freeAsk[eat.res] += rate;
      }
    });
    /** Сколько достаётся остальным. Не хватает даже тем, кого держит другое, — значит, делят все. */
    const divide = (flow: number, held: number, free: number, all: number): number => {
      if (flow < held * (1 - settled)) return flow / all;
      return free > 0 ? Math.min(1, Math.max(0, flow - held) / free) : 1;
    };
    // Две нехватки у одного завода могут уступать друг другу по очереди без конца — полшага это гасят.
    const pace = round < FULL_ROUNDS ? 1 : 0.5;
    const settle = (from: number, to: number): number => from + (to - from) * pace;
    room = room.map((was, r) => (full[r] ? settle(was, divide(eaten[r], heldMade[r], freeMade[r], allMade[r])) : 1));
    supply = supply.map((was, r) => (empty[r] ? settle(was, divide(made[r], heldAsk[r], freeAsk[r], allAsk[r])) : 1));

    let moved = 0;
    makers.forEach((maker, i) => {
      let next = 1;
      by[i] = -1;
      blocked[i] = false;
      if (maker.ins.length > 0) {
        for (const out of maker.outs) {
          if (room[out.res] < next) { next = room[out.res]; by[i] = out.res; blocked[i] = true; }
        }
      }
      for (const eat of maker.ins) {
        if (supply[eat.res] < next) { next = supply[eat.res]; by[i] = eat.res; blocked[i] = false; }
      }
      moved = Math.max(moved, Math.abs(next - share[i]));
      share[i] = next;
    });
    if (moved < settled && round > 0) break;
  }
  return { share, cap, by, blocked, room, ...flows() };
}
