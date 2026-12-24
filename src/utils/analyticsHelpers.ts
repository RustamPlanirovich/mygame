/**
 * Расчёты аналитики: точки истории, оценка базы, данные для диаграмм. Чистые функции без стора.
 */

import Decimal from 'break_eternity.js';
import { resourceLabel } from '../core/i18n/label';
import type { ResourceType, ResourceState } from '../core/gameTypes';
import {
  ANALYTICS_CONFIG,
  TIME_RANGE_HOURS,
  type Bottleneck,
  type DataPoint,
  type LabeledDataPoint,
  type TimeRange,
} from '../core/gameTypes.analytics';
import { D, formatRate } from '../core/math/format';
import type { EnergyRow } from '../core/systems/energyBalance';
import { isOverflowing, type ProductionGraph } from '../core/systems/productionGraph';
import { CHART_COLOR, UI_COLOR, cssColor } from '../core/tuning/colorParams';
import { calculateBottleneckPenalty } from './bottleneckDetector';

const HOUR_MS = 60 * 60 * 1000;

// ============================================================================
// История
// ============================================================================

/** Дописать точку; старше суток — не хранится. */
export function appendPoint(points: readonly DataPoint[], value: Decimal, now: number): DataPoint[] {
  return [...points, { timestamp: now, value: value.toString() }].slice(-ANALYTICS_CONFIG.MAX_DATA_POINTS);
}

export function filterByTimeRange(points: readonly DataPoint[], range: TimeRange, now: number = Date.now()): DataPoint[] {
  const start = now - TIME_RANGE_HOURS[range] * HOUR_MS;
  return points.filter((p) => p.timestamp >= start);
}

