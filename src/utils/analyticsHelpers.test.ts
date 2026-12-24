import { describe, expect, it } from 'vitest';
import { ANALYTICS_CONFIG, type DataPoint } from '../core/gameTypes.analytics';
import { D } from '../core/math/format';
import { appendPoint, historyStats } from './analyticsHelpers';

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
