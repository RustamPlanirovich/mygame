/**
 * Анализ цепочек поверх графа с поля: цепочки, узкие места, вывод по узлу, связи.
 *
 * Главное — что анализ опирается на настоящие потоки: энергия не «идёт в руду и сталь»
 * (так прежняя версия читала цену постройки), а вывод по узлу не кричит «дефицит», когда
 * склад полон или не убывает.
 */

import { describe, expect, it } from 'vitest';
import { D } from '../core/math/format';
import type { Building } from '../core/gameTypes';
import { energyByBuilding } from '../core/systems/energyBalance';
import type { FieldInput, GraphNode, LiveInput } from '../core/systems/productionGraph';
import { detectBottlenecks } from './bottleneckDetector';
import {
  analyzeProductionChains,
  buildProductionGraph,
  findProductionChains,
  formatBalance,
  getChainStatus,
  getRelatedResources,
  nodeVerdict,
} from './productionChainHelpers';

function building(id: string, name: string, extra: Partial<Building> = {}): Building {
  return { id, name, description: '', baseCost: {}, costFactor: 1.15, production: {}, count: 1, ...extra } as Building;
}

const GENERATOR = building('generator', 'Генератор', { production: { energy: D(5) } });
const MINER = building('miner_mk1', 'Авто-Майнер v1', {
  baseCost: { energy: D(100) },
  production: { ore: D(0.6) },
  energyConsumption: D(1.8),
});
const CARBON = building('carbon_harvester_mk1', 'Сборщик Углерода v1', {
  production: { carbon: D(0.3) },
  energyConsumption: D(1.5),
});
const SMELTER = building('steel_smelter_mk1', 'Плавильня: Сталь', {
  baseCost: { energy: D(400), ore: D(120), carbon: D(60) },
  consumption: { energy: D(1.2), ore: D(0.8), carbon: D(0.4) },
  production: { steel: D(0.4) },
});

function field(over: Partial<FieldInput> = {}): FieldInput {
  return {
    tiles: { '0,0': 'generator', '1,0': 'miner_mk1', '2,0': 'carbon_harvester_mk1', '3,0': 'steel_smelter_mk1' },
    buildings: [GENERATOR, MINER, CARBON, SMELTER],
    deposits: { '1,0': 'ore', '2,0': 'carbon' },
    ...over,
  };
}

function live(over: Partial<LiveInput> = {}): LiveInput {
  return {
    resources: {},
    energyProduction: D(5),
    energyConsumption: D(4.5),
    energyDemonRent: D(0),
    energyOther: D(0),
    energyRows: energyByBuilding(field().tiles, { '0,0': 5, '1,0': -1.8, '2,0': -1.5, '3,0': -1.2 }, field().buildings),
    ...over,
  };
}

describe('цепочки по зданиям на поле', () => {
  it('руда и углерод → сталь; энергия в цепочки не входит', () => {
    const chains = findProductionChains(buildProductionGraph(field()));
    const pairs = chains.map((c) => `${c.startResource}>${c.endResource}`).sort();
    expect(pairs).toEqual(['carbon>steel', 'ore>steel']);
    expect(chains.every((c) => c.nodes.every((n) => n.resource !== 'energy'))).toBe(true);
  });

  it('без перерабатывающего здания цепочек нет', () => {
    const g = buildProductionGraph(field({ tiles: { '0,0': 'generator', '1,0': 'miner_mk1' } }));
    expect(findProductionChains(g)).toEqual([]);
  });

  it('узкое место — ресурс с покрытием ниже 80%, и энергия тоже в него попадает', () => {
    // Энергии 5 при нужде 4.5 + 3 аренды → 67%; углерода 0.3 из 0.4 и руды 0.6 из 0.8 → 75%.
    const g = buildProductionGraph(field(), live({ energyDemonRent: D(3) }));
    const analysis = analyzeProductionChains(g);
    expect(analysis.bottlenecks).toEqual(['energy', 'carbon', 'ore']);
    expect(analysis.chains.find((c) => c.startResource === 'ore')!.bottleneck).toBe('ore');
    expect(analysis.suggestions.some((s) => s.text.startsWith('Руда'))).toBe(true);
  });
});

