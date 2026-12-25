/**
 * «Что мешает»: одна строка на причину, главная не повторяется, у строки есть дорога (bigplan 73).
 */
import { describe, expect, it } from 'vitest';
import type { ResourceType } from '../core/gameTypes';
import { D } from '../core/math/format';
import type { FlowSource, GraphNode, ProductionGraph } from '../core/systems/productionGraph';
import type { ProductionHold } from '../core/systems/productionHold';
import { analyzeProductionChains } from './productionChainHelpers';
import { productionObstacles } from './productionObstacles';

const flow = (key: string, tiles: number, rate: number): FlowSource => ({ key, label: key, tiles, rate: D(rate) });
const node = (resource: ResourceType, makes: number, eats: number, over: Partial<GraphNode> = {}): GraphNode => ({
  resource, production: D(makes), capacity: D(makes), consumption: D(eats), balance: D(makes - eats),
  producers: makes ? [flow(`maker_${resource}`, 2, makes)] : [], consumers: eats ? [flow('eater', 1, eats)] : [],
  efficiency: eats ? Math.min(1, makes / eats) : 1, unpowered: [],
  stock: { amount: D(0), max: D(500), actual: D(0) }, ...over,
});
const full = (resource: ResourceType, over: Partial<GraphNode> = {}) =>
  node(resource, 1, 0, { stock: { amount: D(500), max: D(500), actual: D(0) }, sellable: true, ...over });
const graphOf = (...nodes: GraphNode[]): ProductionGraph => new Map(nodes.map((n) => [n.resource, n]));
const hold = (kind: ProductionHold['kind'], resource?: ResourceType): ProductionHold => ({ kind, resource, lossPerSec: 5, label: '', advice: '' });
const keys = (graph: ProductionGraph, main: ProductionHold | null = null) => productionObstacles(graph, main).map((o) => o.key);

const broken = graphOf(
  node('energy', 5, 9), node('chrome', 0, 2, { supplyPlace: { kind: 'spot' } }), node('ore', 1, 4), full('steel'), full('ice'),
);

describe('что мешает', () => {
  it('десять полных складов — одна строка, а не десять', () => {
    const many = (['steel', 'ice', 'oil', 'sand', 'copper'] as const).map((r) => full(r));
    const rows = productionObstacles(graphOf(...many), null);
    expect(rows).toHaveLength(1);
    expect(rows[0].text).toContain('и ещё 2');
    expect(rows[0].go).toMatchObject({ target: { to: 'warehouse' } });
  });

  it('главная причина стоит отдельно и здесь не повторяется', () => {
    expect(keys(broken).sort()).toEqual(['energy', 'resource_chrome', 'resource_ore', 'storage']);
    expect(keys(broken, hold('storage'))).not.toContain('storage');
    expect(keys(broken, hold('energy'))).not.toContain('energy');
    expect(keys(broken, hold('resource', 'chrome')).sort()).toEqual(['energy', 'resource_ore', 'storage']);
    // Экология — причина не из этого списка: он остаётся целым.
    expect(keys(broken, hold('ecology'))).toHaveLength(4);
  });

  it('кнопка ведёт к зданию, которое делает ресурс, а если такого нет — туда, где его взять', () => {
    const go = (key: string) => productionObstacles(broken, null).find((o) => o.key === key)!.go;
    expect(go('resource_ore')).toMatchObject({ target: { to: 'building', buildingId: 'maker_ore' } });
    // На «Рынок» — сразу к этому товару (bigplan 77).
    expect(go('resource_chrome')).toEqual({ label: 'Купить', target: { to: 'market', tab: 'spot', good: 'chrome' } });
    // Завод держит чужой полный склад: второй такой же встанет рядом с ним.
    const held = node('plastic', 0, 3, { producers: [flow('refinery', 1, 0)], held: [{ key: 'refinery', label: 'Нефтезавод', tiles: 1, by: 'gasoline', share: 0 }] });
    expect(productionObstacles(graphOf(held), null)[0].go).toMatchObject({ target: { to: 'warehouse' } });
  });

  it('жилы нет — одна строка, а не перечень всех путей; идти некуда — весь совет (bigplan 77)', () => {
    const supply = 'Жилы «Хром» на этой планете нет. Купите на «Рынке», или дождитесь Торговца, или смените планету.';
    const chrome = (over: Partial<GraphNode>) =>
      productionObstacles(graphOf(node('chrome', 0, 2, { supply, supplyShort: 'на этой планете жил нет', ...over })), null)[0].text;
    expect(chrome({ supplyPlace: { kind: 'spot' } })).toBe('Хром: на этой планете жил нет.');
    expect(chrome({})).toContain('дождитесь Торговца');
  });

  it('склад полон, и производители из-за этого стоят — это избыток, а не нехватка', () => {
    // Выпуск простоя вычтен, расход остался: по расчёту минус, а ресурса — полный склад.
    const ore = node('ore', 0, 4, {
      producers: [flow('miner', 3, 0)], held: [{ key: 'miner', label: 'Шахта', tiles: 3, by: 'ore', share: 0 }],
      stock: { amount: D(500), max: D(500), actual: D(0) },
    });
    expect(keys(graphOf(ore))).toEqual(['storage']);
    expect(analyzeProductionChains(graphOf(ore)).efficiency).toBe(1);
  });

  it('полный накопитель и сытая база — не помеха', () => {
    expect(keys(graphOf(full('energy'), node('ore', 5, 4, { stock: { amount: D(20), max: D(500), actual: D(1) } })))).toEqual([]);
  });
});
