/**
 * Отлучка отрезками (bigplan 77): свойства, без которых она или дарит товар, или отнимает.
 */

import { describe, expect, it } from 'vitest';
import type { ResourceType } from '../gameTypes';
import { runAway, workedUntil, type AwayLine, type AwayRunInput, type AwayStock } from './awayRun';

const HOUR = 3600;

const line = (building: string, part: Partial<AwayLine>): AwayLine => ({
  building, tiles: [`${building},0`], from: 0, outs: [], ins: [], makes: 0, takes: 0, ...part,
});
const mine = (resource: ResourceType, rate: number, part: Partial<AwayLine> = {}) =>
  line(`mine_${resource}`, { outs: [{ resource, rate }], ...part });
const factory = (from: Partial<Record<ResourceType, number>>, to: Partial<Record<ResourceType, number>>, part: Partial<AwayLine> = {}) => {
  const flows = (x: object) => Object.entries(x).map(([resource, rate]) => ({ resource: resource as ResourceType, rate: rate as number }));
  return line(`factory_${Object.keys(to).join('_')}`, { ins: flows(from), outs: flows(to), ...part });
};
const run = (part: Partial<AwayRunInput>) => runAway({ seconds: HOUR, lines: [], stocks: {}, efficiency: 1, ...part });
const end = (result: ReturnType<typeof runAway>, id: ResourceType) => result.stocks[id]!.end;

describe('завод без сырья', () => {
  it('выпускает ровно столько, на сколько хватило запаса и добычи', () => {
    // Титана на минуту, добыча закрывает десятую часть нужды.
    const result = run({
      seconds: 8 * HOUR,
      stocks: { titanium: { amount: 60, max: 1000 }, titanium_alloy: { amount: 0, max: 1e9 } },
      lines: [mine('titanium', 0.1), factory({ titanium: 1 }, { titanium_alloy: 0.5 })],
    });
    expect(end(result, 'titanium')).toBe(0);
    expect(result.stocks.titanium!.emptyAt).toBeCloseTo(60 / 0.9, 3);
    expect(end(result, 'titanium_alloy')).toBeCloseTo((60 + 0.1 * 8 * HOUR) * 0.5, 3);
  });

  it('без добычи встаёт совсем и назван стоящим', () => {
    const result = run({
      stocks: { titanium: { amount: 31, max: 100 }, titanium_alloy: { amount: 0, max: 1e9 } },
      lines: [mine('ore', 1), factory({ titanium: 0.5 }, { titanium_alloy: 1 })],
    });
    expect(end(result, 'titanium_alloy')).toBeCloseTo(62, 6);
    expect(result.stocks.titanium!.emptyAt).toBeCloseTo(62, 6);
    expect(result.starving).toEqual([{ resource: 'titanium', building: 'factory_titanium_alloy', tiles: ['factory_titanium_alloy,0'] }]);
  });

  it('полный склад останавливает всю цепочку, и сырьё копится дальше', () => {
    const result = run({
      stocks: { ore: { amount: 0, max: 1000 }, steel: { amount: 0, max: 100 } },
      lines: [mine('ore', 2), factory({ ore: 1 }, { steel: 1 })],
    });
    expect(result.stocks.steel).toMatchObject({ end: 100, fullAt: 100 });
    expect(result.stocks.ore!.fullAt).toBeCloseTo(100 + 900 / 2, 6);
    expect(result.full.sort()).toEqual(['ore', 'steel']);
    expect(workedUntil(result.activity)).toBeCloseTo(550, 6);
  });
});

describe('энергия — такой же ресурс', () => {
  it('на пустом накопителе заводы получают то, что дают станции', () => {
    const result = run({
      stocks: { energy: { amount: 100, max: 1000 }, ore: { amount: 0, max: 1e9 } },
      lines: [line('station', { makes: 5 }), mine('ore', 1, { takes: 10 })],
    });
    // 20 секунд на запасе, дальше половина мощности.
    expect(end(result, 'energy')).toBe(0);
    expect(end(result, 'ore')).toBeCloseTo(20 + (HOUR - 20) * 0.5, 6);
  });

  it('станция без топлива гаснет, а при полном накопителе лишнего не жжёт', () => {
    const station = line('station', { ins: [{ resource: 'natural_gas', rate: 1 }], makes: 10 });
    const full = run({
      stocks: { energy: { amount: 1000, max: 1000 }, natural_gas: { amount: 1000, max: 1000 }, ore: { amount: 0, max: 1e9 } },
      lines: [station, mine('ore', 1, { takes: 1 })],
    });
    expect(end(full, 'natural_gas')).toBeCloseTo(1000 - HOUR * 0.1, 4);
    expect(end(full, 'energy')).toBe(1000);
    const dry = run({
      stocks: { energy: { amount: 0, max: 1000 }, natural_gas: { amount: 10, max: 1000 }, ore: { amount: 0, max: 1e9 } },
      lines: [station, mine('ore', 1, { takes: 1 })],
    });
    expect(end(dry, 'ore')).toBeCloseTo(10 + 90, 4);
  });

  it('культура и фермы не отнимают энергию у цехов', () => {
    const result = run({
      stocks: { energy: { amount: 0, max: 1000 }, ore: { amount: 0, max: 1e9 } },
      lines: [line('station', { makes: 10 }), mine('ore', 1, { takes: 8 }), line('park', { takes: 100, last: true })],
    });
    expect(end(result, 'ore')).toBeCloseTo(HOUR, 6);
    expect(end(result, 'energy')).toBe(0);
  });
});

