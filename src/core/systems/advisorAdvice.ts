/**
 * СОВЕТ ФИНАНСОВОГО СОВЕТНИКА: что в нём названо, на сколько покупаем и стоит ли его показывать (bigplan 77).
 *
 * Сумму считал сервер от «счёта в банке», а деньги игрока лежат в кассе базы: советник за 50 000 ₡ отвечал «нет
 * денег» при двадцати миллионах. Теперь сумма считается здесь от счёта и кассы вместе — одна и та же на кнопке и в
 * сделке, поэтому «Купить на 10.00K ₡» не может купить на другую сумму.
 */
import type Decimal from 'break_eternity.js';
import { getFundDefinition } from '../constants/funds';
import { FINANCE_CONFIG } from '../gameTypes.finance';
import type { AdvisorRecommendation } from '../gameTypes.ai';
import { D, formatNumber } from '../math/format';

/** Доля денег на одну покупку, если сервер суммы не назвал. Та же, что у него (`adaptRecommendationsForPlayer`). */
const ADVICE_SHARE = 0.1;
/** Наименьшая покупка автотрейдера, ₡. */
export const TRADER_MIN_BUY = 100;
/** Сделок автотрейдера за час. */
export const TRADER_TRADES_PER_HOUR = 10;
const HOUR_MS = 3_600_000;

/** Сколько сделок ещё можно. Счётчик обнуляет следующий заход, поэтому час проверяем и здесь. */
export const tradesLeft = (stats: { tradesThisHour: number; lastHourReset: number }, now: number): number =>
  now - stats.lastHourReset > HOUR_MS ? TRADER_TRADES_PER_HOUR : Math.max(0, TRADER_TRADES_PER_HOUR - stats.tradesThisHour);

export interface AdviceFacts {
  /** Счёт в банке вместе с кассой базы. */
  money: Decimal;
  /** Сколько ещё можно вложить в фонды, чтобы это приносило доход. */
  fundRoom: Decimal;
  /** Остаток дневного лимита покупки акций, без комиссии. */
  stockRoom: Decimal;
  /** Сколько ещё можно держать в акциях, чтобы это приносило дивиденды. */
  dividendRoom: Decimal;
  heldStocks: readonly string[];
  heldFunds: readonly string[];
}

type Advice = Pick<AdvisorRecommendation, 'type' | 'targetId' | 'amount'>;
type StockName = { id: string; symbol: string; name: string };

export function findAdviceStock<T extends { id: string; symbol: string }>(targetId: string, stocks: readonly T[]): T | undefined {
  // Модель пишет в совете то id бумаги, то её тикер.
  const symbol = targetId.toLowerCase();
  return stocks.find((s) => s.id === targetId || s.symbol.toLowerCase() === symbol);
}

const isFund = (type: Advice['type']) => type === 'buy_fund' || type === 'sell_fund';
const isStock = (type: Advice['type']) => type === 'buy_stock' || type === 'sell_stock';

/** О чём совет — словами каталога. Было «Купить фонд STABLE_INDEX»; незнакомое место называть нечем — null. */
export function adviceTarget({ type, targetId }: Advice, stocks: readonly StockName[]): string | null {
  if (isFund(type)) {
    const fund = getFundDefinition(targetId);
    return fund ? `«${fund.name}»` : null;
  }
  const stock = isStock(type) ? findAdviceStock(targetId, stocks) : undefined;
  return stock ? `${stock.symbol} · ${stock.name}` : null;
}

export interface AdvicePurchase {
  /** Сколько спишется, вместе с комиссией. */
  cost: Decimal;
  /** Почему купить сейчас нельзя; null — можно. */
  refusal: string | null;
}

