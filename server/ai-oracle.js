/**
 * AI Oracle - Централизованный модуль генерации рыночных данных
 *
 * Числа, направления и выбор бумаг — ВСЕГДА из локального генератора server/market-sim, того же, что
 * двигает цены (source: 'local'). Упал он — статический запас (source: 'fallback').
 * DeepSeek, если задан DEEPSEEK_API_KEY, пишет к готовому прогнозу пояснения (source: 'ai').
 *
 * ПОЧЕМУ НЕ НАОБОРОТ (аудит 12.2026, п. 169). Раньше с ключом модель придумывала и сами прогнозы. О том,
 * куда пойдёт цена, она не знает ничего, а генератор знает: он её и считает. Платный совет был хуже
 * бесплатного, и по нему же торговали автотрейдер и офлайн-торговля.
 *
 * Отсутствие ключа — НОРМАЛЬНЫЙ режим работы, а не ошибка: в ai_oracle_logs
 * такие циклы больше не пишутся как FAILURE.
 *
 * Результаты кэшируются в ai_oracle_data (одна строка на data_type).
 */

import {
  stepMarketSim,
  getSnapshot,
  localMarketPrediction,
  localDividends,
  localRecommendations,
} from './market-sim/index.js';
import { STOCKS, FUNDS, SECTOR_RU } from './market-sim/universe.js';
import { withAdvisoryLock } from './market-sim/persistence.js';
import { describeError } from './error-detail.js';

const AI_CONFIG = {
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  maxTokens: 2000,
  temperature: 0.7,
  /*
   * Предел на один ответ (аудит 12.2026, п. 93). Без него зависшее соединение держало весь цикл, а
   * вместе с ним соединение с базой под advisory-локом: оракул молчал до перезапуска сервера.
   */
  timeoutMs: Number(process.env.DEEPSEEK_TIMEOUT_MS) || 60_000,
};

// Интервал обновления: 1 час
const UPDATE_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Ключ advisory-lock: один цикл оракула на всю БД, а не на процесс.
 *
 * Флага `oracleRunning` для этого недостаточно: это обычная переменная в памяти процесса,
 * поэтому два процесса против одной БД (PM2 cluster, второй инстанс во время reload, запущенный
 * рядом `npm run dev:api`) о ней ничего не знают. Цена промаха тут не «лишняя работа»: цикл
 * платно ходит в DeepSeek (до MAX_REQUESTS_PER_CYCLE запросов) и перезаписывает одни и те же
 * строки ai_oracle_data, так что параллельные циклы дают двойной счёт от провайдера и гонку
 * записи, в которой побеждает тот, кто закончил позже.
 *
 * Именно pg_try_advisory_lock, а не гейт по NODE_APP_INSTANCE === 0: лок отпускается сам при
 * обрыве соединения, поэтому смерть конкретного воркера не оставляет оракул без обновлений,
 * а во время reload перекрывающиеся старый и новый воркеры не тикают вдвоём.
 *
 * Значение не должно совпадать с MARKET_LOCK_KEY и MARKET_SIM_LOCK_KEY — это одно
 * пространство ключей на всю базу.
 */
const AI_ORACLE_LOCK_KEY = 0x41494f52; // 'AIOR'

// Максимум запросов к DeepSeek за один цикл
const MAX_REQUESTS_PER_CYCLE = 5;

/** Последний использованный источник по каждому типу данных (для /api/ai/status). */
const lastSources = {
  market_prediction: null,
  dividends: null,
  recommendations: null,
};
let lastCycleAt = null;

// ==========================================
// ПРОМПТЫ (генерируются из server/market-sim/universe.js —
// один источник правды, поэтому «xeno -> dark» правится в одном месте)
// ==========================================

const VOLATILITY_RU = {
  low: 'низкая волатильность',
  medium: 'средняя волатильность',
  high: 'высокая волатильность',
  very_high: 'очень высокая волатильность',
  extreme: 'экстремальная волатильность',
};

const RISK_RU = {
  1: 'минимальный риск',
  2: 'низкий риск',
  3: 'средний риск',
  4: 'высокий риск',
  5: 'очень высокий риск',
};