describe('время идёт отрезками', () => {
  it('буст платится, только пока шёл', () => {
    const result = run({
      seconds: 8 * HOUR,
      stocks: { ore: { amount: 0, max: 1e9 } },
      lines: [mine('ore', 1)],
      tempo: { edges: [30], at: (s) => ({ production: s < 30 ? 7 : 1, energyCost: 1 }) },
    });
    expect(end(result, 'ore')).toBeCloseTo(8 * HOUR + 30 * 6, 6);
  });

  it('достроенное здание работает с конца стройки', () => {
    const result = run({ stocks: { ore: { amount: 0, max: 1e9 } }, lines: [mine('ore', 1), mine('ore', 2, { building: 'new', from: 600 })] });
    expect(end(result, 'ore')).toBeCloseTo(HOUR + 2 * (HOUR - 600), 6);
    // Стройка дольше отлучки не дала ничего.
    expect(end(run({ stocks: { ore: { amount: 0, max: 1e9 } }, lines: [mine('ore', 1, { from: HOUR + 1 })] }), 'ore')).toBe(0);
  });

  it('место прибавляется, когда склад достроен', () => {
    const result = run({
      stocks: { ore: { amount: 0, max: 100, laterMax: 1e6 } },
      lines: [mine('ore', 1, { from: 600 })],
      maxFrom: 900,
    });
    expect(end(result, 'ore')).toBeCloseTo(100 + (HOUR - 900), 6);
  });

  it('влияния не хватило — остаток без политик', () => {
    const lines = [mine('ore', 1.3, { unaided: { outs: 1 / 1.3, ins: 1, makes: 1, takes: 1 } })];
    const stocks = { ore: { amount: 0, max: 1e9 } };
    const broke = run({ lines, stocks, influence: { amount: 100, drain: 0.2 } });
    expect(broke.policiesOffAt).toBeCloseTo(500, 6);
    expect(broke.influenceSpent).toBeCloseTo(100, 6);
    expect(end(broke, 'ore')).toBeCloseTo(500 * 1.3 + (HOUR - 500), 4);
    const rich = run({ lines, stocks, influence: { amount: 5000, drain: 0.2 } });
    expect(rich.influenceSpent).toBeCloseTo(720, 6);
    expect(end(rich, 'ore')).toBeCloseTo(HOUR * 1.3, 4);
    // Приход покрывает содержание — политики горят и при пустом запасе.
    expect(end(run({ lines, stocks, influence: { amount: 0, drain: 0 } }), 'ore')).toBeCloseTo(HOUR * 1.3, 4);
  });

  it('мусор без игрока не копится, а переработчик тратит запас', () => {
    const noGrowth = new Set(['waste']);
    const stocks = { waste: { amount: 50, max: 100 }, ore: { amount: 0, max: 1e9 } };
    expect(end(run({ noGrowth, stocks, lines: [line('m', { outs: [{ resource: 'ore', rate: 1 }, { resource: 'waste', rate: 1 }] })] }), 'waste')).toBe(50);
    expect(end(run({ noGrowth, stocks, lines: [factory({ waste: 1 }, { ore: 1 })] }), 'waste')).toBe(0);
  });
});