export interface HistoryStats {
  avg: Decimal;
  peak: Decimal;
  last: Decimal;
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
    last: D(shown[shown.length - 1].value),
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

/*
 * ПАЛИТРЫ РАСПРЕДЕЛЕНИЙ — ССЫЛКИ НА ПАРАМЕТРЫ, А НЕ HEX. Цвета правит администратор (серии
 * графиков и шкалы интерфейса, core/tuning/colorParams.ts). Строка `var(--c-…)` перекрашивается
 * в уже построенной диаграмме, как только themeTuning.ts сменит переменную; hex застрял бы в
 * данных до следующего пересчёта. Порядок — прежний, по значениям он совпадает с тем, что
 * стояло здесь литералами.
 */
const SERIES = CHART_COLOR.series;
export const RESOURCE_DISTRIBUTION_COLORS: readonly string[] = [
  SERIES[0], SERIES[1], SERIES[2], SERIES[3], SERIES[4],
  SERIES[8], SERIES[6], SERIES[7], UI_COLOR.amber[500], SERIES[9],
].map((param) => cssColor(param));

// Энергия — от «горячего» к «холодному»: крупнейший потребитель красный.
export const ENERGY_CONSUMPTION_COLORS: readonly string[] = [
  SERIES[3], UI_COLOR.amber[500], SERIES[2], SERIES[5], SERIES[7],
  SERIES[0], SERIES[8], SERIES[1], SERIES[4], SERIES[6],
].map((param) => cssColor(param));

/**
 * Создаёт данные о распределении ресурсов для pie chart
 */
export function createResourceDistributionData(
  resources: Record<ResourceType, ResourceState>,
  topN: number = 10
): LabeledDataPoint[] {
  const entries = Object.entries(resources)
    .map(([key, state]) => ({
      label: key,
      value: state?.amount ? D(state.amount) : D(0),
    }))
    .filter(e => e.value && e.value.gt(0))
    .sort((a, b) => b.value.cmp(a.value))
    .slice(0, topN);
  
  // Цвета — ссылки на CSS-переменные параметров (см. шапку RESOURCE_DISTRIBUTION_COLORS).
  const colors = RESOURCE_DISTRIBUTION_COLORS;
  
  return entries.map((e, i) => ({
    // label — это подпись для диаграммы, а не id: раньше сюда уходил ключ ресурса
    // («integrated_circuit»), и легенда была на английском.
    label: resourceLabel(e.label),
    value: e.value.toString(),
    color: colors[i % colors.length],
  }));
}

/** Сколько потребителей показывает круг поимённо; прочие — одной долей. */
const ENERGY_CONSUMPTION_ROWS = 9;

/**
 * Кто сколько энергии берёт прямо сейчас. Числа — из энергобаланса тика, те же, что в шапке:
 * раньше круг складывал паспорт × число зданий и при расходе 112/с писал «161» (аудит 12.2026,
 * п. 56). `total` — весь расход: разница с перечисленным (бой, аренда подпрограмм, мелкие
 * потребители) идёт отдельной долей, чтобы число в середине круга сходилось с шапкой.
 */
export function createEnergyConsumptionData(
  rows: readonly Pick<EnergyRow, 'name' | 'demand'>[],
  total: number,
): LabeledDataPoint[] {
  const named = rows
    .filter((row) => row.demand > 0)
    .sort((a, b) => b.demand - a.demand)
    .slice(0, ENERGY_CONSUMPTION_ROWS);
  const rest = total - named.reduce((sum, row) => sum + row.demand, 0);
  const entries = named.map((row) => ({ label: row.name, value: row.demand }));
  if (rest > total * 1e-3) entries.push({ label: 'Остальное', value: rest });
  return entries.map(({ label, value }, i) => ({
    label,
    value: value.toString(),
    color: ENERGY_CONSUMPTION_COLORS[i % ENERGY_CONSUMPTION_COLORS.length],
  }));
}

// ============================================================================
// Оценка базы
// ============================================================================

/**
 * Рассчитывает эффективность энергии
 */
export function calculateEnergyEfficiency(
  energyProduction: Decimal,
  energyConsumption: Decimal
): number {
  if (energyConsumption.eq(0)) return 100;
  
  const ratio = energyProduction.div(energyConsumption).toNumber();
  
  if (ratio >= 1.2) return 100;  // 20%+ запас - отлично
  if (ratio >= 1.0) return 80 + (ratio - 1.0) * 100;  // 80-100
  return ratio * 80;  // 0-80 при дефиците
}

/**
 * Склады: доля производимых ресурсов, выпуск которых не уходит в переполненный склад. Раньше
 * оценка требовала держать склады заполненными на 50–80 %, и полупустая база без единой потери
 * получала «Плохо» (аудит 12.2026, п. 168).
 */
export function calculateStorageEfficiency(graph: ProductionGraph): number {
  let produced = 0;
  let wasted = 0;
  for (const node of graph.values()) {
    // Полный накопитель энергии — норма: запас на случай боя, а не потеря товара.
    if (node.resource === 'energy' || node.production.lte(0)) continue;
    produced += 1;
    if (isOverflowing(node)) wasted += 1;
  }
  return produced === 0 ? 100 : (1 - wasted / produced) * 100;
}

export interface BaseScore {
  total: number;
  energy: number;
  storage: number;
  bottlenecks: number;
}

const SCORE_WEIGHT = { energy: 0.35, storage: 0.25, bottlenecks: 0.4 } as const;

/** Оценка базы 0–100. null — на поле ещё ничего не работает, и оценивать нечего. */
export function scoreBase(
  graph: ProductionGraph,
  energy: { production: Decimal; consumption: Decimal },
  bottlenecks: readonly Bottleneck[],
): BaseScore | null {
  if (![...graph.values()].some((node) => node.production.gt(0))) return null;
  const parts = {
    energy: calculateEnergyEfficiency(energy.production, energy.consumption),
    storage: calculateStorageEfficiency(graph),
    bottlenecks: 100 - calculateBottleneckPenalty(bottlenecks),
  };
  const total =
    parts.energy * SCORE_WEIGHT.energy + parts.storage * SCORE_WEIGHT.storage + parts.bottlenecks * SCORE_WEIGHT.bottlenecks;
  return { ...parts, total: Math.max(0, Math.min(100, total)) };
}
