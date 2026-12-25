/**
 * ОТЛУЧКА ОТРЕЗКАМИ: что база сделала, пока игрока не было (bigplan 77).
 *
 * ЧТО БЫЛО СЛОМАНО. Отлучка умножала ставку, застывшую в момент ухода, на всё время отсутствия. Завод с титаном
 * на одну минуту работал всю ночь: отрицательная ставка сырья просто пропускалась. Буст «×7 на 30 секунд»
 * оплачивался за восемь часов, а здание, которое улучшалось последние пять секунд, не давало ничего.
 *
 * КАК ТЕПЕРЬ. Между двумя событиями база работает ровно, и отрезок считается одним умножением. Граница отрезка —
 * всё, что меняет ставки: склад наполнился или опустел, здание достроилось, буст или усиление гильдии кончились,
 * не осталось влияния на политики. Отрезков за ночь — десятки, поэтому расчёт стоит миллисекунды, а не полмиллиона
 * шагов игры.
 *
 * СВОЙСТВО, НА КОТОРОМ ВСЁ ДЕРЖИТСЯ: дважды по часу — то же, что раз по два. Поэтому здесь нет ни средних, ни
 * округлений: каждый отрезок продолжает прежний с теми запасами, на которых тот кончился.
 *
 * Сколько работает каждое здание при полных и пустых складах, решает общий расчёт `productionActivity.ts` — тот же,
 * по которому «Цепочки» пишут «простаивает». Энергия для него такой же ресурс: станция её делает, завод тратит,
 * полный накопитель убавляет станцию вместе с топливом, пустой делит выработку на всех одной долей.
 *
 * ЧИСЛА, А НЕ DECIMAL — как в энергобалансе: ставки далеки от границ double, а запас переводит вызывающий.
 */

import type { ResourceType } from '../gameTypes';
import { solveActivity, type Activity, type ActivityPlan, type Flow, type MakerPlan } from './productionActivity';

export interface AwayFlow {
  resource: ResourceType;
  /** Единиц в секунду работы в полную силу. */
  rate: number;
}

/** Ставки линии без политик, в долях от ставок с ними. */
export interface AwayRatios {
  outs: number;
  ins: number;
  makes: number;
  takes: number;
}

/** Одинаковые здания, которые начали работать в один момент. */
export interface AwayLine {
  building: string;
  tiles: readonly string[];
  /** С какой секунды отлучки линия работает. Ноль — с самого ухода, дальше — с конца стройки или улучшения. */
  from: number;
  outs: readonly AwayFlow[];
  ins: readonly AwayFlow[];
  /** Энергия, /с: сколько даёт и сколько берёт. */
  makes: number;
  takes: number;
  /** Берёт последней, что осталось: культура, фермы, сырьё лабораторий. Себя за счёт цехов не кормит. */
  last?: boolean;
  /** Не задано — политики на линию не действуют. */
  unaided?: AwayRatios;
}

export interface AwayStock {
  amount: number;
  /** Вместимость при уходе; ноль — склада нет, и предела тоже. */
  max: number;
  /** Вместимость после достроенных складов — с `AwayRunInput.maxFrom`. */
  laterMax?: number;
}

/** Временный множитель: скорость базы и расход энергии. */
export interface AwayTempo {
  production: number;
  energyCost: number;
}

export interface AwayRunInput {
  /** Сколько секунд считать: потолок отсутствия уже применён. */
  seconds: number;
  lines: readonly AwayLine[];
  stocks: Partial<Record<ResourceType, AwayStock>>;
  maxFrom?: number;
  /** Выработка мегаструктур, /с: от скорости базы не зависит. */
  bonusEnergy?: number;
  /** Доля обычной работы, 0..1. */
  efficiency: number;
  nightShift?: { rentPerSecond: number; efficiency: number };
  /** Бусты и усиления: в какие секунды они меняются и что действует в данную. */
  tempo?: { edges: readonly number[]; at: (second: number) => AwayTempo };
  /** Содержание политик сверх прихода влияния, /с, и сколько влияния есть. */
  influence?: { amount: number; drain: number };
  /** Политика «снижение потерь»: какую часть недостачи энергии она прощает. */
  deficitRelief?: number;
  /** Ресурсы, которые без игрока не копятся (мусор): рост отбрасывается, расход идёт. */
  noGrowth?: ReadonlySet<string>;
}

