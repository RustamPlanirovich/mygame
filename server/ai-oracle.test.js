/**
 * Ответ модели не доходит до игроков в непредсказуемой форме (аудит 12.2026, п. 113), а запуск
 * оракула переживает ошибку (п. 3).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getOracleSourceStatus,
  normalizeDividends,
  normalizeMarketPrediction,
  normalizeRecommendations,
  runOracleUpdate,
  startAIOracle,
  stopAIOracle,
  UPDATE_INTERVAL_MS,
} from './ai-oracle.js';
import { STOCKS } from './market-sim/universe.js';

const fallback = {
  creditRatePrediction: { predictedBaseRate: 0.09, rateDirection: 'stable', reasoning: 'запас' },
  marketNarrative: 'запас',
  marketConditions: 'запас',
  conservative: ['запас-к'], balanced: ['запас-б'], aggressive: ['запас-а'],
};
const goodStocks = () => STOCKS.map((s) => ({ stockId: s.id, symbol: 'ЧУЖОЙ', predictedDirection: 'up', confidence: 0.7, predictedChange: 1.5, reasoning: 'рост' }));

/** То, что делает с прогнозом AIAdvisor.tsx: именно эти строки роняли игру. */
const render = (p) => [
  (p.creditRatePrediction.predictedBaseRate * 100).toFixed(1),
  ...p.stockPredictions.map((s) => `${s.symbol} ${s.predictedChange.toFixed(1)} ${s.confidence.toFixed(2)}`),
];

describe('прогноз рынка', () => {
  it('битые записи отброшены, числа приведены и ограничены, панель рисуется', () => {
    const stocks = goodStocks();
    delete stocks[0].predictedChange;
    stocks[1].predictedChange = null;
    stocks[2].predictedChange = '2.5';
    stocks[3].predictedChange = 900;
    stocks[4].confidence = 75;
    stocks[5].predictedDirection = 'вверх';
    const p = normalizeMarketPrediction(
      { overallSentiment: 'эйфория', stockPredictions: [...stocks, null, 'x', { stockId: 'нет такой', predictedChange: 1, confidence: 1 }, stocks[6]] },
      fallback
    );
    expect(() => render(p)).not.toThrow();
    expect(p.stockPredictions).toHaveLength(STOCKS.length - 2);
    const byId = Object.fromEntries(p.stockPredictions.map((s) => [s.stockId, s]));
    expect(byId[STOCKS[2].id]).toMatchObject({ predictedChange: 2.5, symbol: STOCKS[2].symbol });
    expect(byId[STOCKS[3].id].predictedChange).toBe(25);
    expect(byId[STOCKS[4].id].confidence).toBe(1);
    expect(byId[STOCKS[5].id].predictedDirection).toBe('up');
    expect(p).toMatchObject({ overallSentiment: 'neutral', marketNarrative: 'запас', creditRatePrediction: fallback.creditRatePrediction });
  });

  it('ответ без половины бумаг целиком негоден', () => {
    for (const raw of [null, {}, [], { stockPredictions: 'нет' }, { stockPredictions: goodStocks().slice(0, 3) }]) {
      expect(() => normalizeMarketPrediction(raw, fallback)).toThrow('не разобран');
    }
  });
});

it('дивиденды: потолок 6 %, негодные записи отброшены', () => {
  const list = STOCKS.map((s) => ({ stockId: s.id, newYield: 0.5, change: 'выросли', reason: 5 }));
  list[0].newYield = 'много';
  const d = normalizeDividends({ dividendUpdates: list }, fallback);
  expect(d.dividendUpdates).toHaveLength(STOCKS.length - 1);
  expect(d.dividendUpdates[0]).toMatchObject({ newYield: 0.06, change: 'unchanged', reason: '' });
  expect(d.marketConditions).toBe('запас');
});

it('рекомендации: только известные бумаги и действия, пустой профиль берётся из запаса', () => {
  const r = normalizeRecommendations(
    {
      conservative: [
        { type: 'buy_stock', targetId: STOCKS[0].id, confidence: 0.8, reasoning: 'да' },
        { type: 'buy_stock', targetId: 'stable_index', confidence: 0.8 },
        { type: 'buy_moon', targetId: STOCKS[0].id, confidence: 0.8 },
        { type: 'sell_stock', targetId: STOCKS[1].id },
        { type: 'buy_stock', confidence: 0.5 },
      ],
      balanced: 'нет',
    },
    fallback
  );
  expect(r.conservative).toEqual([{ type: 'buy_stock', targetId: STOCKS[0].id, reasoning: 'да', confidence: 0.8, priority: 1 }]);
  expect(r.balanced).toBe(fallback.balanced);
  expect(r.aggressive).toBe(fallback.aggressive);
});

describe('работа оракула', () => {
  afterEach(() => {
    stopAIOracle();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const silence = () => {
    for (const method of ['log', 'warn', 'error']) vi.spyOn(console, method).mockImplementation(() => {});
  };

  it('сбой на старте не выключает оракула до перезапуска: следующая попытка по таймеру', async () => {
    silence();
    vi.useFakeTimers();
    let broken = true;
    const query = vi.fn(async (sql) => {
      if (broken) throw new Error('таблица занята');
      return { rows: /pg_try_advisory_lock/.test(sql) ? [{ locked: false, pg_try_advisory_lock: false }] : [], rowCount: 0 };
    });
    const pool = { query, connect: async () => ({ query, release() {} }) };
    await expect(startAIOracle(pool)).rejects.toThrow('таблица занята');
    broken = false;
    query.mockClear();
    await vi.advanceTimersByTimeAsync(UPDATE_INTERVAL_MS + 1);
    expect(query.mock.calls.some(([sql]) => sql.includes('CREATE TABLE IF NOT EXISTS ai_oracle_data'))).toBe(true);
  });

  it('кривой ответ DeepSeek: в базу уходит локальный прогноз, запрос идёт с таймаутом', async () => {
    silence();
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '{"stockPredictions":[{"stockId":"ores"}]}' } }], usage: {} }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const saved = {};
    const pool = {
      query: async (sql, params) => {
        if (/INSERT INTO ai_oracle_data/.test(sql)) saved[params[0]] = JSON.parse(params[1]);
        return { rows: [], rowCount: 0 };
      },
      connect: async () => ({ query: async () => ({ rows: [{}], rowCount: 1 }), release() {} }),
    };
    await runOracleUpdate(pool);
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(saved.market_prediction.source).not.toBe('ai');
    expect(() => render(saved.market_prediction)).not.toThrow();
    expect(saved.dividends.source).not.toBe('ai');
    expect(getOracleSourceStatus().perType.market_prediction).not.toBe('ai');
  });
});
