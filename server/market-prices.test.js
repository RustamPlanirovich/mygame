import { describe, expect, it } from 'vitest';
import { describeMarketPrice } from './market-prices.js';

/** Строка запроса: сделок нет, есть котировка симулятора. */
const row = (extra = {}) => ({
  resource: 'steel', reference_price: 15, sim_price: '22.8', sim_change_pct: '4',
  last_real: null, old_real: null, avg_price: null, high_price: null, low_price: null, total_volume: '0', ...extra,
});

describe('Какую цену показывает биржа (аудит 12.2026, п. 160)', () => {
  it('без свежих сделок — котировка и её изменение за сутки', () => {
    expect(describeMarketPrice(row())).toMatchObject({ lastPrice: '22.8', priceChange24h: 4, hasRealTrades: false });
  });

  it('свежая сделка важнее котировки; изменение — только между сделками', () => {
    expect(describeMarketPrice(row({ last_real: '30', old_real: '20' }))).toMatchObject({ lastPrice: '30', priceChange24h: 50, hasRealTrades: true });
    // Вчера сделок не было: сделку с котировкой не сравниваем.
    expect(describeMarketPrice(row({ last_real: '30' })).priceChange24h).toBe(4);
  });

  it('нет ни сделок, ни котировки — ориентир; нулей и NaN не бывает', () => {
    const empty = describeMarketPrice(row({ sim_price: null, sim_change_pct: null }));
    expect(empty).toMatchObject({ lastPrice: '15', avgPrice24h: '15', priceChange24h: 0, simPrice: null });
    expect(describeMarketPrice(row({ sim_price: 'NaN', sim_change_pct: 'NaN', last_real: '0' }))).toMatchObject({ lastPrice: '15', priceChange24h: 0 });
  });
});