export interface AwayStockResult {
  start: number;
  end: number;
  /** Сделано всего, вместе с тем, что тут же съели заводы. */
  made: number;
  /** На какой секунде склад впервые наполнился и впервые опустел. null — не случилось. */
  fullAt: number | null;
  emptyAt: number | null;
}

/** Кто стоит к концу отлучки и чего ему не хватает. */
export interface AwayIdle {
  resource: ResourceType;
  building: string;
  tiles: readonly string[];
}

export interface AwayRunResult {
  stocks: Partial<Record<ResourceType, AwayStockResult>>;
  /** Какая доля зданий с товаром работала до секунды `until`. */
  activity: { until: number; share: number }[];
  /** Средняя доля обычной работы: с «Ночной сменой» она выше. */
  efficiency: number;
  /** Доля оплаченной «Ночной смены» и сколько энергии она взяла. */
  nightShare: number;
  nightFee: number;
  influenceSpent: number;
  /** На какой секунде кончилось влияние и политики погасли. */
  policiesOffAt: number | null;
  /** Полные склады, которые кто-то наполнял, и сколько всего товаров база делает. */
  full: ResourceType[];
  goods: number;
  starving: AwayIdle[];
  segments: number;
}

/** Столько отрезков хватает любой настоящей базе; дальше идём крупными шагами, чтобы расчёт кончился. */
const FINE_SEGMENTS = 400;
const COARSE_STEPS = 48;
/** Дальше — обрыв: лучше не доплатить за хвост отлучки, чем повесить игроку страницу. */
const MOST_SEGMENTS = FINE_SEGMENTS + 4 * COARSE_STEPS;
/** Относительная погрешность: остаток меньше неё — пусто, а не запас. */
const DUST = 1e-9;
/** Здание, которое работает реже, — стоит. */
const STANDING = 0.05;

interface Maker extends MakerPlan {
  line: number;
  /** Последняя очередь: в общий делёж не идёт, пока ресурса нет. */
  lastFor: number;
}

/** Всё, что не меняется, пока не случилось события: какие линии работают и с какими ставками. */
interface Regime {
  makers: Maker[];
  /** Мощность по каждому ресурсу — по ней крупный шаг решает, хватит ли запаса. */
  made: number[];
  eaten: number[];
}

interface Solved {
  makers: Maker[];
  activity: Activity;
  made: number[];
  eaten: number[];
}

const NEUTRAL: AwayTempo = { production: 1, energyCost: 1 };
const SAME: AwayRatios = { outs: 1, ins: 1, makes: 1, takes: 1 };

