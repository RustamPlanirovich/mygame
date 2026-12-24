/**
 * Типы аналитики: история, узкие места, окупаемость, оценка базы.
 */

import type Decimal from 'break_eternity.js';
import type { ResourceType } from './gameTypes';
import type { GraphNode } from './systems/productionGraph';
import { UI_COLOR, UI_EXTRA } from './tuning/colorParams';

/** Точка графика. Число строкой: точки лежат в localStorage, а Decimal в JSON не переживает чтение. */
export interface DataPoint {
  /** Unix-время, мс. */
  timestamp: number;
  value: string;
}

/** Доля круговой диаграммы. */
export interface LabeledDataPoint {
  label: string;
  value: string;
  color?: string;
}

/** Точка раз в пять минут, сутки назад — не больше: дольше история не хранится, и обещать её незачем. */
export const ANALYTICS_CONFIG = {
  COLLECTION_INTERVAL_MS: 5 * 60 * 1000,
  MAX_DATA_POINTS: 288,
} as const;

export const TIME_RANGES = ['1h', '6h', '12h', '24h'] as const;
export type TimeRange = (typeof TIME_RANGES)[number];

export const TIME_RANGE_HOURS: Record<TimeRange, number> = { '1h': 1, '6h': 6, '12h': 12, '24h': 24 };

export const TIME_RANGE_LABEL: Record<TimeRange, string> = {
  '1h': '1 час',
  '6h': '6 часов',
  '12h': '12 часов',
  '24h': '24 часа',
};

export type BottleneckSeverity = 'low' | 'medium' | 'high' | 'critical';

/** Ресурс, которого не хватает: расход больше выпуска, и склад это подтверждает. */
export interface Bottleneck {
  id: string;
  resource: ResourceType;
  severity: BottleneckSeverity;
  /** Кто выпускает, кто тратит и сколько — узел графа производства. */
  node: GraphNode;
  /** Чего не хватает в секунду, всегда больше нуля. */
  deficit: Decimal;
  /** На сколько секунд хватит запаса; null — запаса уже нет. */
  timeToDepletion: number | null;
  recommendation: string;
}

export type ProfitabilityLevel = 'excellent' | 'good' | 'average' | 'poor' | 'negative';

/** Окупаемость ОДНОГО здания первого уровня при базовых ценах рынка. */
export interface BuildingROI {
  buildingId: string;
  buildingName: string;
  /** Сколько таких стоит на поле. */
  count: number;
  /** ₡: цена следующей копии — ресурсы по базовым ценам рынка, энергия один к одному и кредиты. */
  totalCost: Decimal;
  revenuePerSec: Decimal;
  /** Сырьё по тем же ценам. Расхода сети здесь нет — он в `energyPerSec`. */
  inputCostPerSec: Decimal;
  netProfitPerSec: Decimal;
  /** null — здание не окупается. */
  paybackSeconds: number | null;
  /** Какую долю цены здание возвращает за час, %. */
  hourlyReturn: number;
  profitability: ProfitabilityLevel;
  /** Расход энергосети, единиц в секунду. */
  energyPerSec: Decimal;
  /** Чем из выпускаемого склад уже полон: такой выпуск в `revenuePerSec` не входит. */
  fullOutputs: ResourceType[];
}

/**
 * Получить цвет для уровня серьёзности
 */
export function getSeverityColor(severity: BottleneckSeverity): string {
  switch (severity) {
    // Ступени палитры (core/tuning/colorParams.ts), а не hex: цвета правит администратор. Отдаём
    // #rrggbb действующей правки — потребители дописывают к нему hex-прозрачность (`${color}20`).
    case 'low': return UI_COLOR.mint[400].get();
    case 'medium': return UI_EXTRA.yellow.get();
    case 'high': return UI_COLOR.amber[500].get();
    case 'critical': return UI_COLOR.rose[400].get();
  }
}

/**
 * Получить цвет для уровня прибыльности
 */
export function getProfitabilityColor(level: ProfitabilityLevel): string {
  switch (level) {
    case 'excellent': return UI_COLOR.mint[400].get();
    case 'good': return UI_EXTRA.lime.get();
    case 'average': return UI_EXTRA.yellow.get();
    case 'poor': return UI_COLOR.amber[500].get();
    case 'negative': return UI_COLOR.rose[400].get();
  }
}

/**
 * Форматировать время в читаемый вид
 */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.floor(seconds)}с`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}м ${Math.floor(seconds % 60)}с`;
  if (seconds < 86400) {
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${hours}ч ${mins}м`;
  }
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  return `${days}д ${hours}ч`;
}
