import { describe, expect, it } from 'vitest';
import type { ResourceType } from '../core/gameTypes';
import { ANALYTICS_CONFIG, type DataPoint } from '../core/gameTypes.analytics';
import { D } from '../core/math/format';
import type { GraphNode } from '../core/systems/productionGraph';
import { appendPoint, createEnergyConsumptionData, historyStats, scoreBase } from './analyticsHelpers';

const sum = (data: Array<{ value: unknown }>) => data.reduce((acc, item) => acc + Number(item.value), 0);

describe('круг «Потребление энергии» (аудит 12.2026, п. 56)', () => {
  it('в сумме даёт весь расход из шапки: бой и аренда — отдельной долей', () => {
    const data = createEnergyConsumptionData([{ name: 'Шахта', demand: 5 }, { name: 'Ферма', demand: 40 }, { name: 'Панель', demand: 0 }], 60);
    expect(data.map((item) => item.label)).toEqual(['Ферма', 'Шахта', 'Остальное']);
    expect(sum(data)).toBeCloseTo(60, 9);
  });

  it('мелкие потребители сворачиваются, а не пропадают из суммы', () => {
    const rows = Array.from({ length: 15 }, (_, i) => ({ name: `Здание ${i}`, demand: i + 1 }));
    const data = createEnergyConsumptionData(rows, 120);
    expect(data).toHaveLength(10);
    expect(sum(data)).toBeCloseTo(120, 9);
  });

  it('погрешность сложения отдельной строкой не показывается', () => {
    expect(createEnergyConsumptionData([{ name: 'Шахта', demand: 5 }], 5 + 1e-9)).toHaveLength(1);
    expect(createEnergyConsumptionData([], 0)).toEqual([]);
  });
});

const MIN = 60_000;
const at = (minutesAgo: number, value: number): DataPoint => ({ timestamp: NOW - minutesAgo * MIN, value: String(value) });
const NOW = 1_800_000_000_000;

describe('история производства', () => {
  it('хранит не больше суток точек', () => {
    let points: DataPoint[] = [];
    for (let i = 0; i < ANALYTICS_CONFIG.MAX_DATA_POINTS + 5; i++) points = appendPoint(points, D(i), NOW + i);
    expect(points).toHaveLength(ANALYTICS_CONFIG.MAX_DATA_POINTS);
    expect(points[0].value).toBe('5');
  });

  it('сводка — за выбранный период, а тренд — час против часа при любом периоде', () => {
    const points = [at(300, 100), at(90, 10), at(30, 20), at(10, 20)];
    const hour = historyStats(points, '1h', NOW)!;
    expect(hour.peak.toNumber()).toBe(20);
    expect(hour.avg.toNumber()).toBe(20);
    expect(hour.trendPercent).toBe(100);
    expect(historyStats(points, '6h', NOW)!.peak.toNumber()).toBe(100);
  });

  it('точек нет — сводки нет; прошлого часа нет — нет и тренда', () => {
    expect(historyStats([], '24h', NOW)).toBeNull();
    expect(historyStats([at(300, 1)], '1h', NOW)).toBeNull();
    expect(historyStats([at(5, 1)], '24h', NOW)!.trendPercent).toBeNull();
  });
});

describe('оценка базы (аудит 12.2026, п. 168)', () => {
  const node = (resource: ResourceType, production: number, fill: number): GraphNode => ({
    resource, production: D(production), capacity: D(production), consumption: D(0), balance: D(production), producers: [], consumers: [],
    efficiency: 1, unpowered: [], stock: { amount: D(fill * 100), max: D(100), actual: D(0) },
  });
  const energy = { production: D(12), consumption: D(10) };

  it('пустая база не «Отлично»: оценивать нечего', () => {
    expect(scoreBase(new Map(), energy, [])).toBeNull();
  });

  it('полупустые склады без потерь — полная оценка', () => {
    expect(scoreBase(new Map([['ore', node('ore', 1, 0.1)]]), energy, [])!.total).toBeCloseTo(100, 9);
  });

  it('полный склад при растущем выпуске снижает оценку, полный накопитель энергии — нет', () => {
    const graph = new Map([['ore', node('ore', 1, 1)], ['steel', node('steel', 1, 0.5)], ['energy', node('energy', 9, 1)]] as const);
    expect(scoreBase(graph, energy, [])!.storage).toBe(50);
  });

  it('нехватка энергии видна в оценке', () => {
    const graph = new Map([['ore', node('ore', 1, 0)]] as const);
    expect(scoreBase(graph, { production: D(5), consumption: D(10) }, [])!.energy).toBe(40);
  });
});
