/**
 * Числа прогноза считает модель рынка, языковая пишет только пояснения (аудит 12.2026, п. 169); её ответ
 * не доходит до игроков в непредсказуемой форме (п. 113), а запуск оракула переживает ошибку (п. 3).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  explainDividends,
  explainMarketPrediction,
  explainRecommendations,
  getLocalDividends,
  getLocalMarketPrediction,
  getLocalRecommendations,
  getOracleSourceStatus,
  runOracleUpdate,
  startAIOracle,
  stopAIOracle,
  UPDATE_INTERVAL_MS,
} from './ai-oracle.js';
import { STOCKS } from './market-sim/universe.js';

/** То, что делает с прогнозом AIAdvisor.tsx: именно эти строки роняли игру. */
const render = (p) => [
  (p.creditRatePrediction.predictedBaseRate * 100).toFixed(1),
  ...p.stockPredictions.map((s) => `${s.symbol} ${s.predictedChange.toFixed(1)} ${s.confidence.toFixed(2)}`),
];
/** Документ без текстов и времени: то, по чему игрок и автотрейдер принимают решения. */
const TEXT_KEYS = new Set(['reasoning', 'reason', 'marketNarrative', 'marketConditions', 'source', 'generatedAt']);
const numbers = (doc) => JSON.parse(JSON.stringify(doc, (key, value) => (TEXT_KEYS.has(key) ? undefined : value)));

describe('пояснения модели к готовому прогнозу', () => {
  const [first, second, third] = STOCKS.map((s) => s.id);

  it('прогноз: тексты берутся, а числа и направления — нет, даже если модель их прислала', () => {
    const local = getLocalMarketPrediction();
    const p = explainMarketPrediction(local, {
      overallSentiment: 'bullish',
      marketNarrative: ' Рынок ждёт новостей ',
      creditRate: 'Ставку держат',
      creditRatePrediction: { predictedBaseRate: 0.5, rateDirection: 'falling' },
      stocks: { [first]: 'Руда дорожает', [second]: 'Вырастет на 40%', [third]: { predictedChange: 900 }, 'нет такой': 'мимо' },
      stockPredictions: STOCKS.map((s) => ({ stockId: s.id, predictedDirection: 'up', predictedChange: 25, confidence: 1 })),
    });
    expect(numbers(p)).toEqual(numbers(local));
    expect(p.source).toBe('ai');
    expect(p.marketNarrative).toBe('Рынок ждёт новостей');
    expect(p.creditRatePrediction.reasoning).toBe('Ставку держат');
    expect(p.stockPredictions.map((s) => s.reasoning)).toEqual(['Руда дорожает', ...local.stockPredictions.slice(1).map((s) => s.reasoning)]);
    expect(() => render(p)).not.toThrow();
  });

  it('дивиденды и рекомендации: состав, порядок и уверенность — игры', () => {
    const dividends = getLocalDividends();
    const d = explainDividends(dividends, { stocks: { [first]: 'Прибыль растёт' }, dividendUpdates: [{ stockId: first, newYield: 0.06 }] });
    expect(numbers(d)).toEqual(numbers(dividends));
    expect(d.dividendUpdates.find((x) => x.stockId === first).reason).toBe('Прибыль растёт');

    const advice = getLocalRecommendations();
    const { targetId } = advice.balanced[0];
    const r = explainRecommendations(advice, {
      balanced: { [targetId]: 'Спокойный рост' },
      aggressive: [{ type: 'buy_stock', targetId: first, confidence: 1 }],
    });
    expect(numbers(r)).toEqual(numbers(advice));
    expect(r.balanced[0].reasoning).toBe('Спокойный рост');
    expect(r.conservative).toEqual(advice.conservative);
  });

  it('ни одного годного пояснения — ответ негоден', () => {
    for (const answer of [null, [], 'текст', {}, { stocks: 'нет' }, { stocks: { [first]: '' }, marketNarrative: 'Рост 5%' }]) {
      expect(() => explainMarketPrediction(getLocalMarketPrediction(), answer)).toThrow('не разобран');
      expect(() => explainDividends(getLocalDividends(), answer)).toThrow('не разобран');
      expect(() => explainRecommendations(getLocalRecommendations(), answer)).toThrow('не разобран');
    }
  });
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

  /** Цикл оракула с подменённым DeepSeek: что ушло в запросах и что легло в базу. */
  async function cycle(answer) {
    silence();
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-key');
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: answer } }], usage: {} }) }));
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
    return { saved, requests: fetchMock.mock.calls.map(([, init]) => init) };
  }

  it('кривой ответ DeepSeek: в базу уходит локальный прогноз, запрос идёт с таймаутом', async () => {
    const { saved, requests } = await cycle('{"stockPredictions":[{"stockId":"ores"}]}');
    expect(requests[0].signal).toBeInstanceOf(AbortSignal);
    for (const type of ['market_prediction', 'dividends', 'recommendations']) expect(saved[type].source).toBe('local');
    expect(() => render(saved.market_prediction)).not.toThrow();
    expect(getOracleSourceStatus().perType.market_prediction).toBe('local');
  });

  it('с ключом игроки получают те же числа, что и без него; DeepSeek узнаёт готовый прогноз', async () => {
    const id = STOCKS[0].id;
    const { saved, requests } = await cycle(JSON.stringify({
      stocks: { [id]: 'Пояснение' }, marketNarrative: 'Обзор', marketConditions: 'Условия',
      stockPredictions: STOCKS.map((s) => ({ stockId: s.id, predictedDirection: 'up', predictedChange: 20, confidence: 1 })),
      // Осторожному в этот час может быть нечего посоветовать — поясняем того, кому есть что.
      aggressive: { [getLocalRecommendations().aggressive[0].targetId]: 'Надёжно' },
    }));
    expect(Object.values(saved).map((doc) => doc.source)).toEqual(['ai', 'ai', 'ai']);
    expect(numbers(saved.market_prediction)).toEqual(numbers(getLocalMarketPrediction()));
    expect(numbers(saved.dividends)).toEqual(numbers(getLocalDividends()));
    expect(numbers(saved.recommendations)).toEqual(numbers(getLocalRecommendations()));
    expect(saved.market_prediction.stockPredictions[0].reasoning).toBe('Пояснение');
    const prompt = JSON.parse(requests[0].body).messages.at(-1).content;
    expect(prompt).toContain(`"predictedDirection":"${getLocalMarketPrediction().stockPredictions[0].predictedDirection}"`);
  });
});
