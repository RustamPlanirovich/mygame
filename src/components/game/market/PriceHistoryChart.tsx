/**
 * График истории цены ресурса (Scens/19, этап 6).
 *
 * Биржа общая, цены ставят игроки, и спред виден только на истории: таблица «цена / 24ч»
 * показывает две точки, график — движение между ними. Точки от одних котировок симулятора
 * рисуются тем же цветом: на пустой бирже это единственная история, и прятать её значило бы
 * показывать пустой график; синтетика отмечена в подписи.
 */
import { useEffect, useMemo } from 'react';
import { useMarketStore } from '../../../features/marketStore';
import { LineChart } from '../analytics/charts/LineChart';
import { formatPrice } from '../../../utils/marketApi';
import { resourceLabel } from '../../../core/i18n/label';
import { priceSeries } from './priceSeries';
import type { TradeResourceType } from '../../../core/gameTypes.market';

const HOURS = 24;
const SOURCE_NOTE = { deal: '', lastDeal: ' (последняя сделка)', quote: ' (котировка)' } as const;

// `{ resource: id }`, а не `{ resource }`: проверка подписей (tools/check-raw-labels.mjs) не
// отличает деструктуризацию в сигнатуре от JSX-выражения с сырым id.
export function PriceHistoryChart({ resource: id }: { resource: TradeResourceType }) {
  const resource = id;
  const points = useMarketStore((s) => s.priceHistory[resource]);
  const fetchPriceHistory = useMarketStore((s) => s.fetchPriceHistory);

  useEffect(() => {
    fetchPriceHistory(resource, HOURS);
    // Тот же ритм, что у списка цен: корзина графика — 15 минут, чаще смысла нет.
    const id = setInterval(() => fetchPriceHistory(resource, HOURS), 60_000);
    return () => clearInterval(id);
  }, [resource, fetchPriceHistory]);

  const data = useMemo(
    () =>
      priceSeries(points ?? []).map((p) => ({
        time: p.t,
        timeLabel: new Date(p.t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
        value: p.price,
        displayValue: `${formatPrice(String(p.price))}${SOURCE_NOTE[p.source]}`,
      })),
    [points],
  );
  const synthetic = useMemo(() => (points ?? []).length > 0 && (points ?? []).every((p) => p.synthetic), [points]);

  if (!points || points.length < 2) return null;

  return (
    <div className="mb-2 rounded-lg bg-gray-800 p-2">
      {/* Заголовок снаружи: LineChart вкладывает свой в фиксированную высоту, и линия уходила под него. */}
      <div className="mb-1 text-sm font-medium text-cyber-gray-300">
        {resourceLabel(resource)}: цена за {HOURS} ч
      </div>
      <LineChart data={data} height={150} formatValue={(v) => formatPrice(String(v))} yDomain={['auto', 'auto']} />
      {synthetic && (
        <div className="text-2xs text-gray-400 mt-1">
          Реальных сделок за сутки не было — это котировки биржи. Первая сделка появится здесь точкой.
        </div>
      )}
    </div>
  );
}