describe('связи ресурсов', () => {
  it('у энергии «куда идёт» пуст — она уходит в здания, а не в руду и сталь', () => {
    const g = buildProductionGraph(field(), live());
    expect(getRelatedResources('energy', g).outputs).toEqual([]);
    expect(g.get('energy')!.consumers.map((c) => c.label)).toContain('Авто-Майнер v1');
  });

  it('сталь делается из руды и углерода, руда идёт в сталь; энергия не материал', () => {
    const g = buildProductionGraph(field(), live());
    expect(getRelatedResources('steel', g).inputs.sort()).toEqual(['carbon', 'ore']);
    expect(getRelatedResources('ore', g).outputs).toEqual(['steel']);
  });
});

describe('вывод по узлу', () => {
  const withStock = (node: GraphNode, amount: number, max: number, actual: number): GraphNode => ({
    ...node,
    stock: { amount: D(amount), max: D(max), actual: D(actual) },
  });

  it('полный накопитель и плюс — никакого «дефицита»', () => {
    const g = buildProductionGraph(field(), live({ resources: { energy: { amount: D(1000), max: D(1000), production: D(0) } } }));
    const verdict = nodeVerdict(g.get('energy')!);
    expect(verdict.tone).not.toBe('bad');
    expect(verdict.text).not.toMatch(/Дефицит/);
  });

  it('минус по расчёту при нетающем складе — простой потребителей, а не дефицит', () => {
    const ore = buildProductionGraph(field()).get('ore')!; // 0.6 против 0.8
    expect(nodeVerdict(withStock(ore, 50, 500, 0)).tone).toBe('warn');
    expect(nodeVerdict(withStock(ore, 50, 500, -0.2)).text).toMatch(/хватит на 4м 10с/);
    expect(nodeVerdict(withStock(ore, 0, 500, 0)).tone).toBe('bad');
  });
});

describe('formatBalance', () => {
  it('знак и единица всегда рядом с числом', () => {
    expect(formatBalance(D(1.5))).toBe('+1.50/с');
    expect(formatBalance(D(-12))).toBe('−12.0/с');
    expect(formatBalance(D(0))).toBe('+0.00/с');
  });
});

describe('подсказки', () => {
  it('здания вне энергосети — одной подсказкой, без повторов по ресурсам', () => {
    const gen = { ...GENERATOR, powerGridRadius: 1 };
    const g = buildProductionGraph(
      field({
        buildings: [gen, MINER, CARBON, SMELTER],
        tiles: { '0,0': 'generator', '6,0': 'steel_smelter_mk1', '7,0': 'miner_mk1' },
        deposits: { '7,0': 'ore' },
        width: 10,
        height: 10,
      }),
    );
    const hints = analyzeProductionChains(g).suggestions.filter((s) => s.text.includes('энергосети'));
    expect(hints).toHaveLength(1);
    // Плавильня числится в узлах руды, углерода и стали — в тексте она одна.
    expect(hints[0].text.match(/Плавильня: Сталь ×1/g)).toHaveLength(1);
    expect(hints[0].text).toContain('Авто-Майнер v1 ×1');
  });
});