export function runAway(input: AwayRunInput): AwayRunResult {
  const { lines, seconds } = input;
  const ids: ResourceType[] = ['energy'];
  const index = new Map<ResourceType, number>([['energy', 0]]);
  const idOf = (resource: ResourceType): number => {
    let i = index.get(resource);
    if (i === undefined) index.set(resource, (i = ids.push(resource) - 1));
    return i;
  };
  for (const line of lines) for (const flow of [...line.outs, ...line.ins]) idOf(flow.resource);
  const count = ids.length;
  const energy = 0;

  const stockOf = (r: number) => input.stocks[ids[r]];
  const capOf = (r: number, later: boolean): number => {
    const stock = stockOf(r);
    const max = later ? (stock?.laterMax ?? stock?.max) : stock?.max;
    return max !== undefined && max > 0 ? max : Infinity;
  };
  const amount = ids.map((_, r) => Math.max(0, stockOf(r)?.amount ?? 0));
  const start = amount.slice();
  const madeTotal = new Array<number>(count).fill(0);
  const fullAt = new Array<number | null>(count).fill(null);
  const emptyAt = new Array<number | null>(count).fill(null);
  const grows = ids.map((id) => !input.noGrowth?.has(id));

  /** Моменты, когда меняются сами ставки. */
  const edges = [...new Set([...lines.map((l) => l.from), ...(input.tempo?.edges ?? []), input.maxFrom ?? 0])]
    .filter((t) => t > 0 && t < seconds)
    .sort((a, b) => a - b);

  const drain = Math.max(0, input.influence?.drain ?? 0);
  let influence = Math.max(0, input.influence?.amount ?? 0);
  /** Политики горят: содержание покрыто приходом или ещё есть запас. */
  let aided = drain === 0 || influence > 0;
  let policiesOffAt: number | null = aided ? null : 0;
  const influenceStart = influence;

  const buildRegime = (at: number): Regime => {
    const tempo = input.tempo?.at(at) ?? NEUTRAL;
    const makers: Maker[] = [];
    const add = (line: number, name: string, tiles: number, outs: Flow[], ins: Flow[], last = false) => {
      if (outs.length === 0 && ins.length === 0) return;
      makers.push({ key: name, label: name, tiles, outs, ins, line, lastFor: last && ins.length > 0 ? ins[0].res : -1 });
    };
    lines.forEach((line, i) => {
      if (line.from > at) return;
      const mult = aided ? SAME : (line.unaided ?? SAME);
      const speed = tempo.production;
      const scaled = (flows: readonly AwayFlow[], by: number): Flow[] =>
        flows.filter((f) => f.rate * by > 0).map((f) => ({ res: idOf(f.resource), rate: f.rate * by }));
      const outs = scaled(line.outs, speed * mult.outs);
      const ins = scaled(line.ins, speed * mult.ins);
      // Собственные нужды станции вычитаются из её же выработки: нехватка их не режет (energyBalance.ts).
      const net = line.makes * speed * mult.makes - line.takes * speed * mult.takes * tempo.energyCost;
      const tiles = line.tiles.length;
      const gives: Flow[] = net > 0 ? [{ res: energy, rate: net }] : [];
      const takes: Flow[] = net < 0 ? [{ res: energy, rate: -net }] : [];
      if (line.last) {
        // Каждому входу — своя очередь: нехватка урана не бережёт энергию, и наоборот.
        for (const eat of [...ins, ...takes]) add(i, line.building, tiles, [], [eat], true);
      } else if (ins.length > 0 || outs.length === 0) {
        add(i, line.building, tiles, [...outs, ...gives], [...ins, ...takes]);
      } else {
        // Без сырья каждый продукт идёт сам по себе: полный склад одного другой не держит, и энергию не просит.
        for (const out of outs) add(i, line.building, tiles, [out], takes.map((t) => ({ ...t, rate: t.rate / outs.length })));
        add(i, line.building, tiles, gives, []);
      }
    });
    if ((input.bonusEnergy ?? 0) > 0) add(-1, '', 0, [{ res: energy, rate: input.bonusEnergy! }], []);
    const made = new Array<number>(count).fill(0);
    const eaten = new Array<number>(count).fill(0);
    for (const m of makers) {
      for (const out of m.outs) made[out.res] += out.rate;
      for (const eat of m.ins) eaten[eat.res] += eat.rate;
    }
    return { makers, made, eaten };
  };

  const solve = (regime: Regime, full: boolean[], empty: boolean[], extra: Maker | null, thrift = 1): Solved => {
    const makers = regime.makers.filter((m) => m.lastFor < 0 || !empty[m.lastFor]);
    if (extra) makers.push(extra);
    const used = thrift === 1 ? makers : makers.map((m) =>
      m.ins.some((f) => f.res === energy)
        ? { ...m, ins: m.ins.map((f) => (f.res === energy ? { ...f, rate: f.rate * thrift } : f)) }
        : m);
    const plan: ActivityPlan = { resources: ids, makers: used, made: regime.made, eaten: regime.eaten };
    const activity = solveActivity(plan, { full, empty, exact: true });
    const flows = settleShares(used, activity, empty, count);
    return { makers: used, activity, ...flows };
  };

  const relief = Math.max(0, input.deficitRelief ?? 0);
  /** Нехватка с политикой «снижение потерь»: платят `paid`, а работают на большую долю. */
  const solveShort = (regime: Regime, full: boolean[], empty: boolean[]): Solved => {
    const plain = solve(regime, full, empty, null);
    if (!(relief > 0) || !empty[energy] || !(regime.eaten[energy] > 0)) return plain;
    const paid = Math.min(1, plain.eaten[energy] / regime.eaten[energy]);
    if (!(paid > 0) || paid >= 1 - DUST) return plain;
    const works = Math.min(paid + (1 - paid) * relief, paid * (1 + relief));
    return solve(regime, full, empty, null, paid / works);
  };

  const activityLog: { until: number; share: number }[] = [];
  let workTime = 0;
  let nightTime = 0;
  let nightFee = 0;
  let t = 0;
  let segments = 0;
  let edge = 0;
  let last: Solved | null = null;
  let regime = buildRegime(0);

  const flagsAt = (caps: number[], reachMade: number[], reachEaten: number[]) => ({
    full: amount.map((a, r) => grows[r] && a >= caps[r] * (1 - DUST) - reachMade[r]),
    // Мусор без игрока не копится, но и переработка сверх запаса и выпуска не идёт.
    empty: amount.map((a, r) => regime.eaten[r] > 0 && a <= Math.max(regime.eaten[r] * DUST, reachEaten[r])),
  });
  const none = new Array<number>(count).fill(0);

  while (t < seconds - 1e-9 && segments < MOST_SEGMENTS) {
    segments += 1;
    const later = t >= (input.maxFrom ?? 0);
    const caps = ids.map((_, r) => capOf(r, later));
    while (edge < edges.length && edges[edge] <= t + 1e-9) edge += 1;
    const nextEdge = edge < edges.length ? edges[edge] : seconds;
    const coarse = segments > FINE_SEGMENTS;
    const step = coarse ? Math.max((seconds - t) / Math.max(1, COARSE_STEPS - (segments - FINE_SEGMENTS)), 1) : Infinity;
    const horizon = Math.min(seconds - t, nextEdge - t, step);
    const { full, empty } = coarse
      ? flagsAt(caps, regime.made.map((m) => m * horizon), regime.eaten.map((e) => e * horizon))
      : flagsAt(caps, none, none);
    // Мусор, полный ещё при уходе, цехи по-прежнему держит: роста нет, но и места тоже.
    amount.forEach((a, r) => { if (!grows[r] && a >= caps[r]) full[r] = true; });

    /*
     * «НОЧНАЯ СМЕНА» берёт плату из выработки, а не из свободного места: у здоровой базы накопитель полон, и по
     * месту она получала 75 % вместо обещанных 95. Сколько энергии лишней, видно, если накопитель не считать полным.
     */
    let efficiency = input.efficiency;
    let share = 0;
    let rent: Maker | null = null;
    let solved: Solved | null = null;
    if (input.nightShift && input.nightShift.rentPerSecond > 0) {
      const open = full[energy] ? full.map((f, r) => f && r !== energy) : full;
      const free = solveShort(regime, open, empty);
      const spare = Math.max(0, free.made[energy] - free.eaten[energy]) * input.efficiency;
      share = Math.min(1, spare / input.nightShift.rentPerSecond);
      efficiency += Math.max(0, input.nightShift.efficiency - input.efficiency) * share;
      if (share > 0 && efficiency > 0) {
        rent = { key: '', label: '', tiles: 0, outs: [], ins: [{ res: energy, rate: (input.nightShift.rentPerSecond * share) / efficiency }], line: -1, lastFor: -1 };
      }
      if (!rent && !full[energy]) solved = free;
    }
    solved ??= rent ? solve(regime, full, empty, rent) : solveShort(regime, full, empty);

    const net = solved.made.map((m, r) => {
      let flow = m - solved!.eaten[r];
      // Кому досталась последняя очередь, берёт из остатка; своего дефицита он не создаёт.
      if (empty[r] && flow > 0) {
        for (const m2 of regime.makers) if (m2.lastFor === r) flow = Math.max(0, flow - m2.ins[0].rate);
      }
      if (empty[r] && flow < 0) flow = 0;
      if (flow > 0 && (!grows[r] || full[r])) flow = 0;
      return flow * efficiency;
    });

    let dt = horizon;
    let hit = -1;
    for (let r = 0; r < count; r += 1) {
      if (net[r] < 0 && !empty[r]) {
        const left = amount[r] / -net[r];
        if (left < dt) { dt = left; hit = r; }
      } else if (net[r] > 0 && !full[r]) {
        const left = (caps[r] - amount[r]) / net[r];
        if (left < dt) { dt = left; hit = r; }
      }
    }
    if (aided && drain > 0 && influence / drain < dt) { dt = influence / drain; hit = -2; }
    dt = Math.max(0, dt);

    for (let r = 0; r < count; r += 1) {
      madeTotal[r] += solved.made[r] * efficiency * dt;
      if (net[r] === 0) continue;
      const next = r === hit ? (net[r] > 0 ? caps[r] : 0) : amount[r] + net[r] * dt;
      amount[r] = Math.max(0, net[r] > 0 ? Math.min(next, Math.max(caps[r], amount[r])) : next);
    }
    t += dt;
    workTime += efficiency * dt;
    nightTime += share * dt;
    nightFee += share * (input.nightShift?.rentPerSecond ?? 0) * dt;
    if (dt > 0) {
      const working = workingShare(lines, solved, t - dt);
      const tail = activityLog[activityLog.length - 1];
      if (tail && Math.abs(tail.share - working) < 1e-6) tail.until = t;
      else activityLog.push({ until: t, share: working });
    }
    amount.forEach((a, r) => {
      if (fullAt[r] === null && a >= caps[r] * (1 - DUST)) fullAt[r] = t;
      if (emptyAt[r] === null && start[r] > 0 && a <= start[r] * DUST && regime.eaten[r] > 0) emptyAt[r] = t;
    });
    last = solved;

    let rebuild = edge < edges.length && t >= edges[edge] - 1e-9;
    if (aided && drain > 0) {
      influence = hit === -2 ? 0 : Math.max(0, influence - drain * dt);
      if (influence <= 0) {
        aided = false;
        policiesOffAt = t;
        rebuild = true;
      }
    }
    // Момент события берём ровно: иначе линия с `from` чуть позже `t` пропустила бы свой отрезок.
    if (edge < edges.length && t >= edges[edge] - 1e-9) t = Math.max(t, edges[edge]);
    if (rebuild) regime = buildRegime(t);
  }

  const caps = ids.map((_, r) => capOf(r, seconds >= (input.maxFrom ?? 0)));
  const makesGoods = new Set<number>();
  for (const line of lines) if (line.from <= seconds) for (const out of line.outs) if (grows[idOf(out.resource)]) makesGoods.add(idOf(out.resource));
  const stocks: AwayRunResult['stocks'] = {};
  ids.forEach((id, r) => {
    stocks[id] = { start: start[r], end: amount[r], made: madeTotal[r], fullAt: fullAt[r], emptyAt: emptyAt[r] };
  });
  return {
    stocks,
    activity: activityLog,
    efficiency: t > 0 ? workTime / t : input.efficiency,
    nightShare: t > 0 ? nightTime / t : 0,
    nightFee,
    influenceSpent: influenceStart - influence,
    policiesOffAt,
    full: [...makesGoods].filter((r) => amount[r] >= caps[r] * (1 - DUST)).map((r) => ids[r]),
    goods: makesGoods.size,
    starving: last ? starvingLines(lines, last, ids) : [],
    segments,
  };
}