function buildSystemPrompt() {
  const stockLines = STOCKS.map(
    (s) => `- ${s.symbol} (${s.name}) - ${SECTOR_RU[s.sector]}, ${VOLATILITY_RU[s.volatility]}`
  ).join('\n');
  const fundLines = FUNDS.map(
    (f) => `- ${f.id} - ${f.name}, ${RISK_RU[f.riskLevel] || 'средний риск'}`
  ).join('\n');

  return `Ты - финансовый обозреватель в космической игре. Прогноз и рекомендации уже посчитаны игрой.
Твоя задача - коротко и живо объяснить их игроку на русском языке. Отвечай ТОЛЬКО в формате JSON без markdown.

Акции в игре (${STOCKS.length}):
${stockLines}

Фонды:
${fundLines}

Правила:
- не спорь с посчитанным: направление, ставки и советы менять нельзя, твои пояснения должны им соответствовать;
- не пиши чисел и процентов: игра показывает их сама, а текст с цифрами будет отброшен;
- одно пояснение - одно короткое предложение.`;
}

const FINANCE_SYSTEM_PROMPT = buildSystemPrompt();

/**
 * Краткая сводка состояния симуляции — даём её DeepSeek как контекст,
 * чтобы AI-прогноз опирался на те же реальные цены, что видят игроки.
 */
function simContext() {
  const snap = getSnapshot();
  if (!snap) return '';
  const prices = snap.stocks
    .map((s) => `${s.symbol}=${s.price.toFixed(2)} (${s.dayChange >= 0 ? '+' : ''}${s.dayChange.toFixed(1)}%)`)
    .join(', ');
  const events = snap.events
    .filter((e) => e.phase !== 'done')
    .map((e) => `${e.headline} [${e.phase}]`)
    .join('; ');
  return `\n\nТекущее состояние рынка (данные сервера): режим=${snap.regime}, ` +
    `базовая ставка=${(snap.baseRate * 100).toFixed(2)}%, растут ${snap.upCount} из ${snap.total}.\n` +
    `Цены: ${prices}.` +
    (events ? `\nАктивные события: ${events}.` : '');
}

/**
 * Вызов DeepSeek API
 */
