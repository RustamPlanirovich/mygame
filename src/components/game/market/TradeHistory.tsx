/**
 * История сделок
 */

import { useEffect, useMemo } from 'react';
import { useMarketStore } from '../../../features/marketStore';
import { tradeMargin } from '../../../core/market/tradeMargin';
import { getUserId } from '../../../utils/settingsApi';
import { formatPrice, formatVolume } from '../../../utils/marketApi';
import { vaultResourceName } from './resourceLabels';
import { myTradeFee } from './tradeFee';
import { GameIcon } from '../../ui/icons';

export function TradeHistory() {
  // Узкие селекторы вместо подписки на весь стор.
  const tradeHistory = useMarketStore((s) => s.tradeHistory);
  const tradeHistoryTotal = useMarketStore((s) => s.tradeHistoryTotal);
  const fetchTradeHistory = useMarketStore((s) => s.fetchTradeHistory);
  const isLoading = useMarketStore((s) => s.isLoading);

  useEffect(() => {
    fetchTradeHistory();
  }, [fetchTradeHistory]);

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const myId = getUserId();
  // Подсчёт статистики. Комиссия — только своя: в trade.fee лежит сумма обеих сторон.
  const stats = {
    totalTrades: tradeHistory.length,
    totalVolume: tradeHistory.reduce((sum, t) => sum + parseFloat(t.totalAmount), 0),
    totalFees: tradeHistory.reduce((sum, t) => sum + myTradeFee(t, myId), 0),
  };

  /*
   * «Моя маржа» за час и за сутки (Scens/19, этап 6): денежный поток биржи по моим сделкам.
   * Считается по загруженной странице истории (последние 50): для часа этого хватает с
   * запасом, для суток у активного трейдера — нижняя оценка, и подпись это говорит.
   */
  const margin = useMemo(
    () => ({
      hour: tradeMargin(tradeHistory, myId, 3_600_000),
      day: tradeMargin(tradeHistory, myId, 24 * 3_600_000),
    }),
    [tradeHistory, myId],
  );
  const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${formatVolume(Math.abs(v))}`;
  const marginTone = (v: number) => (v > 0 ? 'text-green-400' : v < 0 ? 'text-red-400' : 'text-gray-300');

  return (
    <div className="space-y-4">
      {/* Статистика: три плитки по ~120px — крупный шрифт и «Уплачено комиссий» туда не влезали */}
      <div className="grid grid-cols-3 gap-2">
        <div className="min-w-0 rounded-lg bg-gray-800 p-2 text-center">
          <div className="truncate text-lg font-bold tabular-nums text-blue-400">{stats.totalTrades}</div>
          <div className="truncate text-2xs text-gray-400">Всего сделок</div>
        </div>
        <div className="min-w-0 rounded-lg bg-gray-800 p-2 text-center">
          <div className="truncate text-lg font-bold tabular-nums text-yellow-400">
            {formatVolume(stats.totalVolume)}
          </div>
          <div className="truncate text-2xs text-gray-400">Объём <GameIcon icon="💳" /></div>
        </div>
        <div className="min-w-0 rounded-lg bg-gray-800 p-2 text-center">
          <div className="truncate text-lg font-bold tabular-nums text-red-400">
            {formatVolume(stats.totalFees)}
          </div>
          <div className="truncate text-2xs text-gray-400">Мои комиссии <GameIcon icon="💳" /></div>
        </div>
      </div>

      {/* Моя маржа: сколько биржа принесла или забрала (Scens/19, этап 6). */}
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-lg bg-gray-800 p-2 text-center" title={`Продано: ${formatVolume(margin.hour.sold)} · куплено: ${formatVolume(margin.hour.bought)} · комиссии: ${formatVolume(margin.hour.fees)} · сделок: ${margin.hour.count}`}>
          <div className={`truncate text-lg font-bold tabular-nums ${marginTone(margin.hour.margin)}`}>
            {signed(margin.hour.margin)}
          </div>
          <div className="truncate text-2xs text-gray-400">Моя маржа за час <GameIcon icon="💳" /></div>
        </div>
        <div className="min-w-0 rounded-lg bg-gray-800 p-2 text-center" title={`Продано: ${formatVolume(margin.day.sold)} · куплено: ${formatVolume(margin.day.bought)} · комиссии: ${formatVolume(margin.day.fees)} · сделок: ${margin.day.count}${tradeHistory.length >= 50 ? ' (по последним 50 сделкам)' : ''}`}>
          <div className={`truncate text-lg font-bold tabular-nums ${marginTone(margin.day.margin)}`}>
            {signed(margin.day.margin)}
          </div>
          <div className="truncate text-2xs text-gray-400">За сутки <GameIcon icon="💳" /></div>
        </div>
      </div>

      {/* Таблица сделок */}
      <div className="bg-gray-800 rounded-lg p-3">
        <h3 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-bold">
          <span><GameIcon icon="📜" /></span>
          <span>История сделок</span>
          <span className="text-2xs font-normal text-gray-400">
            показано {tradeHistory.length} из {tradeHistoryTotal}
          </span>
        </h3>

        {isLoading && (
          <div className="py-4 text-center text-xs text-gray-400">Загрузка...</div>
        )}

        {!isLoading && tradeHistory.length === 0 && (
          <div className="py-4 text-center text-xs text-gray-400">
            У вас пока нет завершённых сделок
          </div>
        )}

        {!isLoading && tradeHistory.length > 0 && (
          <div className="-mx-1 overflow-x-auto px-1">
            <table className="w-full min-w-[580px] text-xs">
              <thead>
                <tr className="text-gray-400 border-b border-gray-700">
                  <th className="whitespace-nowrap py-1.5 px-1.5 text-left">Дата</th>
                  <th className="whitespace-nowrap py-1.5 px-1.5 text-left">Сделка</th>
                  <th className="whitespace-nowrap py-1.5 px-1.5 text-left">Ресурс</th>
                  <th className="whitespace-nowrap py-1.5 px-1.5 text-right">Кол-во</th>
                  <th className="whitespace-nowrap py-1.5 px-1.5 text-right">Цена</th>
                  <th className="whitespace-nowrap py-1.5 px-1.5 text-right">Сумма</th>
                  <th className="whitespace-nowrap py-1.5 px-1.5 text-right">Моя комиссия</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {tradeHistory.map(trade => (
                  <tr 
                    key={trade.id} 
                    className="border-b border-gray-700/50 hover:bg-gray-700/30"
                  >
                    <td className="whitespace-nowrap py-1.5 px-1.5 text-gray-400">
                      {formatTime(trade.executedAt)}
                    </td>
                    <td className={`whitespace-nowrap py-1.5 px-1.5 ${trade.sellerId === myId ? 'text-green-400' : 'text-blue-400'}`}>
                      {trade.sellerId === myId ? 'Продажа' : 'Покупка'}
                    </td>
                    <td className="whitespace-nowrap py-1.5 px-1.5 font-medium">
                      {vaultResourceName(trade.resource)}
                    </td>
                    <td className="whitespace-nowrap py-1.5 px-1.5 text-right">
                      {formatVolume(trade.quantity)}
                    </td>
                    <td className="whitespace-nowrap py-1.5 px-1.5 text-right text-yellow-400">
                      {formatPrice(trade.pricePerUnit)}
                    </td>
                    <td className="whitespace-nowrap py-1.5 px-1.5 text-right font-bold text-green-400">
                      {formatPrice(trade.totalAmount)} <GameIcon icon="💳" />
                    </td>
                    <td className="whitespace-nowrap py-1.5 px-1.5 text-right text-red-400">
                      −{formatPrice(myTradeFee(trade, myId))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
