import { describe, expect, it } from 'vitest';
import { ANALYTICS_CONFIG, type DataPoint } from '../core/gameTypes.analytics';
import { D } from '../core/math/format';
import { appendPoint, cashChange, historyStats } from './analyticsHelpers';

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

describe('касса за час (bigplan 77)', () => {
  const gained = (points: DataPoint[], cash: number) => {
    const change = cashChange(points, D(cash), NOW);
    return change && { delta: change.delta.toNumber(), period: change.period };
  };

  it('считает от точки часовой давности, а не от самой старой', () => {
    expect(gained([at(300, 1), at(59, 1000), at(30, 5000)], 4000)).toEqual({ delta: 3000, period: 'час' });
  });

  it('истории меньше часа — говорит, за сколько минут', () => {
    expect(gained([at(25, 1000), at(5, 1500)], 900)).toEqual({ delta: -100, period: '25 мин' });
  });

  it('истории почти нет или вся она вчерашняя — молчит', () => {
    expect(gained([], 1000)).toBeNull();
    expect(gained([at(5, 1000)], 1000)).toBeNull();
    expect(gained([at(600, 1000)], 1000)).toBeNull();
  });
});
