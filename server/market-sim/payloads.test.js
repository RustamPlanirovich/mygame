/**
 * Советник не спорит сам с собой (bigplan 77): «настроение: бычье» стояло над «на рынке боковик», а «купить» — рядом с
 * «ожидаемое движение −0.0%».
 */
import { describe, expect, it } from 'vitest';
import { buildSnapshot, coldStartState, stepTick } from './engine.js';
import { buildAll } from './payloads.js';
import { REGIME_RU } from './regime.js';

const PROFILES = ['conservative', 'balanced', 'aggressive'];

/** Снимки рынка раз в шесть часов: за две недели на трёх рынках встречаются все состояния. */
function* snapshots() {
  for (const seed of [7, 1169923555, 42]) {
    let state = coldStartState(seed, 0, 0);
    for (let tick = 1; tick <= 288 * 14; tick++) {
      state = stepTick(state, tick, seed);
      if (tick % 72 === 0) yield buildSnapshot(state);
    }
  }
}

describe('советы и обзор рынка', () => {
  const all = [...snapshots()].map((snap) => ({ snap, ...buildAll(snap) }));

  it('покупать советуют только то, что вырастет, — и советы при этом не кончаются', () => {
    let withBuys = 0;
    for (const { snap, recommendations } of all) {
      const pct = (r) => (r.type.endsWith('fund')
        ? snap.funds.find((f) => f.id === r.targetId).pct
        : snap.stocks.find((s) => s.id === r.targetId).forecast.pct);
      for (const profile of PROFILES) {
        const buys = recommendations[profile].filter((r) => r.type.startsWith('buy'));
        for (const buy of buys) {
          expect(pct(buy)).toBeGreaterThan(0);
          expect(buy.reasoning).not.toMatch(/[-+]0\.00%/);
        }
        if (buys.length > 0) withBuys++;
      }
    }
    expect(withBuys / (all.length * PROFILES.length)).toBeGreaterThan(0.8);
  });

  it('настроение — то же, что в обзоре', () => {
    const seen = new Set();
    for (const { snap, marketPrediction } of all) {
      const expected = { bull: 'bullish', melt_up: 'bullish', bear: 'bearish', crisis: 'bearish', sideways: 'neutral' }[snap.regime];
      expect([snap.regime, marketPrediction.overallSentiment]).toEqual([snap.regime, expected]);
      expect(marketPrediction.marketNarrative).toContain(REGIME_RU[snap.regime]);
      seen.add(marketPrediction.overallSentiment);
    }
    expect(seen.size).toBe(3);
  });

  it('в текстах нет слов, которых игроку никто не объяснял', () => {
    const texts = all.flatMap(({ marketPrediction, dividends, recommendations }) => [
      marketPrediction.marketNarrative,
      marketPrediction.creditRatePrediction.reasoning,
      dividends.marketConditions,
      ...marketPrediction.stockPredictions.map((p) => p.reasoning),
      ...dividends.dividendUpdates.map((d) => d.reason),
      ...PROFILES.flatMap((p) => recommendations[p].map((r) => r.reasoning)),
    ]);
    expect(texts.filter((t) => /бета|боковик|ширина рынка|волатильн|бычий|медвежий|эйфори|марж/i.test(t))).toEqual([]);
  });
});
