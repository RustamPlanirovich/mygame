/**
 * «Моя маржа» (Scens/19, этап 6): проданное минус купленное минус свои комиссии, чужие сделки и сделки вне окна не считаются.
 */
import { describe, expect, it } from 'vitest';
import { tradeMargin } from './tradeMargin';

const NOW = 10_000_000;
const H = 3_600_000;
const trade = (over: Partial<Parameters<typeof tradeMargin>[0][number]>) => ({
  buyerId: '2',
  sellerId: '1',
  totalAmount: '100',
  fee: '10',
  buyerFee: '4',
  sellerFee: '6',
  executedAt: NOW - 10 * 60_000,
  ...over,
});

describe('tradeMargin', () => {
  it('числа рядом складываются: проданное минус купленное минус комиссии — и есть итог', () => {
    const m = tradeMargin([trade({}), trade({ buyerId: '1', sellerId: '3', totalAmount: '50', buyerFee: '2', sellerFee: '1' })], '1', H, NOW);
    expect(m).toEqual({ sold: 100, bought: 50, fees: 8, margin: 42, count: 2 });
  });

  it('чужие сделки и сделки вне окна не считаются, без id — ноль', () => {
    const trades = [
      trade({ buyerId: '5', sellerId: '6' }),
      trade({ executedAt: NOW - 2 * H }),
      trade({ executedAt: NOW + 1 }),
    ];
    expect(tradeMargin(trades, '1', H, NOW).count).toBe(0);
    expect(tradeMargin([trade({})], null, H, NOW).count).toBe(0);
  });

  it('старый ответ без комиссий сторон делит fee пополам', () => {
    const m = tradeMargin([trade({ buyerFee: undefined, sellerFee: undefined })], '1', H, NOW);
    expect(m).toMatchObject({ sold: 100, fees: 5, margin: 95 });
  });
});
