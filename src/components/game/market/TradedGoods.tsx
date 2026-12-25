/**
 * «Сейчас торгуют» — товары, на которые есть заявки, с лучшими ценами (bigplan 77).
 *
 * Товаров полсотни, а книга открывается на одном: биржа с заявками на четыре товара выглядела пустой, и найти их можно
 * было, только перебирая список по одному.
 */
import { useEffect, useState } from 'react';
import type { TradeResourceType } from '../../../core/gameTypes.market';
import { useMarketStore } from '../../../features/marketStore';
import { formatPrice } from '../../../utils/marketApi';
import { RESOURCE_NAMES } from './resourceLabels';

const REFRESH_MS = 30_000;
/** Три ряда по два: дальше список вытеснил бы с телефона саму форму. */
const SHOWN = 6;

export function TradedGoods({ onPick }: { onPick: (good: TradeResourceType) => void }) {
  const goods = useMarketStore((s) => s.tradedGoods);
  const fetchTradedGoods = useMarketStore((s) => s.fetchTradedGoods);
  const selected = useMarketStore((s) => s.orderFormResource);
  const [all, setAll] = useState(false);

  useEffect(() => {
    void fetchTradedGoods();
    const timer = setInterval(() => void fetchTradedGoods(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [fetchTradedGoods]);

  if (!goods) return null;
  if (goods.length === 0) return <p className="text-xs text-content-muted">Сейчас заявок нет ни на один товар — выставьте первую.</p>;
  const shown = all ? goods : goods.slice(0, SHOWN);
  return (
    <section className="space-y-1">
      <h3 className="text-xs text-content-muted">Сейчас торгуют:</h3>
      <div className="grid grid-cols-2 gap-1">
        {shown.map(({ resource, bid, ask }) => (
          <button
            key={resource}
            type="button"
            aria-pressed={resource === selected}
            onClick={() => onPick(resource)}
            className={`hud-touch flex min-w-0 items-center justify-between gap-1.5 rounded border px-2 py-1 text-left text-xs hover:border-edge-strong ${
              resource === selected ? 'border-info bg-info/10' : 'border-edge'
            }`}
          >
            <span className="min-w-0 break-words text-content-primary">{RESOURCE_NAMES[resource]}</span>
            <span className="shrink-0 text-right tabular-nums text-content-muted">
              {bid !== null && (
                <span className="block">
                  покупают <span className="font-mono text-accent">{formatPrice(bid)}</span>
                </span>
              )}
              {ask !== null && (
                <span className="block">
                  продают <span className="font-mono text-info">{formatPrice(ask)}</span>
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
      {goods.length > SHOWN && (
        <button type="button" className="btn btn-ghost hud-touch text-xs" onClick={() => setAll((v) => !v)}>
          {all ? 'Свернуть' : `Ещё ${goods.length - SHOWN}`}
        </button>
      )}
    </section>
  );
}