async function callDeepSeek(apiKey, prompt, systemPrompt = null) {
  const startTime = Date.now();
  const messages = [];

  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }

  messages.push({ role: 'user', content: prompt });

  const response = await fetch(`${AI_CONFIG.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: AI_CONFIG.model,
      messages,
      max_tokens: AI_CONFIG.maxTokens,
      temperature: AI_CONFIG.temperature,
    }),
    // Второй сигнал — остановка сервера: иначе pool.end() ждал бы ответа провайдера.
    signal: AbortSignal.any([AbortSignal.timeout(AI_CONFIG.timeoutMs), stopRequests.signal]),
  });

  const duration = Date.now() - startTime;

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`DeepSeek API error: ${response.status} - ${error}`);
  }

  const data = await response.json();
  const tokensUsed = data.usage?.total_tokens || 0;

  return {
    content: data.choices[0].message.content,
    tokensUsed,
    duration,
  };
}

/**
 * Парсинг JSON из ответа AI (может содержать markdown)
 */
function parseAIResponse(response) {
  const jsonMatch = response.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    return JSON.parse(jsonMatch[0]);
  }
  return JSON.parse(response);
}

// ==========================================
// ПОЯСНЕНИЯ МОДЕЛИ К ГОТОВОМУ ПРОГНОЗУ
// Документ уже собран локальным генератором, из ответа в него попадают только строки, каждая на своё
// место. Лишнее поле, чужая бумага, «прогноз» с числами ничего не меняют, поэтому форму документа
// ответ испортить не может: раньше один прогноз без predictedChange ронял игру (п. 113).
// ==========================================

const MAX_TEXT = 600;

/**
 * Вставка пояснений. text(своё, из ответа) возвращает строку ответа, если она годится, иначе свою.
 * Строка с цифрами не годится: рядом стоят числа игры, а модель придумала бы другие (п. 169).
 */
function createTextOverlay() {
  let used = 0;
  return {
    text(own, answered) {
      const value = typeof answered === 'string' ? answered.trim().slice(0, MAX_TEXT) : '';
      if (!value || /\d/.test(value)) return own;
      used++;
      return value;
    },
    /** Ни одной годной строки — это не ответ ИИ, и называть документ его именем нельзя. */
    done(data, what) {
      if (used === 0) throw new Error(`Ответ модели не разобран: ${what} — ни одного годного пояснения`);
      return { ...data, source: 'ai' };
    },
  };
}

export function explainMarketPrediction(local, answer) {
  const { text, done } = createTextOverlay();
  return done({
    ...local,
    stockPredictions: local.stockPredictions.map((p) => ({ ...p, reasoning: text(p.reasoning, answer?.stocks?.[p.stockId]) })),
    creditRatePrediction: {
      ...local.creditRatePrediction,
      reasoning: text(local.creditRatePrediction.reasoning, answer?.creditRate),
    },
    marketNarrative: text(local.marketNarrative, answer?.marketNarrative),
  }, 'прогноз рынка');
}

export function explainDividends(local, answer) {
  const { text, done } = createTextOverlay();
  return done({
    ...local,
    dividendUpdates: local.dividendUpdates.map((d) => ({ ...d, reason: text(d.reason, answer?.stocks?.[d.stockId]) })),
    marketConditions: text(local.marketConditions, answer?.marketConditions),
  }, 'дивиденды');
}

const PROFILES = ['conservative', 'balanced', 'aggressive'];

export function explainRecommendations(local, answer) {
  const { text, done } = createTextOverlay();
  const explained = PROFILES.map((name) => [
    name,
    local[name].map((r) => ({ ...r, reasoning: text(r.reasoning, answer?.[name]?.[r.targetId]) })),
  ]);
  return done({ ...local, ...Object.fromEntries(explained) }, 'рекомендации');
}

/**
 * Логирование запроса в БД.
 * Пишем ТОЛЬКО реальные обращения к DeepSeek: успех или настоящую ошибку.
 * Работа без ключа в логи не попадает — это не сбой.
 */
async function logRequest(pool, requestType, success, errorMessage = null, tokensUsed = null, durationMs = null) {
  try {
    await pool.query(
      `INSERT INTO ai_oracle_logs (request_type, success, error_message, tokens_used, duration_ms)
       VALUES ($1, $2, $3, $4, $5)`,
      [requestType, success, errorMessage, tokensUsed, durationMs]
    );
  } catch (e) {
    console.error('[AI Oracle] Failed to log request:', e);
  }
}

/** Запросить пояснения и вставить их в готовый документ. */
async function askForTexts(apiKey, prompt, local, explain) {
  const { content, tokensUsed, duration } = await callDeepSeek(apiKey, prompt, FINANCE_SYSTEM_PROMPT);
  return { data: explain(local, parseAIResponse(content)), tokensUsed, duration };
}

/** Пояснения к прогнозу рынка */
function explainMarketPredictionByAI(apiKey, local) {
  const facts = local.stockPredictions.map(({ stockId, predictedDirection, confidence, reasoning }) => ({
    stockId, predictedDirection, confidence, facts: reasoning,
  }));
  return askForTexts(apiKey, `Прогноз игры на следующий час:
${JSON.stringify({ overallSentiment: local.overallSentiment, stocks: facts, creditRate: local.creditRatePrediction })}

Объясни, почему каждая акция движется именно в эту сторону, что со ставкой и что происходит на рынке.

Формат JSON (ключи в stocks - те же stockId):
{
  "stocks": { "ores": "Рост спроса на руду" },
  "creditRate": "почему ставка растёт, падает или стоит",
  "marketNarrative": "обзор рынка, два-три предложения"
}${simContext()}`, local, explainMarketPrediction);
}

/** Пояснения к дивидендам */
function explainDividendsByAI(apiKey, local) {
  // Самих ставок не шлём: у них своя мера (за сколько часов — решает клиент), и модель писала бы «3% годовых».
  const facts = local.dividendUpdates.map(({ stockId, change, reason }) => ({ stockId, change, facts: reason }));
  return askForTexts(apiKey, `Дивиденды, назначенные игрой на следующий час:
${JSON.stringify(facts)}

Объясни решение каждой компании (change: increased - повысила, decreased - снизила, unchanged - оставила).

Формат JSON (ключи в stocks - те же stockId):
{
  "stocks": { "ores": "Увеличение добычи" },
  "marketConditions": "что сейчас влияет на выплаты"
}`, local, explainDividends);
}

/** Пояснения к рекомендациям для разных профилей риска */
function explainRecommendationsByAI(apiKey, local) {
  const advice = Object.fromEntries(
    PROFILES.map((name) => [name, local[name].map(({ type, targetId, reasoning }) => ({ type, targetId, facts: reasoning }))])
  );
  return askForTexts(apiKey, `Рекомендации игры для трёх типов инвесторов:
${JSON.stringify(advice)}

Объясни каждую: почему это стоит купить (buy) или продать (sell) именно такому инвестору.

Формат JSON (ключи внутри профиля - те же targetId):
{
  "conservative": { "ores": "Стабильный рост с низким риском" },
  "balanced": {},
  "aggressive": {}
}`, local, explainRecommendations);
}

// ==========================================
// УРОВЕНЬ 2: ЛОКАЛЬНЫЙ ГЕНЕРАТОР
// ==========================================

/**
 * Обёртки над локальным квант-генератором. Синхронные: читают снимок из памяти
 * (или детерминированный холодный снимок), поэтому пригодны и как fallback в роутах.
 */
export function getLocalMarketPrediction() {
  return localMarketPrediction();
}
export function getLocalDividends() {
  return localDividends();
}
export function getLocalRecommendations() {
  return localRecommendations();
}

// ==========================================
// УРОВЕНЬ 3: СТАТИЧЕСКИЙ ФОЛБЭК
// Никакого Math.random: он использовался бы как «данные», а на деле давал шум
// без памяти между часами. Это последний рубеж, если упал даже генератор.
// ==========================================

function getStaticMarketPrediction() {
  return {
    overallSentiment: 'neutral',
    stockPredictions: STOCKS.map((s) => ({
      stockId: s.id,
      symbol: s.symbol,
      predictedDirection: 'stable',
      confidence: 0.4,
      predictedChange: 0,
      reasoning: 'Данные рынка временно недоступны',
    })),
    creditRatePrediction: {
      predictedBaseRate: 0.09,
      rateDirection: 'stable',
      reasoning: 'Ставка удерживается на базовом уровне',
    },
    marketNarrative:
      'Рыночная аналитика временно недоступна. Показаны базовые значения без прогноза.',
    source: 'fallback',
  };
}

function getStaticDividends() {
  return {
    dividendUpdates: STOCKS.map((s) => ({
      stockId: s.id,
      newYield: Math.min(s.dividendYield, 0.06),
      change: 'unchanged',
      reason: 'Стандартная дивидендная политика',
    })),
    marketConditions: 'Стабильные рыночные условия',
    source: 'fallback',
  };
}

function getStaticRecommendations() {
  return {
    conservative: [
      { type: 'buy_stock', targetId: 'ores', reasoning: 'Стабильный актив', confidence: 0.55, priority: 1 },
      { type: 'buy_stock', targetId: 'arms', reasoning: 'Низкая волатильность', confidence: 0.55, priority: 2 },
      { type: 'buy_fund', targetId: 'stable_index', reasoning: 'Консервативный фонд', confidence: 0.6, priority: 3 },
    ],
    balanced: [
      { type: 'buy_stock', targetId: 'mech', reasoning: 'Баланс риска и доходности', confidence: 0.5, priority: 1 },
      { type: 'buy_stock', targetId: 'enrg', reasoning: 'Стабильный рост', confidence: 0.5, priority: 2 },
      { type: 'buy_fund', targetId: 'balanced_portfolio', reasoning: 'Сбалансированный фонд', confidence: 0.55, priority: 3 },
    ],
    aggressive: [
      { type: 'buy_stock', targetId: 'qntm', reasoning: 'Высокий потенциал', confidence: 0.45, priority: 1 },
      { type: 'buy_stock', targetId: 'dark', reasoning: 'Экзотические технологии', confidence: 0.45, priority: 2 },
      { type: 'buy_fund', targetId: 'tech_innovation', reasoning: 'Технологический фонд', confidence: 0.5, priority: 3 },
    ],
    source: 'fallback',
  };
}

/**
 * Публичные fallback-функции (их импортируют server/ai.js и server/offline-trading.js).
 * Синхронные — сигнатуры не менялись. Внутри: сначала локальный генератор, затем статика.
 */
export function getFallbackMarketPrediction() {
  try {
    return getLocalMarketPrediction();
  } catch (e) {
    console.error('[AI Oracle] local market prediction failed:', e.message);
    return getStaticMarketPrediction();
  }
}

export function getFallbackDividends() {
  try {
    return getLocalDividends();
  } catch (e) {
    console.error('[AI Oracle] local dividends failed:', e.message);
    return getStaticDividends();
  }
}

export function getFallbackRecommendations() {
  try {
    return getLocalRecommendations();
  } catch (e) {
    console.error('[AI Oracle] local recommendations failed:', e.message);
    return getStaticRecommendations();
  }
}

// ==========================================
// ЦИКЛ ОБНОВЛЕНИЯ
// ==========================================

async function upsertOracleData(pool, dataType, payload, expiresAt, requestCount) {
  await pool.query(
    `INSERT INTO ai_oracle_data (data_type, data, generated_at, expires_at, request_count)
     VALUES ($1, $2, NOW(), $3, $4)
     ON CONFLICT (data_type) DO UPDATE SET
       data = EXCLUDED.data,
       generated_at = NOW(),
       expires_at = EXCLUDED.expires_at,
       request_count = ai_oracle_data.request_count + 1`,
    [dataType, JSON.stringify(payload), expiresAt, requestCount]
  );
}

/** true, если ключ DeepSeek задан и не пустой. */
function hasApiKey() {
  const k = process.env.DEEPSEEK_API_KEY;
  return typeof k === 'string' && k.trim().length > 0;
}

/** Защита от наложения циклов. */
let oracleRunning = false;
let oracleTimer = null;
/** Обрывает запросы к DeepSeek при остановке сервера (stopAIOracle). */
let stopRequests = new AbortController();

/**
 * Основная функция обновления AI Oracle.
 * Сначала ВСЕГДА продвигает рыночную симуляцию (она — источник правды по ценам),
 * затем строит по ней три документа.
 */
async function runOracleUpdate(pool) {
  const apiKey = hasApiKey() ? process.env.DEEPSEEK_API_KEY : null;
  const expiresAt = new Date(Date.now() + UPDATE_INTERVAL_MS);

  console.log(`[AI Oracle] Starting hourly update cycle (DeepSeek: ${apiKey ? 'on' : 'off'})...`);

  let requestCount = 0;
  let totalTokens = 0;

  // === 0. Рыночная симуляция — единственный источник правды по ценам ===
  let snapshotOk = true;
  try {
    await stepMarketSim(pool);
  } catch (e) {
    snapshotOk = false;
    console.error('[AI Oracle] шаг рыночной симуляции не удался:', describeError(e));
  }

  /** Документ генератора, а при ключе — с пояснениями DeepSeek. */
  const produce = async (type, local, explain) => {
    let data = local;
    // Статический запас объяснять незачем: в нём и сказано, что данных нет.
    if (apiKey && local.source === 'local' && requestCount < MAX_REQUESTS_PER_CYCLE) {
      try {
        const result = await explain(apiKey, local);
        data = result.data;
        requestCount++;
        totalTokens += result.tokensUsed;
        await logRequest(pool, type, true, null, result.tokensUsed, result.duration);
      } catch (error) {
        console.error(`[AI Oracle] DeepSeek, ${type}:`, error.message);
        await logRequest(pool, type, false, error.message);
      }
    }
    lastSources[type] = data.source;
    await upsertOracleData(pool, type, data, expiresAt, requestCount);
  };

  await produce('market_prediction', getFallbackMarketPrediction(), explainMarketPredictionByAI);
  await produce('dividends', getFallbackDividends(), explainDividendsByAI);
  await produce('recommendations', getFallbackRecommendations(), explainRecommendationsByAI);

  lastCycleAt = Date.now();

  console.log(
    `[AI Oracle] Update cycle completed: ${requestCount} DeepSeek requests, ${totalTokens} tokens, ` +
      `sources: prediction=${lastSources.market_prediction}, dividends=${lastSources.dividends}, ` +
      `recommendations=${lastSources.recommendations}${snapshotOk ? '' : ' (sim degraded)'}`
  );

  return { requestCount, totalTokens, sources: { ...lastSources } };
}

/**
 * Обёртка с защитой от наложения запусков — в два слоя.
 *
 * Сначала локальный флаг: он ловит самый частый случай (предыдущий цикл этого же процесса ещё
 * идёт) без похода в пул за соединением. Затем advisory-лок, который делает то же самое поперёк
 * процессов — см. AI_ORACLE_LOCK_KEY.
 *
 * Не получить лок — НОРМАЛЬНЫЙ исход, а не ошибка: значит цикл уже крутит кто-то другой, и
 * данные в ai_oracle_data всё равно обновятся. Поэтому здесь warn, а не error, и `skipped`
 * с причиной, чтобы в логах было видно, почему тик прошёл без запросов к DeepSeek.
 */
async function runOracleUpdateGuarded(pool) {
  if (oracleRunning) {
    console.warn('[AI Oracle] previous cycle still running, skipping this tick');
    return { skipped: true, reason: 'local' };
  }
  oracleRunning = true;
  try {
    const { locked, result } = await withAdvisoryLock(
      pool,
      () => runOracleUpdate(pool),
      AI_ORACLE_LOCK_KEY
    );
    if (!locked) {
      console.warn('[AI Oracle] цикл уже выполняет другой процесс, тик пропущен');
      return { skipped: true, reason: 'locked-elsewhere' };
    }
    return result;
  } finally {
    oracleRunning = false;
  }
}

/**
 * Получение данных из Oracle (с fallback на просроченные данные)
 */
async function getOracleData(pool, dataType) {
  try {
    // Сначала пробуем получить актуальные данные
    const result = await pool.query(
      `SELECT data, generated_at, expires_at FROM ai_oracle_data
       WHERE data_type = $1 AND expires_at > NOW()`,
      [dataType]
    );

    if (result.rowCount > 0) {
      return {
        data: result.rows[0].data,
        generatedAt: result.rows[0].generated_at,
        expiresAt: result.rows[0].expires_at,
        isExpired: false,
      };
    }

    // Если нет актуальных - берём последние (даже просроченные)
    const fallbackResult = await pool.query(
      `SELECT data, generated_at, expires_at FROM ai_oracle_data
       WHERE data_type = $1
       ORDER BY generated_at DESC LIMIT 1`,
      [dataType]
    );

    if (fallbackResult.rowCount > 0) {
      console.log(`[AI Oracle] Using expired data for ${dataType}`);
      return {
        data: fallbackResult.rows[0].data,
        generatedAt: fallbackResult.rows[0].generated_at,
        expiresAt: fallbackResult.rows[0].expires_at,
        isExpired: true,
      };
    }

    // Если совсем ничего нет - возвращаем fallback
    return { data: null, isExpired: true };
  } catch (error) {
    console.error(`[AI Oracle] Error getting ${dataType}:`, error);
    return { data: null, isExpired: true };
  }
}

/**
 * Инициализация таблиц AI Oracle
 */
async function initAIOracleTables(pool) {
  // Таблица данных
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_oracle_data (
      id SERIAL PRIMARY KEY,
      data_type TEXT NOT NULL UNIQUE,
      data JSONB NOT NULL,
      generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      request_count INTEGER DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Таблица логов
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_oracle_logs (
      id SERIAL PRIMARY KEY,
      request_type TEXT NOT NULL,
      success BOOLEAN NOT NULL,
      error_message TEXT,
      tokens_used INTEGER,
      duration_ms INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Индексы
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_ai_oracle_type ON ai_oracle_data(data_type);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_ai_oracle_expires ON ai_oracle_data(expires_at);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_ai_oracle_logs_created ON ai_oracle_logs(created_at DESC);`);

  console.log('[AI Oracle] Tables initialized');
}