describe('«Ночная смена»', () => {
  const night = { rentPerSecond: 12, efficiency: 0.95 };
  const lines = [line('station', { makes: 1300 }), mine('ore', 1)];

  it('при полном накопителе и избытке энергии даёт полные 95 %', () => {
    const result = run({ efficiency: 0.75, nightShift: night, lines, stocks: { energy: { amount: 500, max: 500 }, ore: { amount: 0, max: 1e9 } } });
    expect(result.efficiency).toBeCloseTo(0.95, 9);
    expect(result.nightShare).toBeCloseTo(1, 9);
    expect(end(result, 'ore')).toBeCloseTo(HOUR * 0.95, 6);
    expect(end(result, 'energy')).toBe(500);
  });

  it('слабая сеть оплачивает часть смены и не уходит в минус', () => {
    const weak = [line('station', { makes: 8 }), mine('ore', 1)];
    const stocks = { energy: { amount: 0, max: 1e9 }, ore: { amount: 0, max: 1e9 } };
    const result = run({ efficiency: 0.75, nightShift: night, lines: weak, stocks });
    // 8/с × 0.75 = 6 из 12 — половина надбавки.
    expect(result.nightShare).toBeCloseTo(0.5, 9);
    expect(result.efficiency).toBeCloseTo(0.85, 9);
    expect(end(result, 'energy')).toBeGreaterThan(0);
    const none = run({ efficiency: 0.75, nightShift: night, lines: [mine('ore', 1)], stocks });
    expect(none.efficiency).toBeCloseTo(0.75, 9);
  });
});

// ============================================================================
// СЛУЧАЙНЫЕ БАЗЫ
// ============================================================================

/**
 * По порядку цепочки: здание делает только то, что правее его сырья, как в каталоге. В выдуманном кольце «сталь из
 * стекла, стекло из стали» у общего расчёта бывает два равновесия, и сравнивать там нечего.
 */
const GOODS: ResourceType[] = ['ore', 'carbon', 'steel', 'glass', 'sand', 'plastic', 'oil', 'engine', 'battery', 'waste'];

function randomBase(seed: number): AwayRunInput {
  let state = seed * 2654435761 + 1;
  const next = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const lines: AwayLine[] = [line('station', { makes: 5 + next() * 60 })];
  if (next() < 0.5) lines.push(line('gas', { makes: 30, ins: [{ resource: 'oil', rate: next() }] }));
  for (let i = 0; i < 4; i += 1) lines.push(mine(GOODS[i], next() * 3, { building: `m${i}`, takes: next() * 6, from: next() < 0.3 ? next() * HOUR * 2 : 0 }));
  for (let i = 0; i < 6; i += 1) {
    const [a, b, c] = [0, 0, 0].map(() => Math.floor(next() * GOODS.length)).sort((x, y) => x - y).map((n) => GOODS[n]);
    const ins = [...new Set([a, b])].map((resource) => ({ resource, rate: 0.1 + next() * 2 }));
    const outs = [...new Set([c, next() < 0.3 ? 'waste' as const : c])].filter((r) => r !== a && r !== b).map((resource) => ({ resource, rate: 0.1 + next() * 2 }));
    lines.push(line(`f${i}`, {
      ins, outs, takes: next() * 8, from: next() < 0.2 ? next() * HOUR : 0,
      unaided: { outs: 0.7, ins: 0.9, makes: 0.8, takes: 1.1 },
    }));
  }
  lines.push(line('park', { takes: next() * 10, last: true }));
  const stocks: Partial<Record<ResourceType, AwayStock>> = { energy: { amount: next() * 5000, max: 5000 } };
  for (const id of GOODS) {
    const max = 200 + next() * 4000;
    stocks[id] = { amount: next() < 0.3 ? 0 : next() * max, max, laterMax: max * 1.5 };
  }
  const boostEnds = next() * 1000;
  return {
    seconds: 2 * HOUR, lines, stocks, maxFrom: next() * HOUR, efficiency: 0.75, noGrowth: new Set(['waste']),
    nightShift: next() < 0.5 ? { rentPerSecond: 12, efficiency: 0.95 } : undefined,
    tempo: { edges: [boostEnds], at: (s) => (s < boostEnds ? { production: 7, energyCost: 0.5 } : { production: 1, energyCost: 1 }) },
    influence: { amount: next() * 1000, drain: next() < 0.5 ? 0.2 : 0 },
    bonusEnergy: next() * 5,
    deficitRelief: next() < 0.3 ? 0.5 : 0,
  };
}

/** Та же база через `seconds`: запасы, сроки и влияние — какими их оставил первый кусок. */
function after(input: AwayRunInput, seconds: number, result: ReturnType<typeof runAway>): AwayRunInput {
  const stocks: AwayRunInput['stocks'] = {};
  for (const [id, stock] of Object.entries(input.stocks) as [ResourceType, AwayStock][]) stocks[id] = { ...stock, amount: result.stocks[id]?.end ?? stock.amount };
  return {
    ...input,
    stocks,
    lines: input.lines.map((l) => ({ ...l, from: Math.max(0, l.from - seconds) })),
    maxFrom: Math.max(0, (input.maxFrom ?? 0) - seconds),
    tempo: input.tempo && { edges: input.tempo.edges.map((e) => e - seconds), at: (s) => input.tempo!.at(s + seconds) },
    influence: input.influence && { ...input.influence, amount: input.influence.amount - result.influenceSpent },
  };
}

