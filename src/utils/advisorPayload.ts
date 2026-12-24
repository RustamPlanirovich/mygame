/**
 * ОТВЕТЫ СОВЕТНИКА: приводим к форме, которую ждёт интерфейс.
 *
 * Прогноз пишет языковая модель, и сервер передаёт его почти как есть. Аудит 12.2026, п. 113:
 * вместо числа `2.5` приходило `"+3%"`, панель звала у строки `toFixed` — и падала вся игра.
 * Поэтому на границе каждое поле либо становится тем, чем обещает быть, либо отбрасывается
 * вместе со строкой: один негодный прогноз не должен стоить остальных.
 */
import type {
  AdvisorRecommendation,
  AIDividendUpdate,
  AIMarketAnalysis,
  AIMarketPrediction,
  FinancialAdvisorConfig,
} from '../core/gameTypes.ai';
import { clampDividendYield } from '../core/systems/investmentIncome';

/**
 * Риск в настройках → профиль советов на сервере. Клиент посылал своё `low/medium/high`, сервер
 * искал профиль с таким именем, не находил и отвечал пустым списком: платный советник не дал
 * ни одного совета (аудит 12.2026, п. 52).
 */
export const RISK_PROFILE: Record<FinancialAdvisorConfig['autoTrading']['riskTolerance'], string> = {
  low: 'conservative',
  medium: 'balanced',
  high: 'aggressive',
};

const RECOMMENDATION_TYPES: ReadonlySet<string> = new Set<AdvisorRecommendation['type']>([
  'buy_stock', 'sell_stock', 'buy_fund', 'sell_fund', 'take_loan', 'pay_loan', 'lend_credits',
]);

type Raw = Record<string, unknown>;

const isObj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isObj) : []);
const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);

/** Число из числа или строки вида «+3%», «2,5». Всё остальное — null. */
export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const match = /^\s*([+-]?\d+(?:[.,]\d+)?(?:e[+-]?\d+)?)\s*%?\s*$/i.exec(v.replace('−', '-'));
  return match ? Number(match[1].replace(',', '.')) : null;
}

/** Доля 0–1. Модель пишет и 0.75, и 75, и «75%». */
function toShare(v: unknown, fallback: number): number {
  const n = toNumber(v);
  if (n === null || n < 0) return fallback;
  return Math.min(1, n > 1 ? n / 100 : n);
}

const DIRECTIONS: readonly string[] = ['up', 'down', 'stable'];

function toPrediction(p: Raw, now: number): AIMarketPrediction | null {
  const predictedChange = toNumber(p.predictedChange);
  const stockId = text(p.stockId);
  if (!stockId || predictedChange === null || !DIRECTIONS.includes(text(p.predictedDirection))) return null;
  return {
    stockId,
    symbol: text(p.symbol, stockId.toUpperCase()),
    predictedDirection: p.predictedDirection as AIMarketPrediction['predictedDirection'],
    confidence: toShare(p.confidence, 0.5),
    predictedChange,
    reasoning: text(p.reasoning),
    timestamp: toNumber(p.timestamp) ?? now,
    expiresAt: toNumber(p.expiresAt) ?? now,
  };
}

export function normalizeMarketAnalysis(raw: unknown, now: number = Date.now()): AIMarketAnalysis {
  const r = isObj(raw) ? raw : {};
  const predictions = list(r.stockPredictions)
    .map((p) => toPrediction(p, now))
    .filter((p): p is AIMarketPrediction => p !== null)
    .sort((a, b) => b.confidence - a.confidence);
  const credit = isObj(r.creditRatePrediction) ? r.creditRatePrediction : {};
  const sentiment = r.overallSentiment;
  const direction = credit.rateDirection;

  return {
    overallSentiment: sentiment === 'bullish' || sentiment === 'bearish' ? sentiment : 'neutral',
    topBuyRecommendations: predictions.filter((p) => p.predictedDirection === 'up').slice(0, 3),
    topSellRecommendations: predictions.filter((p) => p.predictedDirection === 'down').slice(0, 3),
    creditRatePrediction: {
      predictedBaseRate: toShare(credit.predictedBaseRate, 0.1),
      rateDirection: direction === 'rising' || direction === 'falling' ? direction : 'stable',
      reasoning: text(credit.reasoning, 'Стабильные условия'),
      timestamp: toNumber(credit.timestamp) ?? now,
    },
    marketNarrative: text(r.marketNarrative) || 'Анализ рынка недоступен',
    generatedAt: now,
  };
}

export function normalizeRecommendations(raw: unknown, now: number = Date.now()): AdvisorRecommendation[] {
  return list(raw)
    .filter((r) => RECOMMENDATION_TYPES.has(text(r.type)) && text(r.targetId) !== '')
    .map((r, i) => {
      const amount = toNumber(r.amount);
      return {
        id: `rec_${now}_${i}`,
        type: r.type as AdvisorRecommendation['type'],
        targetId: text(r.targetId),
        amount: amount !== null && amount > 0 ? String(amount) : undefined,
        reasoning: text(r.reasoning),
        expectedProfit: typeof r.expectedProfit === 'string' ? r.expectedProfit : undefined,
        confidence: toShare(r.confidence, 0.5),
        timestamp: now,
        executed: false,
      };
    });
}

export function normalizeDividends(raw: unknown): AIDividendUpdate[] {
  return list(raw).flatMap((d) => {
    const newYield = toNumber(d.newYield);
    const stockId = text(d.stockId);
    if (!stockId || newYield === null) return [];
    return [{
      stockId,
      // Ставка — доля за неделю; потолок тот же, что у самой выплаты.
      newYield: clampDividendYield(newYield),
      change: d.change === 'increased' || d.change === 'decreased' ? d.change : 'unchanged',
      reason: text(d.reason),
    }];
  });
}