/**
 * Запуск AI Oracle с периодическим обновлением
 */
async function startAIOracle(pool) {
  stopAIOracle();
  stopRequests = new AbortController();

  let tablesReady = false;
  const cycle = async () => {
    if (!tablesReady) {
      await initAIOracleTables(pool);
      tablesReady = true;
    }
    return runOracleUpdateGuarded(pool);
  };

  /*
   * Таймер — ДО первого цикла (аудит 12.2026, п. 3): раньше ошибка на старте обрывала функцию
   * раньше setInterval, и оракул молчал до следующего перезапуска сервера.
   */
  oracleTimer = setInterval(() => {
    cycle().catch((error) => {
      console.error('[AI Oracle] Scheduled update failed:', error);
    });
  }, UPDATE_INTERVAL_MS);
  // unref, чтобы таймер не держал процесс при завершении
  if (typeof oracleTimer.unref === 'function') oracleTimer.unref();

  console.log('[AI Oracle] Running initial update...');
  await cycle();
  console.log(`[AI Oracle] Started with ${UPDATE_INTERVAL_MS / 1000 / 60} minute update interval`);
}

/** Останов оракула (используется при shutdown и при повторном старте). */
function stopAIOracle() {
  if (oracleTimer) {
    clearInterval(oracleTimer);
    oracleTimer = null;
  }
  stopRequests.abort();
}