describe('случайные базы', () => {
  const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1);

  /*
   * Допуск — на случай, когда двум заводам не хватает сразу двух общих входов: поделить их можно по-разному, и общий
   * расчёт (productionActivity.ts) выбирает не всегда одно и то же. Таких баз — единицы на сотни, и разница мала.
   */
  it('дважды по часу — то же, что раз по два', () => {
    const uneven: string[] = [];
    for (const seed of SEEDS) {
      const base = randomBase(seed);
      const whole = runAway(base);
      const first = runAway({ ...base, seconds: HOUR });
      const second = runAway({ ...after(base, HOUR, first), seconds: HOUR });
      let worst = 0;
      for (const id of Object.keys(whole.stocks) as ResourceType[]) {
        worst = Math.max(worst, Math.abs(second.stocks[id]!.end - whole.stocks[id]!.end) / (1 + whole.stocks[id]!.end));
      }
      if (worst > 1e-5) uneven.push(`${seed}: ${worst}`);
      expect(worst, String(seed)).toBeLessThan(0.1);
      expect(first.influenceSpent + second.influenceSpent).toBeCloseTo(whole.influenceSpent, 4);
    }
    expect(uneven.length, uneven.join('\n')).toBeLessThanOrEqual(3);
  });

  it('запас не уходит в минус, за вместимость не выходит, и отрезков немного', () => {
    let most = 0;
    for (const seed of SEEDS) {
      const base = randomBase(seed);
      const result = runAway(base);
      most = Math.max(most, result.segments);
      for (const id of Object.keys(result.stocks) as ResourceType[]) {
        const stock = base.stocks[id]!;
        expect(result.stocks[id]!.end, `${seed} ${id}`).toBeGreaterThanOrEqual(0);
        expect(result.stocks[id]!.end, `${seed} ${id}`).toBeLessThanOrEqual(Math.max(stock.laterMax ?? stock.max, stock.amount) * (1 + 1e-9));
      }
    }
    expect(most).toBeLessThan(200);
  });

  it('товара не больше, чем позволило сырьё', () => {
    for (const seed of SEEDS) {
      // Одна цепочка с узким сырьём среди случайного окружения: сталь делает только этот завод.
      const base = randomBase(seed);
      const lines: AwayLine[] = base.lines.map((l) => ({ ...l, outs: l.outs.filter((o) => o.resource !== 'jet_engine'), ins: l.ins.filter((o) => o.resource !== 'titanium') }));
      lines.push(factory({ titanium: 2, engine: 0.5 }, { jet_engine: 1 }), mine('titanium', 0.2));
      const stocks = { ...base.stocks, titanium: { amount: 300, max: 1e6 }, jet_engine: { amount: 0, max: 1e9 } };
      const result = runAway({ ...base, lines, stocks });
      const used = 300 + result.stocks.titanium!.made - result.stocks.titanium!.end;
      expect(result.stocks.jet_engine!.end, String(seed)).toBeLessThanOrEqual((used / 2) * (1 + 1e-6) + 1e-6);
      expect(result.stocks.titanium!.made).toBeLessThanOrEqual(0.2 * 7 * 2 * HOUR);
    }
  });
});

it('развитая база считается за доли секунды', () => {
  const ids = Array.from({ length: 80 }, (_, i) => `r${i}` as ResourceType);
  const lines: AwayLine[] = [line('station', { makes: 5000 })];
  ids.forEach((id, i) => {
    if (i < 15) lines.push(mine(id, 1 + i * 0.3, { building: `m${i}`, takes: 5 }));
    else lines.push(line(`f${i}`, { ins: [{ resource: ids[i - 7], rate: 0.5 }, { resource: ids[(i * 7) % i], rate: 0.3 }], outs: [{ resource: id, rate: 0.7 }], takes: 20 }));
    lines.push(line(`g${i}`, { ins: [{ resource: ids[(i * 3) % 80], rate: 0.2 }], outs: [{ resource: ids[(i * 5 + 1) % 80], rate: 0.2 }], takes: 3, from: i * 11 }));
  });
  const stocks = Object.fromEntries([...ids.map((id, i) => [id, { amount: 100 * (i % 9), max: 2000 + i * 100 }]), ['energy', { amount: 1000, max: 50000 }]]);
  const startedAt = performance.now();
  const result = runAway({ seconds: 12 * HOUR, efficiency: 0.75, lines, stocks });
  const ms = performance.now() - startedAt;
  console.log(`отлучка: ${lines.length} линий, ${result.segments} отрезков, ${ms.toFixed(0)} мс`);
  expect(ms).toBeLessThan(700);
});
