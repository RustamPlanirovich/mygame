/**
 * ProductionChart Component
 *
 * График производства ресурсов
 */

import { memo, useMemo } from 'react';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { AreaChart } from './charts';
import { EmptyState, Panel, Stat } from '../../ui';
import { useAnalyticsStore } from '../../../features/analyticsStore';
import type { ResourceType } from '../../../core/gameTypes';
import { D, formatNumber, formatRate } from '../../../core/math/format';
import { toRechartsData } from '../../../utils/analyticsHelpers';
import { resourceLabel } from '../../../core/i18n/label';
import { UI_COLOR, UI_EXTRA, cssColor } from '../../../core/tuning/colorParams';

interface ProductionChartProps {
  resource: ResourceType;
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

/** Ресурс без своего цвета рисуется акцентом. */
const FALLBACK_RESOURCE_COLOR = 'var(--accent)';

/**
 * Модульная константа, а не стрелка в JSX: `formatValue` — проп мемоизированного
 * AreaChart, и новая функция на каждый рендер сводила бы memo на нет.
 */
const formatPerSecond = (v: number) => formatRate(D(v));

export const ProductionChart = memo(function ProductionChart({
  resource,
  height = 220,
}: ProductionChartProps) {
  const history = useAnalyticsStore(state => state.productionHistory[resource]);
  const getFilteredHistory = useAnalyticsStore(state => state.getFilteredHistory);

  const chartData = useMemo(() => {
    const filtered = getFilteredHistory(resource);
    return toRechartsData(filtered);
  }, [resource, getFilteredHistory, history]);

  const color = RESOURCE_COLORS[resource] || FALLBACK_RESOURCE_COLOR;
  const label = resourceLabel(resource);

  if (!history || history.data.length === 0) {
    return (
      <Panel
        title={<span className="capitalize">{label}</span>}
        icon={<span className="block h-3 w-3 rounded-full" style={{ backgroundColor: color }} />}
      >
        <div className="flex items-center justify-center" style={{ height: height - 60 }}>
          <EmptyState title="Нет данных" />
        </div>
      </Panel>
    );
  }

  const TrendIcon =
    history.trend === 'up' ? TrendingUp : history.trend === 'down' ? TrendingDown : Minus;

  const trendColor =
    history.trend === 'up'
      ? 'text-green-400'
      : history.trend === 'down'
        ? 'text-red-400'
        : 'text-gray-400';

  return (
    <Panel
      title={<span className="capitalize">{label}</span>}
      icon={<span className="block h-3 w-3 rounded-full" style={{ backgroundColor: color }} />}
      actions={
        <span className={`flex items-center gap-2 ${trendColor}`}>
          <TrendIcon className="h-4 w-4" />
          <span className="text-xs">
            {history.trendPercent > 0 ? '+' : ''}
            {history.trendPercent.toFixed(1)}%
          </span>
        </span>
      }
    >
      <div className="mb-2 grid grid-cols-3 gap-2">
        <Stat label="Средн." value={`${formatRate(D(history.avgProduction))}/с`} />
        <Stat label="Пик" value={`${formatRate(D(history.peakProduction))}/с`} />
        <Stat label="Всего" value={formatNumber(D(history.totalProduced))} />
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
        title="Данные о производстве ещё не собраны"
        hint="Подождите несколько минут."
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
        <ProductionChart key={resource} resource={resource} />
      ))}
    </div>
  );
});
