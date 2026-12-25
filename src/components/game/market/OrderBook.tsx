/**
 * Заявки других игроков на товар из формы (bigplan 73). Своего выбора товара у книги больше нет: два списка рядом
 * расходились, и цену подставляли от одного ресурса в заявку на другой.
 */

import { useEffect } from 'react';
import type { OrderType } from '../../../core/gameTypes.market';
import { levelOwner, type LevelOwner } from '../../../core/market/ownLevel';
import { useMarketStore } from '../../../features/marketStore';
import { formatPrice, formatVolume } from '../../../utils/marketApi';
import { RESOURCE_NAMES } from './resourceLabels';

const REFRESH_MS = 10_000;
const ROWS = 5;

interface Level {
  price: string;
  quantity: string;
  orderCount: number;
}

function Side({
  title,
  action,
  levels,
  tone,
  ownerOf,
  onPick,
}: {
  title: string;
  action: string;
  levels: readonly Level[];
  tone: 'accent' | 'info';
  ownerOf: (level: Level) => LevelOwner;
  onPick: (price: string) => void;
}) {
  const most = Math.max(...levels.map((l) => parseFloat(l.quantity)), 0) || 1;
  return (
    <div className="min-w-0">
      <div className={`mb-1 text-xs font-semibold ${tone === 'accent' ? 'text-accent' : 'text-info'}`}>{title}</div>
      {levels.length === 0 && <p className="py-2 text-xs text-content-muted">Никто.</p>}
      <div className="space-y-1">
        {levels.slice(0, ROWS).map((level, index) => {
          const owner = ownerOf(level);
          return (
            <button
              key={index}
              type="button"
              // Сам себе игрок не продаст: своя строка только показывает, где стоит заявка.
              disabled={owner === 'mine'}
              onClick={() => onPick(level.price)}
              aria-label={owner === 'mine' ? `Ваша заявка по ${formatPrice(level.price)} ₡` : `${action} по ${formatPrice(level.price)} ₡`}
              className="hud-touch relative w-full overflow-hidden rounded border border-edge px-1.5 py-1 text-xs enabled:hover:border-edge-strong"
            >
              <span
                aria-hidden="true"
                className={`absolute inset-y-0 left-0 ${tone === 'accent' ? 'bg-accent/15' : 'bg-info/15'}`}
                style={{ width: `${(parseFloat(level.quantity) / most) * 100}%` }}
              />
              <span className="relative flex justify-between font-mono tabular-nums">
                <span className="text-content-primary">
                  {formatPrice(level.price)} ₡
                  {owner !== 'others' && <span className="font-sans text-warning"> · {owner === 'mine' ? 'ваша' : 'и ваша'}</span>}
                </span>
                <span className="text-content-muted">{formatVolume(level.quantity)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function OrderBook() {
  // Узкие селекторы: книга перерисовывается только на своих данных.
  const book = useMarketStore((s) => s.orderBook);
  const resource = useMarketStore((s) => s.selectedResource);
  const fetchOrderBook = useMarketStore((s) => s.fetchOrderBook);
  const pick = useMarketStore((s) => s.fillOrderFormFromBook);
  const myOrders = useMarketStore((s) => s.myOrders);

  useEffect(() => {
    if (!resource) return;
    fetchOrderBook(resource);
    const timer = setInterval(() => fetchOrderBook(resource), REFRESH_MS);
    return () => clearInterval(timer);
  }, [resource, fetchOrderBook]);

  if (!resource) return null;
  // Пока грузится новая книга, в сторе ещё лежит прежняя: чужие цены под новым названием не показываем.
  const loaded = book?.resource === resource ? book : null;
  const owner = (side: OrderType) => (level: Level) => levelOwner(level, side, resource, myOrders);
  const empty = loaded !== null && loaded.bids.length === 0 && loaded.asks.length === 0;

  return (
    <section>
      <h3 className="mb-1.5 flex items-baseline justify-between gap-2 text-xs text-content-muted">
        <span className="text-sm font-semibold text-content-primary">Заявки игроков: {RESOURCE_NAMES[resource]}</span>
        {/* Спред — разница двух цен: с одной стороной книги его нет, а «0.00» читалось как «цены сошлись». */}
        {loaded && loaded.bids.length > 0 && loaded.asks.length > 0 && <span>разница цен {formatPrice(loaded.spread)} ₡</span>}
      </h3>
      {!loaded && <p className="text-xs text-content-muted">Загружаем…</p>}
      {/* Два «Нет» рядом не объясняли, биржа сломалась или заявок и правда нет (bigplan 71). */}
      {empty && (
        <p className="text-xs text-content-muted">
          Пока никто не покупает и не продаёт. Выставьте свою заявку: её увидят все, а кредиты или товар подождут в сейфе.
        </p>
      )}
      {loaded && !empty && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Side title="Покупают" action="Продать" levels={loaded.bids} tone="accent" ownerOf={owner('buy')} onPick={(price) => pick('sell', price)} />
            <Side title="Продают" action="Купить" levels={loaded.asks} tone="info" ownerOf={owner('sell')} onPick={(price) => pick('buy', price)} />
          </div>
          <p className="mt-1 text-xs text-content-muted">Нажмите на цену — она встанет в форму.</p>
        </>
      )}
    </section>
  );
}