describe('полный побочный продукт и худшее звено (bigplan 71)', () => {
  const REFINERY = building('refinery', 'Нефтезавод', {
    consumption: { oil: D(0.5) },
    production: { gasoline: D(0.4), plastic: D(0.2) },
  });
  const PUMP = building('pump', 'Вышка', { production: { oil: D(1) } });
  const resources = {
    gasoline: { amount: D(500), max: D(500), production: D(0) },
    plastic: { amount: D(172), max: D(500), production: D(0) },
  };
  const graph = buildProductionGraph(
    { tiles: { '0,0': 'pump', '1,0': 'refinery' }, buildings: [PUMP, REFINERY] },
    live({ resources, energyRows: [] }),
  );

  it('у пластика сказано, что завод стоит, у бензина — что именно он держит', () => {
    expect(nodeVerdict(graph.get('plastic')!).text).toContain('«Нефтезавод» простаивает: полон склад «Бензин»');
    const texts = analyzeProductionChains(graph).suggestions.map((s) => s.text);
    const gasoline = texts.find((t) => t.startsWith('Склад «Бензин» полон'))!;
    expect(gasoline).toContain('Пластик');
    expect(texts.join(' ')).not.toContain('излишек');
  });

  // Советовали «продайте» и отходы, и бензин в первой главе, где рынка ещё нет (bigplan 73).
  it('продать советуют, только когда это можно сделать', () => {
    const adviceFor = (sellable: boolean) => {
      const node = { ...graph.get('gasoline')!, sellable };
      const suggestions = analyzeProductionChains(new Map([...graph, ['gasoline', node]])).suggestions;
      return suggestions.find((s) => s.text.startsWith('Склад «Бензин» полон'))!.text;
    };
    expect(adviceFor(true)).toContain('Продайте его на «Рынке» во вкладке «Спот»');
    expect(adviceFor(false)).not.toMatch(/родайте/);
    expect(adviceFor(false)).toContain('расширьте склад');
  });

  it('цепочку с пустым звеном не хвалят, и соседнюю с тем же продуктом — тоже', () => {
    // Плавильне нужны руда и углерод; углерода нет вовсе.
    const starving = buildProductionGraph(field({ tiles: { '0,0': 'generator', '1,0': 'miner_mk1', '3,0': 'steel_smelter_mk1' } }));
    const chains = findProductionChains(starving);
    expect(chains.map((c) => c.startResource).sort()).toEqual(['carbon', 'ore']);
    for (const chain of chains) {
      expect(chain.bottleneck).toBe('carbon');
      expect(getChainStatus(chain).label).toBe('Плохо');
    }
  });
});

/*
 * bigplan 73: заводу без хрома «Цепочки» обещали полный выпуск, а всё, что делают из его сплава,
 * краснело узкими местами вслед за хромом.
 */
describe('завод без сырья', () => {
  const ALLOY = building('alloy', 'Завод сплава', { consumption: { chrome: D(1) }, production: { chrome_alloy: D(1) } });
  const USER = building('user', 'Потребитель сплава', { consumption: { chrome_alloy: D(1) }, production: { titanium: D(1) } });
  const at = (chrome: number, makesChrome = 0) => buildProductionGraph(
    { tiles: { '0,0': 'alloy', '1,0': 'user', ...(makesChrome ? { '2,0': 'pit' } : {}) }, buildings: [ALLOY, USER, building('pit', 'Карьер', { production: { chrome: D(makesChrome) } })] },
    live({ energyRows: [], resources: Object.fromEntries(['chrome', 'chrome_alloy', 'titanium'].map((r) => [r, { amount: D(r === 'chrome' ? chrome : 0), max: D(500), production: D(0) }])) }),
  );

  it('обещает ноль и говорит, чего нет; привезли сырьё — снова паспорт', () => {
    const verdict = nodeVerdict(at(0).get('chrome_alloy')!);
    expect(verdict).toMatchObject({ tone: 'bad', text: expect.stringContaining('«Завод сплава» простаивает: нет «Хром»') });
    expect(at(0).get('titanium')).toMatchObject({ efficiency: 0 });
    expect(at(100).get('chrome_alloy')!.production.toNumber()).toBe(1);
  });

  it('сырья на половину — половина выпуска, и доля названа', () => {
    const alloy = at(0, 0.5).get('chrome_alloy')!;
    expect(alloy.production.toNumber()).toBeCloseTo(0.5);
    expect(nodeVerdict(alloy)).toMatchObject({ tone: 'warn', text: expect.stringContaining('работает на 50%: не хватает «Хром»') });
  });

  it('узкое место — хром, а не всё, что из-за него встало', () => {
    expect(analyzeProductionChains(at(0)).bottlenecks).toEqual(['chrome']);
    expect(detectBottlenecks(at(0)).map((b) => b.resource)).toEqual(['chrome']);
    for (const chain of findProductionChains(at(0))) expect(chain).toMatchObject({ bottleneck: 'chrome', efficiency: 0 });
  });
});
