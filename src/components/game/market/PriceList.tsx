/**
 * Чем торгуют игроки: цены за сутки, самые ходовые сверху (bigplan 73).
 *
 * Шесть колонок листали вбок, а график открывался значком 📈 внутри строки. Теперь строка влезает целиком,
 * нажатие показывает график, и под ним же — переход к сделке.
 */

import { useEffect, useMemo, useState } from 'react';
import { useMarketStore } from '../../../features/marketStore';
import { PriceHistoryChart } from './PriceHistoryChart';
import { formatPrice, formatVolume, formatPriceChange } from '../../../utils/marketApi';
import { RESOURCE_NAMES } from './resourceLabels';
import type { TradeResourceType } from '../../../core/gameTypes.market';

const REFRESH_MS = 30_000;

const changeTone = (change: number) => (change > 0 ? 'text-accent' : change < 0 ? 'text-danger' : 'text-content-muted');

export function PriceList() {
  // Узкие селекторы вместо подписки на весь стор.
  const prices = useMarketStore((s) => s.prices);
  const fetchPrices = useMarketStore((s) => s.fetchPrices);
  const setOrderFormResource = useMarketStore((s) => s.setOrderFormResource);
  const setSelectedResource = useMarketStore((s) => s.setSelectedResource);
  const setActiveTab = useMarketStore((s) => s.setActiveTab);
  const [picked, setPicked] = useState<TradeResourceType | null>(null);

  useEffect(() => {
    fetchPrices();
    const timer = setInterval(fetchPrices, REFRESH_MS);
    return () => clearInterval(timer);
  }, [fetchPrices]);

  const rows = useMemo(
    // Цена есть у каждого товара — её даёт рынок базы. Ценой игроков она становится, когда была хоть одна сделка (bigplan 77).
    () => prices.filter((p) => parseFloat(p.volume24h) > 0).sort((a, b) => parseFloat(b.volume24h) - parseFloat(a.volume24h)),
    [prices],
  );
  const chart = picked ?? (rows[0]?.resource as TradeResourceType | undefined) ?? null;

  const trade = (resource: TradeResourceType) => {
    setOrderFormResource(resource);
    setSelectedResource(resource);
    setActiveTab('orders');
  };

  return (
    <section className="space-y-1.5">
      <h3 className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-content-muted">
        <span className="text-sm font-semibold text-content-primary">Цены у игроков за сутки</span>
        {rows.length > 0 && <span>сверху — самые ходовые</span>}
      </h3>
      {!chart && <p className="text-xs text-content-muted">За сутки никто ничего не купил.</p>}
      {chart && (
        <>
          <PriceHistoryChart resource={chart} />
          <button type="button" className="btn btn-info hud-touch text-xs" onClick={() => trade(chart)}>
            Торговать: {RESOURCE_NAMES[chart]}
          </button>
          <ul className="max-h-96 overflow-auto">
            {rows.map((price) => {
              const id = price.resource as TradeResourceType;
              return (
                <li key={id}>
                  <button
                    type="button"
                    aria-pressed={id === chart}
                    onClick={() => setPicked(id)}
                    className={`hud-touch w-full border-b border-edge px-1 py-1.5 text-left text-xs text-content-muted hover:bg-surface-3 ${id === chart ? 'bg-surface-3' : ''}`}
                  >
                    <span className="flex justify-between gap-2">
                      <span className="min-w-0 truncate text-content-primary">{RESOURCE_NAMES[id]}</span>
                      <span className="shrink-0 font-mono tabular-nums text-content-primary">
                        {formatPrice(price.lastPrice)} ₡ <span className={changeTone(price.priceChange24h)}>{formatPriceChange(price.priceChange24h)}</span>
                      </span>
                    </span>
                    <span className="flex justify-between gap-2">
                      <span>
                        от {formatPrice(price.lowPrice24h)} до {formatPrice(price.highPrice24h)}
                      </span>
                      <span className="shrink-0">продано {formatVolume(price.volume24h)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
