/**
 * «История и из чего складывается „Всего“» — бывшая вкладка «Обзор» (bigplan 73): слагаемые, график и пределы за сутки.
 */

import { Fragment, memo, useMemo } from 'react';
import { currentNetWorthRows, useFinanceStore } from '../../../features/financeStore';
import { useMarketStore } from '../../../features/marketStore';
import { netWorthDay } from '../../../core/systems/netWorth';
import { formatNumber, D } from '../../../core/math/format';
import { formatTimeLeft } from '../../../features/marketEscrow';
import { Sparkline } from '../../ui';

// memo: родительская FinancePanel рендерится на каждый тик, пропсов у компонента нет.
// Сам компонент всё равно будет обновляться на каждый пересчёт netWorthHistory — это
// его данные; memo убирает только «холостые» рендеры, вызванные родителем.
export const NetWorthTracker = memo(NetWorthTrackerImpl);

function NetWorthTrackerImpl() {
  // Точечные подписки вместо `useFinanceStore()`: компонент просыпался на любой set()
  // стора, включая обновления акций и банка, которые он даже не показывает.
  const netWorth = useFinanceStore((s) => s.netWorth);
  const netWorthHistory = useFinanceStore((s) => s.netWorthHistory);
  // Итог сделок, а не одни удачные: после убыточной продажи строка оставалась нулём (bigplan 77).
  const stockResult = D(useFinanceStore((s) => s.stats.totalStockProfits)).sub(D(useFinanceStore((s) => s.stats.totalStockLosses)));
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

  const change = historyStats.change;
  const line = (label: string, value: string, tone = 'text-content-secondary') => (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-content-muted">{label}</dt>
      <dd className={`shrink-0 font-mono tabular-nums ${tone}`}>{value}</dd>
    </div>
  );

  return (
    <div className="space-y-3 text-xs">
      {/* Сейф биржи раньше не входил ни в сумму, ни в список, и внесённые в него деньги казались пропавшими. */}
      <dl className="space-y-1">
        {rows.map((row) => (
          <Fragment key={row.id}>{line(row.label, `${formatNumber(row.amount)} ₡`, row.amount.lt(0) ? 'text-warning' : undefined)}</Fragment>
        ))}
        <div className="border-t border-edge pt-1">{line('Всего', `${formatNumber(D(netWorth))} ₡`, 'font-semibold text-content-primary')}</div>
      </dl>
      {!whole && <p className="text-content-muted">Сейф биржи и займы у игроков ещё загружаются — в сумме их пока нет.</p>}

      {netWorthHistory.length > 1 ? (
        <Sparkline points={chartPoints} height={56} tone={chartTone} />
      ) : (
        <p className="text-content-muted">График появится через несколько минут: точка пишется раз в пять минут.</p>
      )}
      <dl className="space-y-1">
        {historyStats.period &&
          line(
            `Изменение ${historyStats.period}`,
            `${change.gt(0) ? '+' : ''}${formatNumber(change)} ₡ (${historyStats.changePercent > 0 ? '+' : ''}${historyStats.changePercent.toFixed(2)} %)`,
            change.lt(0) ? 'text-danger' : 'text-accent',
          )}
        {line(`Больше всего ${historyStats.period}`, `${formatNumber(historyStats.high)} ₡`)}
        {line(`Меньше всего ${historyStats.period}`, `${formatNumber(historyStats.low)} ₡`)}
        {line('Итог продажи акций', `${stockResult.gt(0) ? '+' : ''}${formatNumber(stockResult)} ₡`, stockResult.lt(0) ? 'text-danger' : undefined)}
        {line('Дивиденды и доход фондов', `+${formatNumber(D(totalDividends).add(D(totalFundIncome)))} ₡`)}
      </dl>
    </div>
  );
}