/** Сколько склад пропускает продукта: у здания с сырьём это его общая доля, у добытчика — место под этот продукт. */
const openOf = (maker: MakerPlan, share: number, activity: Activity): number =>
  maker.ins.length > 0 ? share : activity.room[maker.outs[0]?.res ?? 0] ?? 1;

/**
 * Потоки по долям — и проверка, что из пустого склада не взяли больше, чем в него положили.
 *
 * Общий расчёт сходится к равновесию почти всегда, но кольцо переработки может его раскачивать. Для подписи на
 * экране это неважно, а здесь стало бы товаром из воздуха: лишнее убавляем у едоков, пока баланс не сойдётся.
 */
function settleShares(makers: Maker[], activity: Activity, empty: readonly boolean[], count: number): { made: number[]; eaten: number[] } {
  const { share } = activity;
  for (let pass = 0; ; pass += 1) {
    const made = new Array<number>(count).fill(0);
    const eaten = new Array<number>(count).fill(0);
    makers.forEach((maker, i) => {
      const open = openOf(maker, share[i], activity);
      for (const out of maker.outs) made[out.res] += out.rate * open;
      for (const eat of maker.ins) eaten[eat.res] += eat.rate * share[i];
    });
    let short = false;
    const cut = made.map((m, r) => {
      if (!empty[r] || eaten[r] <= m * (1 + 1e-7) + 1e-300) return 1;
      short = true;
      // Кольцо, которое само себя не кормит, убывало бы бесконечно: оно стоит.
      return pass < 200 ? m / eaten[r] : 0;
    });
    if (!short) return { made, eaten };
    makers.forEach((maker, i) => {
      for (const eat of maker.ins) if (cut[eat.res] < 1) share[i] *= cut[eat.res];
    });
  }
}