/** Покупка по совету; null — совет не о покупке. */
export function advicePurchase({ type, targetId, amount }: Advice, facts: AdviceFacts): AdvicePurchase | null {
  const named = D(amount ?? 0);
  const share = named.gt(0) ? named.min(facts.money) : facts.money.mul(ADVICE_SHARE);
  if (type === 'buy_fund') {
    const min = D(getFundDefinition(targetId)?.minInvestment ?? 0);
    if (facts.money.lt(min)) {
      return { cost: D(0), refusal: `В этот фонд — от ${formatNumber(min)} ₡, а на счёте в банке и в кассе базы вместе ${formatNumber(facts.money)} ₡.` };
    }
    return { cost: share.max(min).min(facts.fundRoom.max(min)), refusal: null };
  }
  if (type !== 'buy_stock') return null;
  if (facts.money.lte(0)) return { cost: D(0), refusal: 'Покупать не на что: на счёте в банке и в кассе базы пусто.' };
  if (facts.stockRoom.lte(0)) return { cost: D(0), refusal: 'Дневной лимит покупки акций исчерпан.' };
  // Десятая часть восемнадцати миллионов — совет вложить 1.80M ₡, из которых дивиденды принесут только 200.00K.
  const room = facts.stockRoom.min(facts.dividendRoom).mul(1 + FINANCE_CONFIG.STOCK_TRADING_FEE);
  return { cost: share.min(room), refusal: null };
}

/**
 * Есть ли смысл в совете сейчас. Покупка при занятом пределе дохода принесла бы ноль, а «Продать» того, что уже
 * продано, — пустая кнопка.
 */
export function isAdviceUseful({ type, targetId }: Advice, facts: AdviceFacts): boolean {
  switch (type) {
    case 'buy_fund':
      return facts.fundRoom.gte(getFundDefinition(targetId)?.minInvestment ?? 0);
    case 'buy_stock':
      return facts.dividendRoom.gte(TRADER_MIN_BUY);
    case 'sell_stock':
      return facts.heldStocks.includes(targetId.toLowerCase());
    case 'sell_fund':
      return facts.heldFunds.includes(targetId);
    default:
      return true;
  }
}

export interface TraderFacts {
  /** Счёт в банке: автотрейдер торгует только с него, кассу базы не трогает. */
  account: Decimal;
  /** Одна покупка, % счёта. */
  buyPercent: number;
  /** Порог уверенности, доля. */
  minConfidence: number;
  tradesLeft: number;
  pricesLive: boolean;
  /** Невыполненные советы, которые ещё имеют смысл. */
  advice: readonly Pick<AdvisorRecommendation, 'type' | 'confidence'>[];
}

export interface TraderIdle {
  text: string;
  /** Поможет перевод на счёт. */
  needsMoney: boolean;
}

/** Почему включённая автоторговля ничего не покупает; null — покупает, как только придёт время. */
export function traderIdleReason(facts: TraderFacts): TraderIdle | null {
  const idle = (text: string, needsMoney = false): TraderIdle => ({ text: `Не покупает: ${text}`, needsMoney });
  if (!facts.pricesLive) return idle('торги закрыты, ждём цены с сервера.');
  if (facts.account.mul(facts.buyPercent / 100).lt(TRADER_MIN_BUY)) {
    const need = Math.ceil((TRADER_MIN_BUY * 100) / facts.buyPercent);
    return idle(`на счёте в банке ${formatNumber(facts.account)} ₡, а нужно от ${formatNumber(D(need))} ₡.`, true);
  }
  if (facts.tradesLeft <= 0) return idle('десять сделок за час уже сделано, продолжит в следующем часу.');
  const buys = facts.advice.filter((a) => a.type === 'buy_fund' || a.type === 'buy_stock');
  if (buys.length === 0) return idle('выгодных покупок сейчас нет.');
  const best = Math.max(...buys.map((a) => a.confidence));
  if (best < facts.minConfidence) {
    return idle(`уверенность советов ${percent(best)}, а порог ${percent(facts.minConfidence)}. Порог — в настройках ниже.`);
  }
  return null;
}

/** Вниз: 54.6 % рядом с порогом 55 % не должно читаться как «55 %, а порог 55 %». */
const percent = (share: number) => `${Math.floor(share * 100 + 1e-9)} %`;
