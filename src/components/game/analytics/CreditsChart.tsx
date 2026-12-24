/**
 * Остаток кредитов по времени. Раньше здесь были «Заработано», «Потрачено» и «Баланс», но учёт
 * доходов и трат никто не вёл, и игрок с миллионом на счету видел три нуля (аудит 12.2026, п. 168).
 */

import { memo, useMemo } from 'react';
import { Coins } from 'lucide-react';
import { useAnalyticsStore } from '../../../features/analyticsStore';
import { AreaChart } from './charts/AreaChart';
import { EmptyState, Panel, Stat } from '../../ui';
import { D, formatNumber } from '../../../core/math/format';
import { filterByTimeRange, toRechartsData } from '../../../utils/analyticsHelpers';

/** Стабильная ссылка: проп мемоизированного AreaChart. */
const formatCredits = (v: number) => formatNumber(D(v));

export const CreditsChart = memo(function CreditsChart() {
  const history = useAnalyticsStore((s) => s.creditsHistory);
  const timeRange = useAnalyticsStore((s) => s.timeRange);
  const points = useMemo(() => filterByTimeRange(history, timeRange), [history, timeRange]);
  const chartData = useMemo(() => toRechartsData(points, formatNumber), [points]);

  if (points.length < 2) {
    return (
      <Panel title="Кредиты на счету" icon={<Coins className="h-5 w-5" />}>
        <EmptyState title="История ещё копится" hint="Точка записывается раз в пять минут, пока игра открыта." />
      </Panel>
    );
  }

  const first = D(points[0].value);
  const last = D(points[points.length - 1].value);
  const change = last.sub(first);
  return (
    <Panel title="Кредиты на счету" icon={<Coins className="h-5 w-5" />}>
      <div className="mb-3 grid grid-cols-3 gap-2">
        <Stat align="center" label="Было" value={formatNumber(first)} />
        <Stat align="center" label="Стало" value={formatNumber(last)} />
        <Stat
          align="center"
          tone={change.gte(0) ? 'accent' : 'danger'}
          label="Изменение"
          value={`${change.gte(0) ? '+' : '−'}${formatNumber(change.abs())}`}
        />
      </div>
      <AreaChart data={chartData} color="var(--accent)" height={200} formatValue={formatCredits} />
    </Panel>
  );
});
