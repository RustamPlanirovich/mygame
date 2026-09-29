/**
 * LineChart Component
 *
 * Универсальный компонент линейного графика на базе recharts
 */

import { memo, useMemo } from 'react';
import {
  LineChart as RechartsLineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { EmptyState } from '../../../ui';
import { D, formatNumber } from '../../../../core/math/format';
import {
  AXIS_FONT_SIZE,
  AXIS_STROKE,
  CHART_MARGIN,
  DEFAULT_SERIES_COLOR,
  GRID_STROKE,
  TOOLTIP_CONTENT_STYLE,
  TOOLTIP_LABEL_STYLE,
  Y_AXIS_WIDTH,
} from './chartTheme';

interface DataPoint {
  time: number;
  timeLabel: string;
  value: number;
  displayValue?: string;
}

interface LineChartProps {
  data: DataPoint[];
  title?: string;
  color?: string;
  showGrid?: boolean;
  showLegend?: boolean;
  height?: number;
  yAxisLabel?: string;
  formatValue?: (value: number) => string;
  /**
   * Диапазон оси Y. По умолчанию recharts начинает с нуля — для графика цены, где всё движение
   * в пределах ±5 %, это плоская линия у верхней границы (Scens/19, этап 6); `['auto', 'auto']`
   * растягивает ось по данным.
   */
  yDomain?: [number | 'auto', number | 'auto'];
}

/** Мемоизирован по той же причине, что и AreaChart. */
export const LineChart = memo(function LineChart({
  data,
  title,
  color = DEFAULT_SERIES_COLOR,
  showGrid = true,
  showLegend = false,
  height = 300,
  yAxisLabel,
  formatValue,
  yDomain,
}: LineChartProps) {
  const formattedData = useMemo(() => {
    return data.map(point => ({
      ...point,
      displayValue: formatValue
        ? formatValue(point.value)
        : point.displayValue || formatNumber(D(point.value)),
    }));
  }, [data, formatValue]);

  const tickFormatter = useMemo(
    () => (value: number) => (formatValue ? formatValue(value) : formatNumber(D(value))),
    [formatValue],
  );

  const tooltipFormatter = useMemo(
    () => (value: number | undefined) =>
      [formatValue ? formatValue(value ?? 0) : formatNumber(D(value ?? 0)), 'Значение'] as [string, string],
    [formatValue],
  );

  const yAxisLabelConfig = useMemo(
    () =>
      yAxisLabel
        ? {
            value: yAxisLabel,
            angle: -90,
            position: 'insideLeft' as const,
            style: { fill: AXIS_STROKE, fontSize: AXIS_FONT_SIZE },
          }
        : undefined,
    [yAxisLabel],
  );

  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center" style={{ height }}>
        <EmptyState title="Нет данных для отображения" />
      </div>
    );
  }

  return (
    <div className="w-full" style={{ height }}>
      {title && <h3 className="mb-2 text-sm font-medium text-cyber-gray-300">{title}</h3>}
      <ResponsiveContainer width="100%" height="100%">
        <RechartsLineChart data={formattedData} margin={CHART_MARGIN}>
          {showGrid && <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} opacity={0.5} />}
          <XAxis
            dataKey="timeLabel"
            stroke={AXIS_STROKE}
            fontSize={AXIS_FONT_SIZE}
            tickLine={false}
            minTickGap={28}
          />
          <YAxis
            stroke={AXIS_STROKE}
            fontSize={AXIS_FONT_SIZE}
            width={Y_AXIS_WIDTH}
            tickLine={false}
            tickFormatter={tickFormatter}
            label={yAxisLabelConfig}
            domain={yDomain}
          />
          <Tooltip
            contentStyle={TOOLTIP_CONTENT_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
            formatter={tooltipFormatter}
          />
          {showLegend && <Legend />}
          <Line
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, fill: color }}
            // Без анимации: данные приходят раз в 30 с, и каждый приход заново «рисовал»
            // линию полторы секунды через clip-path — график мигал (Scens/19, этап 6).
            isAnimationActive={false}
          />
        </RechartsLineChart>
      </ResponsiveContainer>
    </div>
  );
});
