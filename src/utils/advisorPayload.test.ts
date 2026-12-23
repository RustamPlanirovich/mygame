/** Кривой ответ модели не роняет игру (аудит 12.2026, п. 113). */
import { describe, expect, it } from 'vitest';
import { normalizeDividends, normalizeMarketAnalysis, normalizeRecommendations, toNumber } from './advisorPayload';

describe('числа', () => {
  it('понимает то, чем модель заменяет число', () => {
    expect(toNumber('+3%')).toBe(3);
    expect(toNumber('−2,5 %')).toBe(-2.5);
    expect(toNumber('1e+21')).toBe(1e21);
    expect(toNumber(4)).toBe(4);
  });

  it('остальное — не число', () => {
    for (const bad of ['около 3', '', null, undefined, NaN, Infinity, {}, [3]]) expect(toNumber(bad)).toBeNull();
  });
});

describe('прогноз рынка', () => {
  it('любой мусор вместо ответа даёт пустой анализ, который можно нарисовать', () => {
    for (const bad of [null, undefined, 'ошибка', 42, [], {}, { stockPredictions: 'нет', creditRatePrediction: 'рост' }]) {
      const a = normalizeMarketAnalysis(bad);
      expect(a.topBuyRecommendations).toEqual([]);
      expect(a.creditRatePrediction.predictedBaseRate.toFixed(1)).toBe('0.1');
      expect(typeof a.marketNarrative).toBe('string');
    }
  });

  it('строка со строкой вместо числа чинится, негодная — выпадает, остальные остаются', () => {
    const a = normalizeMarketAnalysis({
      overallSentiment: 'bullish',
      creditRatePrediction: { predictedBaseRate: '9%', rateDirection: 'rising' },
      stockPredictions: [
        { stockId: 'nova', symbol: 'NOVA', predictedDirection: 'up', confidence: '75%', predictedChange: '+3%' },
        { stockId: 'ores', predictedDirection: 'up', confidence: 0.9 },
        null,
        { stockId: 'mech', predictedDirection: 'down', confidence: 60, predictedChange: -1.2 },
      ],
    });
    expect(a.topBuyRecommendations.map((p) => [p.symbol, p.predictedChange, p.confidence])).toEqual([['NOVA', 3, 0.75]]);
    expect(a.topSellRecommendations.map((p) => [p.symbol, p.predictedChange, p.confidence])).toEqual([['MECH', -1.2, 0.6]]);
    expect(a.creditRatePrediction.predictedBaseRate).toBeCloseTo(0.09);
  });
});

describe('рекомендации', () => {
  it('неизвестный тип и совет без цели отбрасываются', () => {
    const recs = normalizeRecommendations([
      { type: 'buy_stock', targetId: 'ores', amount: '5000', confidence: 0.55, reasoning: 'Дёшево' },
      { type: 'hold', targetId: 'ores' },
      { type: 'sell_stock' },
      { type: 'sell_fund', targetId: 'stable_index', amount: 'всё', confidence: null, reasoning: {} },
      'купи акции',
    ]);
    expect(recs.map((r) => [r.type, r.targetId, r.amount, r.confidence, r.reasoning])).toEqual([
      ['buy_stock', 'ores', '5000', 0.55, 'Дёшево'],
      ['sell_fund', 'stable_index', undefined, 0.5, ''],
    ]);
    expect(normalizeRecommendations({ balanced: [] })).toEqual([]);
  });
});

describe('дивиденды', () => {
  it('ставка — число в пределах потолка', () => {
    expect(
      normalizeDividends([
        { stockId: 'ores', newYield: 0.03, change: 'increased', reason: 'Рост' },
        { stockId: 'mech', newYield: 7 },
        { stockId: 'dark', newYield: 'высокая' },
        { newYield: 0.01 },
      ]).map((d) => [d.stockId, d.newYield, d.change]),
    ).toEqual([['ores', 0.03, 'increased'], ['mech', 0.06, 'unchanged']]);
    expect(normalizeDividends('нет')).toEqual([]);
  });
});
