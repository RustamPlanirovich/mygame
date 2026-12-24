import { describe, expect, it } from 'vitest';
import type Decimal from 'break_eternity.js';
import { RESOURCE_LABEL } from '../core/constants/labels';
import type { ResourceType } from '../core/gameTypes';
import { D } from '../core/math/format';
import type { FlowSource, GraphNode, ProductionGraph } from '../core/systems/productionGraph';
import { bottleneckAdvice, calculateBottleneckPenalty, detectBottlenecks, noBottleneckText } from './bottleneckDetector';

const flow = (label: string, tiles: number, rate: number): FlowSource => ({ key: label, label, tiles, rate: D(rate) });

interface NodeInput {
  makes?: FlowSource[];
  eats?: FlowSource[];
  amount?: number;
  /** Как меняется склад на деле, в секунду. */
  actual?: number;
  unpowered?: GraphNode['unpowered'];
}

const sum = (rows: FlowSource[]): Decimal => rows.reduce((acc, r) => acc.add(r.rate), D(0));

function node(resource: ResourceType, { makes = [], eats = [], amount = 0, actual = 0, unpowered = [] }: NodeInput): GraphNode {
  const production = sum(makes);
  const consumption = sum(eats);
  return {
    resource, production, capacity: production, consumption, balance: production.sub(consumption), producers: makes, consumers: eats,
    efficiency: consumption.gt(0) ? Math.min(1, production.div(consumption).toNumber()) : 1,
    stock: { amount: D(amount), max: D(1e6), actual: D(actual) },
    unpowered,
  };
}

const graphOf = (...nodes: GraphNode[]): ProductionGraph => new Map(nodes.map((n) => [n.resource, n]));

const MINER = flow('Шахта', 2, 2);
const SMELTER = flow('Плавильня', 1, 5);

describe('узкие места (аудит 12.2026, п. 168)', () => {
  it('дефицит по расчёту, но склад растёт — не узкое место', () => {
    const ore = { makes: [MINER], eats: [SMELTER], amount: 1000 };
    expect(detectBottlenecks(graphOf(node('ore', { ...ore, actual: 3 })))).toEqual([]);
    expect(detectBottlenecks(graphOf(node('ore', { ...ore, actual: -3 })))).toHaveLength(1);
  });

  it('пустой склад без дефицита — тоже не узкое место: выпуск уходит в дело', () => {
    expect(detectBottlenecks(graphOf(node('ore', { makes: [flow('Шахта', 5, 5)], eats: [SMELTER] })))).toEqual([]);
  });

  it.each([
    [0, 'critical', null],
    [600, 'high', 200],
    [3000, 'medium', 1000],
    [30_000, 'low', 10_000],
  ] as const)('запас %s при убыли 3/с — «%s»', (amount, severity, runway) => {
    const [found] = detectBottlenecks(graphOf(node('ore', { makes: [MINER], eats: [SMELTER], amount, actual: -3 })));
    expect(found.severity).toBe(severity);
    expect(found.timeToDepletion).toBe(runway);
    expect(found.deficit.toNumber()).toBe(3);
  });

  it('дрожь у нуля не мигает: остаток меньше секунды расхода — это пусто', () => {
    const graph = (actual: number) => graphOf(node('ore', { makes: [MINER], eats: [SMELTER], amount: 0.4, actual }));
    expect(detectBottlenecks(graph(0.2))[0].severity).toBe('critical');
    expect(detectBottlenecks(graph(-0.2))[0].severity).toBe('critical');
  });

  it('худшее первым, энергии в списке нет', () => {
    const found = detectBottlenecks(graphOf(
      node('energy', { eats: [flow('Шахта', 1, 9)] }),
      node('ore', { makes: [MINER], eats: [SMELTER], amount: 30_000, actual: -3 }),
      node('carbon', { eats: [SMELTER] }),
    ));
    expect(found.map((b) => b.resource)).toEqual(['carbon', 'ore']);
    expect(calculateBottleneckPenalty(found)).toBe(17);
  });

  it('совет называет, сколько зданий добавить: по ставке ОДНОГО, а не всех', () => {
    // Две шахты дают 2/с, не хватает 3/с — нужны ещё три.
    expect(bottleneckAdvice(node('ore', { makes: [MINER], eats: [SMELTER] }), D(3))).toContain('ещё 3 × «Шахта»');
  });

  it('производителя держит полный склад другого продукта — строить ещё один незачем (bigplan 71)', () => {
    const held = { ...node('plastic', { makes: [flow('Нефтезавод', 1, 0)], eats: [SMELTER] }) };
    held.held = [{ key: 'Нефтезавод', label: 'Нефтезавод', tiles: 1, by: 'gasoline', share: 0 }];
    const text = bottleneckAdvice(held, D(5));
    expect(text).toContain('«Нефтезавод»');
    expect(text).toContain(`полон склад «${RESOURCE_LABEL.gasoline}»`);
    expect(text).not.toContain('больше зданий');
  });

  it('никто не производит — совет берёт выполнимый путь, а не «постройте здание» (bigplan 71)', () => {
    const titanium = { ...node('titanium', { eats: [SMELTER] }), supply: 'Жилы «Титан» на этой планете нет.' };
    const text = bottleneckAdvice(titanium, D(5));
    expect(text).toContain('Жилы «Титан» на этой планете нет.');
    expect(text).not.toContain('Постройте здание');
  });

  it('производителя нет, но он стоит вне энергосети — совет говорит и об этом', () => {
    const text = bottleneckAdvice(node('ore', { eats: [SMELTER], unpowered: [{ key: 'm', label: 'Шахта', tiles: 4 }] }), D(5));
    expect(text).toContain('никто не производит');
    expect(text).toContain('Шахта ×4');
  });

  it.each(Object.keys(RESOURCE_LABEL) as ResourceType[])('совет называет «%s» по-русски', (resource) => {
    for (const makes of [[], [MINER]]) {
      expect(bottleneckAdvice(node(resource, { makes, eats: [SMELTER] }), D(1))).toContain(`«${RESOURCE_LABEL[resource]}»`);
    }
  });
});

describe('когда сырья хватает (bigplan 71)', () => {
  const fed = node('ore', { makes: [flow('Шахта', 5, 5)], eats: [SMELTER], amount: 100 });

  it('«узких мест нет» — только если и энергия в порядке, и склады не полны', () => {
    expect(noBottleneckText(graphOf(fed))).toBe('Узких мест нет.');
  });

  it('нехватку энергии называет', () => {
    const energy = node('energy', { makes: [flow('Генератор', 1, 5)], eats: [flow('Шахта', 5, 9)] });
    expect(noBottleneckText(graphOf(fed, energy))).toBe('Держит энергия: не хватает 4.00/с.');
  });

  it('полный склад называет, полный накопитель — нет', () => {
    const steel = { ...node('steel', { makes: [SMELTER], amount: 1e6 }) };
    const energy = node('energy', { makes: [flow('Генератор', 1, 5)], amount: 1e6 });
    expect(noBottleneckText(graphOf(fed, steel, energy))).toBe('Сырья хватает, но склад полон: Сталь.');
  });
});
