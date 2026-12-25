/**
 * Расчёты аналитики: точки истории и сводка по ним. Чистые функции без стора.
 */

import Decimal from 'break_eternity.js';
import {
  ANALYTICS_CONFIG,
  TIME_RANGE_HOURS,
  type DataPoint,
  type TimeRange,
} from '../core/gameTypes.analytics';
import type { ResourceType } from '../core/gameTypes';
import { D, formatRate } from '../core/math/format';
import type { ProductionGraph } from '../core/systems/productionGraph';

const HOUR_MS = 60 * 60 * 1000;

// ============================================================================
// История
// ============================================================================

/** Дописать точку; старше суток — не хранится. */
export function appendPoint(points: readonly DataPoint[], value: Decimal, now: number): DataPoint[] {
  return [...points, { timestamp: now, value: value.toString() }].slice(-ANALYTICS_CONFIG.MAX_DATA_POINTS);
}

/**
 * Мощность ресурса сейчас — одна формула на точку истории и на «Сейчас» под графиком: подпись брала последнюю
 * точку, а они пишутся раз в пять минут, и рядом с «Цепочками» стояло число впятеро меньше (bigplan 77).
 * Мощность, а не выпуск: иначе график повторял бы каждую заминку с сырьём.
 */
export function capacityNow(graph: ProductionGraph, resource: ResourceType, energyEfficiency: number): Decimal {
  // Энергия в графе уже фактическая; остальным нехватка энергии режет выпуск на общую долю.
  return (graph.get(resource)?.capacity ?? D(0)).mul(resource === 'energy' ? 1 : energyEfficiency);
}

export function filterByTimeRange(points: readonly DataPoint[], range: TimeRange, now: number = Date.now()): DataPoint[] {
  const start = now - TIME_RANGE_HOURS[range] * HOUR_MS;
  return points.filter((p) => p.timestamp >= start);
}

/** Меньше десяти минут истории — это одна-две покупки, а не «сколько приносит база». */
const CHANGE_MIN_MS = 10 * 60 * 1000;

/**
 * На сколько касса выросла за последний час (bigplan 77). «Выпуск ₡/с» в шапке принимали за заработок, а сколько денег
 * прибавилось на самом деле, не говорил ни один экран. Истории меньше часа — за сколько есть.
 */
export function cashChange(points: readonly DataPoint[], cash: Decimal, now: number = Date.now()): { delta: Decimal; period: string } | null {
  // Точки идут раз в пять минут: ровно час назад её почти никогда нет, берём ближайшую внутри него.
  const from = points.find((p) => p.timestamp >= now - HOUR_MS - 60_000 && p.timestamp <= now - CHANGE_MIN_MS);
  if (!from) return null;
  const minutes = Math.round((now - from.timestamp) / 60_000);
  return { delta: cash.sub(from.value), period: minutes >= 55 ? 'час' : `${minutes} мин` };
}

export interface HistoryStats {
  avg: Decimal;
  peak: Decimal;
  /** Последний час против предыдущего, %; null — сравнивать не с чем. */
  trendPercent: number | null;
}

function average(points: readonly DataPoint[]): Decimal {
  return points.reduce((sum, p) => sum.add(p.value), D(0)).div(Math.max(1, points.length));
}

/** Сводка по точкам. Тренд берётся по ВСЕЙ истории: за период «1 час» прошлого часа в выборке нет. */
export function historyStats(all: readonly DataPoint[], range: TimeRange, now: number = Date.now()): HistoryStats | null {
  const shown = filterByTimeRange(all, range, now);
  if (shown.length === 0) return null;
  const lastHour = all.filter((p) => p.timestamp >= now - HOUR_MS);
  const prevHour = all.filter((p) => p.timestamp >= now - 2 * HOUR_MS && p.timestamp < now - HOUR_MS);
  const before = average(prevHour);
  return {
    avg: average(shown),
    peak: shown.reduce((max, p) => Decimal.max(max, p.value), D(0)),
    trendPercent:
      lastHour.length > 0 && prevHour.length > 0 && before.gt(0)
        ? average(lastHour).sub(before).div(before).mul(100).toNumber()
        : null,
  };
}

// ============================================================================
// Данные для диаграмм
// ============================================================================

/**
 * Преобразует DataPoint[] в формат для recharts
 */
export function toRechartsData(
  points: DataPoint[],
  valueFormatter?: (value: Decimal) => string
): Array<{ time: number; timeLabel: string; value: number; displayValue: string }> {
  return points.map(point => {
    const value = D(point.value);
    return {
      time: point.timestamp,
      timeLabel: formatTimeLabel(point.timestamp),
      value: value.toNumber(),
      displayValue: valueFormatter 
        ? valueFormatter(value) 
        : formatRate(value),
    };
  });
}

/**
 * Форматирует timestamp для отображения на графике
 */
export function formatTimeLabel(timestamp: number): string {
  const date = new Date(timestamp);
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
}