/** Какой источник реально активен сейчас (для /api/ai/status). */
function getOracleSourceStatus() {
  const snap = getSnapshot();
  return {
    deepseekConfigured: hasApiKey(),
    activeSource: lastSources.market_prediction || (hasApiKey() ? 'ai' : 'local'),
    perType: { ...lastSources },
    lastCycleAt,
    isRunning: oracleRunning,
    localGenerator: {
      available: true,
      ready: snap !== null,
      tick: snap ? snap.tick : null,
      regime: snap ? snap.regime : null,
    },
  };
}

/**
 * Адаптация рекомендаций под конкретного игрока
 * Выполняется локально БЕЗ запроса к AI
 */
function adaptRecommendationsForPlayer(templates, portfolio, balance, riskTolerance) {
  if (!templates || !templates[riskTolerance]) {
    return [];
  }

  const baseRecommendations = templates[riskTolerance] || templates.balanced || [];
  const balanceNum = parseFloat(balance) || 0;

  // Фильтруем и адаптируем рекомендации
  const adapted = baseRecommendations
    .filter((rec) => {
      // Не рекомендуем продавать то, чего нет в портфеле
      if (rec.type === 'sell_stock' || rec.type === 'sell_fund') {
        const hasPosition = portfolio?.some(
          (p) => p.stockId === rec.targetId || p.fundId === rec.targetId
        );
        return hasPosition;
      }
      return true;
    })
    .map((rec, index) => ({
      id: `rec_${Date.now()}_${index}`,
      ...rec,
      // Рассчитываем рекомендуемую сумму на основе баланса
      amount: rec.type.startsWith('buy')
        ? String(Math.floor(balanceNum * 0.1)) // 10% от баланса
        : undefined,
      timestamp: Date.now(),
      executed: false,
    }));

  return adapted;
}

export {
  startAIOracle,
  stopAIOracle,
  runOracleUpdate,
  runOracleUpdateGuarded,
  getOracleData,
  getOracleSourceStatus,
  initAIOracleTables,
  adaptRecommendationsForPlayer,
  UPDATE_INTERVAL_MS,
};
