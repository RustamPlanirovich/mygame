/** Форма биржи после отправки: что остаётся в полях и что сказано игроку (bigplan 73). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { orderPlacedText } from './marketEscrow';
import { useMarketStore } from './marketStore';

const store = () => useMarketStore.getState();

/** Сервер: в сейфе есть сталь, заявка исполнена на `filled`; `refuse` — отказ. */
function serve(filled: string, refuse?: string) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const post = init?.method === 'POST' && String(url).includes('/orders');
    const body = post
      ? refuse
        ? { ok: false, error: refuse }
        : { ok: true, order: { id: '1', type: 'sell', resource: 'steel', quantity: '10', quantityFilled: filled, pricePerUnit: '150', status: 'open' } }
      : { ok: true, orders: [], credits: { resource: '__credits__', available: '0', locked: '0' }, balances: [{ resource: 'steel', available: '100', locked: '0' }] };
    return { ok: !(post && refuse), status: post && refuse ? 400 : 200, json: async () => body, text: async () => JSON.stringify(body) };
  }));
}

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  store().resetOrderForm();
  useMarketStore.setState({ orderFormType: 'sell', orderFormResource: 'steel', orderFormQuantity: '10', orderFormPrice: '150' });
});
afterEach(() => vi.unstubAllGlobals());

describe('Заявка из формы', () => {
  it('после отправки пустеет только количество: сторона, ресурс и цена остаются', async () => {
    serve('0');
    const sent = await store().createOrder();
    expect(store().error).toBeNull();
    expect(sent).toBe(true);
    expect(store()).toMatchObject({ orderFormType: 'sell', orderFormResource: 'steel', orderFormPrice: '150', orderFormQuantity: '' });
    expect(store().orderPlaced).toBe('Продажа «Сталь», 10 по 150 ₡: выставлена.');
  });

  it('сообщение уходит, как только игрок начал следующую заявку', async () => {
    serve('0');
    await store().createOrder();
    store().setOrderFormQuantity('5');
    expect(store().orderPlaced).toBeNull();
  });

  it('после отказа поля целы, а сообщения об успехе нет', async () => {
    serve('0', 'INSUFFICIENT_VAULT_BALANCE');
    expect(await store().createOrder()).toBe(false);
    expect(store()).toMatchObject({ orderFormQuantity: '10', orderFormPrice: '150', orderPlaced: null });
    expect(store().error).toBeTruthy();
  });
});

describe('Что стало с заявкой', () => {
  const order = { type: 'sell' as const, quantity: '10', pricePerUnit: '150' };

  it('исполнена сразу, частью или ждёт', () => {
    expect(orderPlacedText({ ...order, quantityFilled: '10' }, 'Сталь')).toBe('Продажа «Сталь», 10 по 150 ₡: исполнена сразу, кредиты уже в сейфе биржи.');
    expect(orderPlacedText({ ...order, type: 'buy', quantityFilled: '10' }, 'Сталь')).toBe('Покупка «Сталь», 10 по 150 ₡: исполнена сразу, товар уже в сейфе биржи.');
    expect(orderPlacedText({ ...order, quantityFilled: '4' }, 'Сталь')).toBe('Продажа «Сталь», 10 по 150 ₡: 4 исполнено сразу, 6 ждёт в книге.');
    expect(orderPlacedText(order, 'Сталь')).toBe('Продажа «Сталь», 10 по 150 ₡: выставлена.');
  });
});