/** Какая доля зданий с товаром работает. Станции и лаборатории не в счёт: они стоят и при полном порядке. */
function workingShare(lines: readonly AwayLine[], solved: Solved, at: number): number {
  let all = 0;
  let works = 0;
  const best = new Map<number, number>();
  solved.makers.forEach((maker, i) => {
    if (maker.line < 0 || maker.outs.length === 0 || maker.outs.every((o) => o.res === 0)) return;
    const open = openOf(maker, solved.activity.share[i], solved.activity);
    // Из нескольких продуктов здания работает хоть один — оно не стоит.
    best.set(maker.line, Math.max(best.get(maker.line) ?? 0, open));
  });
  lines.forEach((line, i) => {
    if (line.from > at || line.outs.length === 0) return;
    all += line.tiles.length;
    works += line.tiles.length * (best.get(i) ?? 0);
  });
  return all > 0 ? works / all : 0;
}

function starvingLines(lines: readonly AwayLine[], solved: Solved, ids: readonly ResourceType[]): AwayIdle[] {
  const rows = new Map<string, AwayIdle & { tiles: string[] }>();
  solved.makers.forEach((maker, i) => {
    const by = solved.activity.by[i];
    if (maker.line < 0 || maker.lastFor >= 0 || by < 0 || solved.activity.blocked[i]) return;
    if (solved.activity.share[i] > STANDING || maker.outs.length === 0) return;
    const key = `${ids[by]}|${maker.key}`;
    const row = rows.get(key) ?? { resource: ids[by], building: maker.key, tiles: [] };
    for (const tile of lines[maker.line].tiles) if (!row.tiles.includes(tile)) row.tiles.push(tile);
    rows.set(key, row);
  });
  return [...rows.values()].sort((a, b) => b.tiles.length - a.tiles.length);
}

/** Когда база встала: последняя секунда, до которой работала хотя бы `STANDING` часть зданий. */
export function workedUntil(activity: AwayRunResult['activity'], standing = STANDING): number {
  for (let i = activity.length - 1; i >= 0; i -= 1) if (activity[i].share > standing) return activity[i].until;
  return 0;
}
