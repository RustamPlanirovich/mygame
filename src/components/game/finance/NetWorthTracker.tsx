/**
 * NetWorthTracker - График чистой стоимости
 */

import { memo, useMemo } from 'react';
import { currentNetWorthRows, useFinanceStore } from '../../../features/financeStore';
import { useMarketStore } from '../../../features/marketStore';
import { netWorthDay } from '../../../core/systems/netWorth';
import { formatNumber, D } from '../../../core/math/format';
import { formatTimeLeft } from '../../../features/marketEscrow';
import { Sparkline, Stat } from '../../ui';
import { IconText } from '../../ui/icons';

// memo: родительская FinancePanel рендерится на каждый тик, пропсов у компонента нет.
// Сам компонент всё равно будет обновляться на каждый пересчёт netWorthHistory — это
// его данные; memo убирает только «холостые» рендеры, вызванные родителем.
export const NetWorthTracker = memo(NetWorthTrackerImpl);

function NetWorthTrackerImpl() {
  // Точечные подписки вместо `useFinanceStore()`: компонент просыпался на любой set()
  // стора, включая обновления акций и банка, которые он даже не показывает.
  const netWorth = useFinanceStore((s) => s.netWorth);
  const netWorthHistory = useFinanceStore((s) => s.netWorthHistory);
  const totalStockProfits = useFinanceStore((s) => s.stats.totalStockProfits);
  const totalDividends = useFinanceStore((s) => s.stats.totalDividends);
  const totalFundIncome = useFinanceStore((s) => s.stats.totalFundIncome);

  // Слагаемые читаем из стора при рендере; подписки ниже — на то, что меняет состав, не меняя суммы
  // (перевод в банк, взнос в сейф).
  useFinanceStore((s) => s.bank);
  useMarketStore((s) => s.vaultCredits);
  const { rows, whole } = currentNetWorthRows();

  // Рассчитываем статистику
  const historyStats = useMemo(() => {
    const day = netWorthDay(netWorthHistory, D(netWorth), Date.now());
    // Пишем столько, сколько данных есть на самом деле: сразу после старта это минуты, а
    // подпись обещала сутки (аудит 12.2026, п. 194).
    const period =
      day.spanMs === 0 ? '' : day.spanMs >= 23 * 60 * 60 * 1000 ? 'за 24 ч' : `за ${formatTimeLeft(Math.max(day.spanMs, 60_000), 0)}`;
    const trend: 'up' | 'down' | 'neutral' = day.change.gt(0) ? 'up' : day.change.lt(0) ? 'down' : 'neutral';
    return { ...day, trend, period };
  }, [netWorth, netWorthHistory]);

  // Точки для мини-графика. Раньше здесь вручную считался SVG-path (и объявлялся
  // linearGradient, который ни разу не использовался) — теперь этим занимается <Sparkline>.
  const chartPoints = useMemo(
    () => netWorthHistory.slice(-50).map((p) => D(p.value).toNumber()),
    [netWorthHistory],
  );

  const chartTone = historyStats.trend === 'up' ? 'accent' : historyStats.trend === 'down' ? 'danger' : 'info';

  return (
    <div className="card">
      {/* Цифра и мини-график друг под другом: в строку 200px графика не оставляли места сумме */}
      <div className="mb-3">
        <div className="min-w-0">
          <h3 className="stat-label">Чистая стоимость</h3>
          <div className={`truncate font-mono text-2xl font-bold tabular-nums ${
            D(netWorth).gt(0) ? 'text-green-400' : D(netWorth).lt(0) ? 'text-red-400' : ''
          }`}>
            {formatNumber(D(netWorth))} ₡
          </div>
          <div className={`flex flex-wrap items-center gap-x-1 font-mono text-xs tabular-nums ${
            historyStats.trend === 'up' ? 'text-green-400' :
            historyStats.trend === 'down' ? 'text-red-400' : 'text-slate-400'
          }`}>
            <IconText>{historyStats.trend === 'up' && '↑'}</IconText>
            {historyStats.trend === 'down' && '↓'}
            {historyStats.change.gt(0) ? '+' : ''}
            {formatNumber(historyStats.change)} ₡
            ({historyStats.changePercent > 0 ? '+' : ''}{historyStats.changePercent.toFixed(2)}%)
            <span className="text-slate-500 ml-1">{historyStats.period}</span>
          </div>
        </div>

        {/* Мини-график */}
        {netWorthHistory.length > 1 && (
          <div className="mt-2">
            <Sparkline points={chartPoints} height={44} tone={chartTone} />
          </div>
        )}
      </div>

      {/* Из чего складывается: сейф биржи раньше не входил ни в сумму, ни в список, и деньги казались пропавшими. */}
      <dl className="mb-3 space-y-1 text-xs">
        {rows.map((row) => (
          <div key={row.id} className="flex items-baseline justify-between gap-2">
            <dt className="text-slate-400">{row.label}</dt>
            <dd className={`shrink-0 font-mono tabular-nums ${row.amount.lt(0) ? 'text-orange-400' : ''}`}>
              {formatNumber(row.amount)} ₡
            </dd>
          </div>
        ))}
        {!whole && <div className="text-slate-500">Сейф биржи и займы у игроков ещё загружаются — в сумме их пока нет.</div>}
      </dl>

      {/* Статистика: две колонки — «Прибыль от акций» в четверть панели не помещалась */}
      <div className="grid grid-cols-2 gap-2">
        <div className="card">
          <Stat label="Максимум" hint={historyStats.period} value={formatNumber(historyStats.high)} tone="accent" align="center" />
        </div>
        <div className="card">
          <Stat label="Минимум" hint={historyStats.period} value={formatNumber(historyStats.low)} tone="danger" align="center" />
        </div>
        <div className="card">
          <Stat
            label="Прибыль от акций"
            value={`+${formatNumber(D(totalStockProfits))}`}
            tone="accent"
            align="center"
          />
        </div>
        <div className="card">
          <Stat
            label="Дивиденды и фонды"
            value={`+${formatNumber(D(totalDividends).add(D(totalFundIncome)))}`}
            tone="accent"
            align="center"
          />
        </div>
      </div>
    </div>
  );
}
