/** Мои заявки: активные — под книгой, на том же экране, где их выставляют; завершённые — в «Истории» (bigplan 73). */

import { useEffect } from 'react';
import { useMarketStore } from '../../../features/marketStore';
import { askConfirm } from '../../../features/confirmStore';
import { formatTimeLeft } from '../../../features/marketEscrow';
import { formatPrice, formatVolume } from '../../../utils/marketApi';
import { Fold, Meter } from '../../ui';
import { vaultResourceName } from './resourceLabels';
import { shortDateTime } from './shortDate';

const ACTIVE = ['open', 'partial'];
/** Заявку исполняет другой игрок: без опроса «исполнено 0 из 100» стояло, пока вкладку не откроют заново. */
const REFRESH_MS = 15_000;

const STATUS: Readonly<Record<string, { text: string; color: string }>> = {
  filled: { text: 'исполнена', color: 'text-accent' },
  cancelled: { text: 'отменена', color: 'text-content-muted' },
  expired: { text: 'срок вышел', color: 'text-warning' },
};

const sideOf = (type: string) => (type === 'buy' ? 'Покупка' : 'Продажа');
const toneOf = (type: string) => (type === 'buy' ? 'text-info' : 'text-accent');

function useMyOrders() {
  const orders = useMarketStore((s) => s.myOrders);
  const fetchMyOrders = useMarketStore((s) => s.fetchMyOrders);
  useEffect(() => {
    void fetchMyOrders();
    const timer = setInterval(() => void fetchMyOrders(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [fetchMyOrders]);
  return orders;
}

export function MyActiveOrders() {
  const orders = useMyOrders().filter((o) => ACTIVE.includes(o.status));
  const cancelOrder = useMarketStore((s) => s.cancelOrder);
  const loaded = useMarketStore((s) => s.myOrdersLoaded);

  const cancel = async (id: string) => {
    if (await askConfirm({ title: 'Отменить заявку?', message: 'Неисполненный остаток вернётся в сейф биржи.', confirmText: 'Отменить заявку', cancelText: 'Оставить' })) {
      await cancelOrder(id);
    }
  };

  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold text-content-primary">Мои заявки</h3>
      {orders.length === 0 && (
        <p className="text-xs text-content-muted">{loaded ? 'Нет ни одной — выставьте первую в форме выше.' : 'Загружаем…'}</p>
      )}
      <ul>
        {orders.map((order) => {
          const total = parseFloat(order.quantity);
          const filled = parseFloat(order.quantityFilled);
          return (
            <li key={order.id} className="flex items-center gap-2 border-b border-edge py-1.5 last:border-0">
              <div className="min-w-0 flex-1 text-xs text-content-muted">
                <div className="text-content-primary">
                  <span className={toneOf(order.type)}>{sideOf(order.type)}</span> {vaultResourceName(order.resource)} по{' '}
                  {formatPrice(order.pricePerUnit)} ₡
                </div>
                <div>
                  исполнено {formatVolume(order.quantityFilled)} из {formatVolume(order.quantity)} · ещё{' '}
                  {formatTimeLeft(order.expiresAt, Date.now())}
                </div>
                {filled > 0 && <Meter value={filled} max={total} className="mt-1" />}
              </div>
              <button type="button" className="btn hud-touch shrink-0 text-xs" onClick={() => void cancel(order.id)}>
                Отменить
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function MyClosedOrders() {
  const orders = useMyOrders().filter((o) => !ACTIVE.includes(o.status));
  return (
    <Fold title="Завершённые заявки" note={orders.length}>
      {orders.length === 0 && <p className="text-xs text-content-muted">Пока нет.</p>}
      <ul>
        {orders.slice(0, 20).map((order) => {
          const status = STATUS[order.status];
          return (
            <li key={order.id} className="border-b border-edge py-1.5 text-xs text-content-muted last:border-0">
              <div className="flex justify-between gap-2">
                <span className="min-w-0 text-content-primary">
                  <span className={toneOf(order.type)}>{sideOf(order.type)}</span> {vaultResourceName(order.resource)} по{' '}
                  {formatPrice(order.pricePerUnit)} ₡
                </span>
                {status && <span className={`shrink-0 ${status.color}`}>{status.text}</span>}
              </div>
              {formatVolume(order.quantityFilled)} из {formatVolume(order.quantity)} · {shortDateTime(order.createdAt)}
            </li>
          );
        })}
      </ul>
    </Fold>
  );
}
