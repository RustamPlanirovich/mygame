/**
 * ProductionChart Component
 *
 * График мощности производства: выпуск зданий без простоев из-за нехватки сырья.
 */

import { memo, useMemo } from 'react';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { AreaChart } from './charts/AreaChart';
import { EmptyState, Panel, Stat } from '../../ui';
import type Decimal from 'break_eternity.js';
import { useAnalyticsStore } from '../../../features/analyticsStore';
import { useLiveProduction } from '../../../hooks/useLiveProduction';
import type { ResourceType } from '../../../core/gameTypes';
import { D, formatRate } from '../../../core/math/format';
import { capacityNow, filterByTimeRange, historyStats, toRechartsData } from '../../../utils/analyticsHelpers';
import { resourceLabel } from '../../../core/i18n/label';
import { UI_COLOR, UI_EXTRA, cssColor } from '../../../core/tuning/colorParams';

interface ProductionChartProps {
  resource: ResourceType;
  /** Мощность в эту секунду: последней точке истории бывает пять минут. */
  now: Decimal;
  height?: number;
}

/*
 * Цвета ресурсов — ссылки на палитру интерфейса (CSS-переменные), а не hex: цвета правит
 * администратор (core/tuning/colorParams.ts), и правка доходит до открытого графика без
 * перерисовки. Отдельных параметров «цвет руды» нет: каждый литерал здесь и так повторял ступень
 * шкалы, а ручка на каждый ресурс раздула бы редактор.
 */
const RESOURCE_COLORS: Partial<Record<ResourceType, string>> = {
  ore: cssColor(UI_COLOR.amber[300]),
  ice: cssColor(UI_COLOR.azure[500]),
  carbon: cssColor(UI_COLOR.ink[400]),
  steel: cssColor(UI_COLOR.azure[300]),
  energy: cssColor(UI_EXTRA.yellow),
  dark_matter: cssColor(UI_COLOR.violet[400]),
  natural_gas: cssColor(UI_COLOR.mint[400]),
  oil: cssColor(UI_COLOR.ink[850]),
  plastic: cssColor(UI_EXTRA.pink),
  uranium: cssColor(UI_COLOR.mint[400]),
  copper: cssColor(UI_COLOR.amber[500]),
  computer: cssColor(UI_COLOR.violet[500]),
};

/** Изменение за час, которое ещё не тренд, %. */
const TREND_NOISE = 5;

/** Ресурс без своего цвета рисуется акцентом. */
const FALLBACK_RESOURCE_COLOR = 'var(--accent)';

/**
 * Модульная константа, а не стрелка в JSX: `formatValue` — проп мемоизированного
 * AreaChart, и новая функция на каждый рендер сводила бы memo на нет.
 */
const formatPerSecond = (v: number) => formatRate(D(v));

export const ProductionChart = memo(function ProductionChart({
  resource,
  now,
  height = 220,
}: ProductionChartProps) {
  const history = useAnalyticsStore((s) => s.productionHistory[resource]);
  const timeRange = useAnalyticsStore((s) => s.timeRange);
  const chartData = useMemo(() => toRechartsData(filterByTimeRange(history ?? [], timeRange)), [history, timeRange]);
  const stats = useMemo(() => historyStats(history ?? [], timeRange), [history, timeRange]);

  const color = RESOURCE_COLORS[resource] || FALLBACK_RESOURCE_COLOR;
  const title = resourceLabel(resource);
  const icon = <span className="block h-3 w-3 rounded-full" style={{ backgroundColor: color }} />;

  if (!stats) {
    return (
      <Panel title={title} icon={icon}>
        <EmptyState title="За этот период точек нет" />
      </Panel>
    );
  }

  const trend = stats.trendPercent;
  const [TrendIcon, trendColor] =
    trend !== null && trend > TREND_NOISE
      ? [TrendingUp, 'text-accent']
      : trend !== null && trend < -TREND_NOISE
        ? [TrendingDown, 'text-danger']
        : [Minus, 'text-content-muted'];

  // Пока точка одна, «сейчас», «в среднем» и «пик» — одно и то же число трижды, а графика нет (bigplan 77).
  if (chartData.length < 2) {
    return (
      <Panel title={title} icon={icon}>
        <p className="text-xs text-content-muted">
          Сейчас <span className="font-mono text-content-primary">{formatRate(now)}</span>. Копим историю: график появится со второй точки.
        </p>
      </Panel>
    );
  }

  return (
    <Panel
      title={title}
      icon={icon}
      actions={
        trend !== null && (
          <span className={`flex items-center gap-2 ${trendColor}`} title="Последний час против предыдущего">
            <TrendIcon className="h-4 w-4" />
            <span className="text-xs">
              {trend > 0 ? '+' : ''}
              {trend.toFixed(1)}%
            </span>
          </span>
        )
      }
    >
      <div className="mb-2 grid grid-cols-3 gap-2">
        <Stat label="Сейчас" value={formatRate(now)} />
        <Stat label="Средн." value={formatRate(stats.avg)} />
        <Stat label="Пик" value={formatRate(stats.peak)} />
      </div>

      <AreaChart
        data={chartData}
        color={color}
        height={height - 100}
        showGrid={false}
        formatValue={formatPerSecond}
      />
    </Panel>
  );
});

/**
 * Компонент для отображения нескольких ресурсов
 */
export const ProductionChartsGrid = memo(function ProductionChartsGrid() {
  const productionHistory = useAnalyticsStore(state => state.productionHistory);
  const selectedResources = useAnalyticsStore(state => state.selectedResources);
  const { graph, state } = useLiveProduction();

  const resources = useMemo(
    () =>
      selectedResources.length > 0
        ? selectedResources
        : (Object.keys(productionHistory) as ResourceType[]).slice(0, 6),
    [selectedResources, productionHistory],
  );

  if (resources.length === 0) {
    return (
      <EmptyState
        title="История ещё копится"
        hint="Точка записывается раз в пять минут, пока игра открыта."
      />
    );
  }

  /*
   * Один график на строку. Прежние `md:grid-cols-2 lg:grid-cols-3` считали ширину
   * ОКНА, а панель всегда ~400px: на десктопе получались карточки по 120px, где
   * название ресурса схлопывалось в «Э…», а деления оси налезали на цифры сводки.
   */
  return (
    <div className="grid grid-cols-1 gap-3">
      {resources.map(resource => (
        <ProductionChart key={resource} resource={resource} now={capacityNow(graph, resource, state.energyEfficiency)} />
      ))}
    </div>
  );
});
