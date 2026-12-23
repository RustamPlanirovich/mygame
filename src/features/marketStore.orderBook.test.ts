import { beforeEach, describe, expect, it } from 'vitest';
import { useMarketStore } from './marketStore';
import type { OrderBookDTO } from '../core/gameTypes.market';

const book = (resource: OrderBookDTO['resource']): OrderBookDTO => ({
  resource, spread: '1', bids: [{ price: '29', quantity: '5', orderCount: 1 }], asks: [{ price: '30', quantity: '5', orderCount: 1 }],
});

describe('Клик в книге ордеров (аудит 12.2026, п. 194)', () => {
  beforeEach(() => useMarketStore.getState().resetOrderForm());

  it('переносит в форму и цену, и ресурс этой книги', () => {
    useMarketStore.setState({ orderBook: book('titanium'), selectedResource: 'titanium', orderFormResource: 'steel', orderFormQuantity: '40' });
    useMarketStore.getState().fillOrderFormFromBook('buy', '30');
    expect(useMarketStore.getState()).toMatchObject({ orderFormType: 'buy', orderFormPrice: '30', orderFormResource: 'titanium', orderFormQuantity: '40' });
  });

  it('пока грузится другая книга, ресурс берётся у показанной: цена её', () => {
    useMarketStore.setState({ orderBook: book('titanium'), selectedResource: 'oil', orderFormResource: null });
    useMarketStore.getState().fillOrderFormFromBook('sell', '29');
    expect(useMarketStore.getState()).toMatchObject({ orderFormType: 'sell', orderFormResource: 'titanium' });
  });

  it('без книги и выбора ресурс в форме не затирается', () => {
    useMarketStore.setState({ orderBook: null, selectedResource: null, orderFormResource: 'steel' });
    useMarketStore.getState().fillOrderFormFromBook('sell', '1');
    expect(useMarketStore.getState().orderFormResource).toBe('steel');
  });
});
