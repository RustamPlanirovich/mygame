/** «История»: сколько биржа принесла или забрала и сами сделки строками, без прокрутки вбок (bigplan 73). */

import { useEffect, useMemo } from 'react';
import { useMarketStore } from '../../../features/marketStore';
import { tradeMargin } from '../../../core/market/tradeMargin';
import { getUserId } from '../../../utils/settingsApi';
import { formatPrice, formatVolume } from '../../../utils/marketApi';
import { vaultResourceName } from './resourceLabels';
import { shortDateTime } from './shortDate';
import { myTradeFee } from './tradeFee';

/** Столько сделок сервер отдаёт страницей; больше — суточная маржа становится нижней оценкой. */
const PAGE = 50;

type Margin = ReturnType<typeof tradeMargin>;

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${formatVolume(Math.abs(v))} ₡`;
const marginTone = (v: number) => (v > 0 ? 'text-accent' : v < 0 ? 'text-danger' : 'text-content-primary');

function MarginCell({ title, margin }: { title: string; margin: Margin }) {
  return (
    <div className="min-w-0 rounded-md border border-edge p-2 text-xs text-content-muted">
      <div>{title}</div>
      <div className={`truncate font-mono text-sm font-semibold tabular-nums ${marginTone(margin.margin)}`}>{signed(margin.margin)}</div>
      {margin.count > 0 && (
        <div>
          продано на {formatVolume(margin.sold)}, куплено на {formatVolume(margin.bought)}, комиссии {formatVolume(margin.fees)}
        </div>
      )}
    </div>
  );
}

export function TradeHistory() {
  // Узкие селекторы вместо подписки на весь стор.
  const trades = useMarketStore((s) => s.tradeHistory);
  const total = useMarketStore((s) => s.tradeHistoryTotal);
  const fetchTradeHistory = useMarketStore((s) => s.fetchTradeHistory);
  const isLoading = useMarketStore((s) => s.isLoading);

  useEffect(() => {
    fetchTradeHistory();
  }, [fetchTradeHistory]);

  const myId = getUserId();
  const margin = useMemo(
    () => ({ hour: tradeMargin(trades, myId, 3_600_000), day: tradeMargin(trades, myId, 24 * 3_600_000) }),
    [trades, myId],
  );
  const volume = trades.reduce((sum, t) => sum + parseFloat(t.totalAmount), 0);
  // Комиссия — только своя: в trade.fee лежит сумма обеих сторон.
  const fees = trades.reduce((sum, t) => sum + myTradeFee(t, myId), 0);

  return (
    <section className="space-y-2">
      <h3 className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-content-muted">
        <span className="text-sm font-semibold text-content-primary">Мои сделки</span>
        {trades.length > 0 && <span>итог: продано минус куплено и комиссии</span>}
      </h3>
      {trades.length === 0 && (
        <p className="text-xs text-content-muted">
          {isLoading ? 'Загружаем…' : 'Сделок ещё не было. Выставьте заявку на вкладке «Торговать».'}
        </p>
      )}
      {trades.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <MarginCell title="За час" margin={margin.hour} />
            <MarginCell title={`За сутки${trades.length >= PAGE ? ` (последние ${PAGE} сделок)` : ''}`} margin={margin.day} />
          </div>
          <p className="text-xs text-content-muted">
            Показано {trades.length} из {total} · оборот {formatVolume(volume)} ₡ · мои комиссии {formatVolume(fees)} ₡
          </p>
          <ul className="max-h-80 overflow-auto">
            {trades.map((trade) => {
              const sold = trade.sellerId === myId;
              return (
                <li key={trade.id} className="border-b border-edge py-1.5 text-xs text-content-muted last:border-0">
                  <div className="flex justify-between gap-2">
                    <span className="min-w-0 text-content-primary">
                      <span className={sold ? 'text-accent' : 'text-info'}>{sold ? 'Продажа' : 'Покупка'}</span>{' '}
                      {vaultResourceName(trade.resource)}, {formatVolume(trade.quantity)}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums text-content-primary">
                      {sold ? '+' : '−'}
                      {formatPrice(trade.totalAmount)} ₡
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>
                      {shortDateTime(trade.executedAt)} · по {formatPrice(trade.pricePerUnit)} ₡
                    </span>
                    <span className="shrink-0">комиссия {formatPrice(myTradeFee(trade, myId))}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
