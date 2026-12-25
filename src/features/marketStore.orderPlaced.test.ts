/** Форма биржи после отправки: что остаётся в полях и что сказано игроку (bigplan 73). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { orderPlacedText } from './marketEscrow';
import { useMarketStore, type VaultOpResult } from './marketStore';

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
    expect(store().orderPlaced).toEqual({ text: 'Продажа «Сталь», 10 по 150 ₡: выставлена.', bought: null });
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

describe('Купленное сразу забирают из сообщения (bigplan 77)', () => {
  const buy = { orderFormType: 'buy' as const, orderFormPrice: '1', orderFormQuantity: '10' };
  const serveBuy = (filled: string) => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const post = init?.method === 'POST' && String(url).includes('/orders');
    const body = post
      ? { ok: true, order: { id: '1', type: 'buy', resource: 'steel', quantity: '10', quantityFilled: filled, pricePerUnit: '1', status: 'open' } }
      : { ok: true, orders: [], resources: [], credits: { resource: '__credits__', available: '5000', locked: '0' }, balances: [] };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  }));

  it('забирают столько, сколько исполнилось, а не сколько просили; из ждущей заявки забирать нечего', async () => {
    serveBuy('4');
    useMarketStore.setState(buy);
    expect(await store().createOrder()).toBe(true);
    expect(store().orderPlaced?.bought).toEqual({ resource: 'steel', amount: '4' });
    serveBuy('0');
    useMarketStore.setState(buy);
    await store().createOrder();
    expect(store().orderPlaced?.bought).toBeNull();
    expect((await store().takeBought()).ok).toBe(false);
  });

  it('забрали — кнопка уходит и написано, что пришло; не вышло — остаётся', async () => {
    const withdrawFromVault = vi.fn(async (): Promise<VaultOpResult> => ({ ok: false, message: 'Склад полон.' }));
    const real = store().withdrawFromVault;
    useMarketStore.setState({ withdrawFromVault, orderPlaced: { text: 'x', bought: { resource: 'steel', amount: '4' } } });
    expect((await store().takeBought()).ok).toBe(false);
    expect(store().orderPlaced?.bought).toEqual({ resource: 'steel', amount: '4' });
    withdrawFromVault.mockResolvedValue({ ok: true });
    await store().takeBought();
    expect(withdrawFromVault).toHaveBeenCalledWith('steel', '4');
    expect(store().orderPlaced).toEqual({ text: 'На складе базы: Сталь, 4.', bought: null });
    useMarketStore.setState({ withdrawFromVault: real });
  });
});

describe('Опрос биржи, пока вкладка открыта', () => {
  it('не поднимает общую загрузку и не стирает ошибку, а запоздавший ответ не подменяет книгу другого товара', async () => {
    const answers: ((resource: string) => void)[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => new Promise((resolve) => {
      const resource = String(url).split('/').at(-1)!;
      answers.push(() => resolve({ ok: true, status: 200, json: async () => ({ ok: true, orderBook: { resource, bids: [], asks: [], spread: '0' } }) }));
    })));
    useMarketStore.setState({ error: 'Не хватает кредитов', isLoading: false, orderBook: null });
    const late = store().fetchOrderBook('ore');
    const now = store().fetchOrderBook('ice');
    expect(store()).toMatchObject({ isLoading: false, error: 'Не хватает кредитов' });
    answers[1]('');
    await now;
    answers[0]('');
    await late;
    expect(store().orderBook?.resource).toBe('ice');
    useMarketStore.setState({ error: null });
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
