/**
 * Советник делает то, что пишет (аудит 12.2026, п. 43, 52, 133, 134).
 */
import type Decimal from 'break_eternity.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STOCK_DEFINITIONS } from '../core/constants/stocks';
import { D } from '../core/math/format';

const START = Date.UTC(2027, 0, 10);
const STOCK = STOCK_DEFINITIONS[0];
const FUND = 'stable_index';

let fin: typeof import('./financeStore');
let adv: typeof import('./advisorStore');
let market: number;
let advice: object[];
/** Профиль риска, с которым клиент пришёл за советами. */
let askedRisk: unknown;
/** Сколько денег он при этом назвал и сколько у него в кассе базы. */
let askedMoney: number;
let cash: Decimal;
/** Что ушло серверу для торговли без игрока и что он насчитал. */
let offlineState: Record<string, unknown> | undefined;
let offlineTrades: number;
let storage: Map<string, string>;
/** Займы игрока у других игроков: ответ сервера целиком. */
let borrowed: object;
let askedLoans: number;

const finance = () => fin.useFinanceStore.getState();
const advisor = () => adv.useAdvisorStore.getState();
const setBalance = (v: number) =>
  fin.useFinanceStore.setState((s) => ({ bank: { ...s.bank, balance: String(v) } }));

async function sync(price = market) {
  market = price;
  vi.setSystemTime(Date.now() + 61_000);
  await finance().syncStockPricesFromServer();
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  storage = new Map();
  market = 1;
  advice = [];
  askedRisk = undefined;
  offlineState = undefined;
  offlineTrades = 0;
  borrowed = { ok: true, loans: [] };
  askedLoans = 0;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  });
  vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => ({
    json: async () => {
      if (url.includes('advisor-recommendations')) {
        const asked = JSON.parse(init!.body!);
        askedRisk = asked.riskTolerance;
        askedMoney = Number(asked.balance);
        return { ok: true, recommendations: advice };
      }
      if (url.includes('/p2p/my/loans-as-borrower')) {
        askedLoans++;
        return borrowed;
      }
      if (url.includes('offline-trading/save-state')) {
        offlineState = JSON.parse(init!.body!);
        return { ok: true };
      }
      if (url.includes('offline-trading/calculate')) {
        return { ok: true, hasOfflineProfit: true, tradesExecuted: offlineTrades, totalProfit: '0.00', trades: [] };
      }
      return {
        ok: true,
        authoritative: true,
        timeMs: Date.now(),
        stocks: STOCK_DEFINITIONS.map((d) => ({
          id: d.id, currentPrice: d.basePrice * market, previousClose: d.basePrice, dayChange: 0, volume: 1, dividendYield: 0,
        })),
      };
    },
  }));
  vi.resetModules();
  fin = await import('./financeStore');
  adv = await import('./advisorStore');
  cash = D(1e7);
  fin.registerGameCreditsAdapter({
    read: () => cash,
    add: (a: Decimal) => { cash = cash.add(a); },
    spend: (a: Decimal) => { cash = cash.sub(a); return true; },
  });
  fin.hydrateFinance({ bank: { balance: '0', savingsBalance: '0' }, fundModel: 2 });
  await sync();
});

afterEach(() => {
  advisor().stopAutoTrader();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const buyTier = (tier: 'basic' | 'premium') =>
  adv.useAdvisorStore.setState((s) => ({ advisor: { ...s.advisor, tier } }));
const enableTrader = () =>
  adv.useAdvisorStore.setState((s) => ({
    advisor: { ...s.advisor, tier: 'premium', autoTrading: { ...s.advisor.autoTrading, enabled: true } },
  }));

describe('профиль риска (п. 52)', () => {
  it.each([['low', 'conservative'], ['medium', 'balanced'], ['high', 'aggressive']] as const)(
    'настройка %s спрашивает на сервере профиль %s',
    async (risk, profile) => {
      buyTier('basic');
      advisor().updateAdvisorSettings({ riskTolerance: risk });
      await advisor().fetchRecommendations();
      expect(askedRisk).toBe(profile);
    },
  );
});

describe('торговля без игрока (п. 208)', () => {
  it.each([['low', 'conservative'], ['medium', 'balanced'], ['high', 'aggressive']] as const)(
    'настройка %s остаётся на сервере профилем %s',
    async (risk, profile) => {
      buyTier('premium');
      advisor().updateAdvisorSettings({ riskTolerance: risk });
      await advisor().saveOfflineState(7);
      expect(offlineState).toMatchObject({ slotId: 7, riskTolerance: profile, balance: finance().bank.balance });
    },
  );

  it('ни одной сделки — окна нет, была хоть одна — есть', async () => {
    await advisor().calculateOfflineProfit(7);
    expect(advisor().offlineProfit).toBeNull();
    offlineTrades = 1;
    await advisor().calculateOfflineProfit(7);
    expect(advisor().offlineProfit?.tradesExecuted).toBe(1);
  });
});

describe('кнопка «Выполнить» (п. 134)', () => {
  const recommend = async (rec: object) => {
    advice = [{ confidence: 0.55, reasoning: '', ...rec }];
    buyTier('basic');
    await advisor().fetchRecommendations();
    return advisor().recommendations[0].id;
  };

  it('«купить на 5000 ₡» тратит 5000 ₡, а не покупает 5000 акций', async () => {
    setBalance(50_000);
    const result = await advisor().executeRecommendation(await recommend({ type: 'buy_stock', targetId: STOCK.id, amount: '5000' }));
    expect(result.success).toBe(true);
    expect(Number(finance().bank.balance)).toBeCloseTo(45_000, 0);
    expect(advisor().recommendations[0].executed).toBe(true);
  });

  it('понимает тикер вместо id', async () => {
    setBalance(50_000);
    const id = await recommend({ type: 'buy_stock', targetId: STOCK.symbol, amount: '5000' });
    expect((await advisor().executeRecommendation(id)).success).toBe(true);
  });

  it('отказ называет причину и не помечает совет выполненным', async () => {
    cash = D(0);
    const id = await recommend({ type: 'buy_stock', targetId: STOCK.id, amount: '5000' });
    const result = await advisor().executeRecommendation(id);
    expect(result).toEqual({ success: false, error: 'Покупать не на что: на счёте в банке и в кассе базы пусто.' });
    expect(advisor().recommendations[0].executed).toBe(false);
  });

  it('счёт пуст, деньги в кассе — совет исполняется, как покупка во «Вложениях» (bigplan 77)', async () => {
    // Сервер суммы не назвал: так он отвечал всем, у кого счёт в банке пуст.
    const stock = await recommend({ type: 'buy_stock', targetId: STOCK.id, amount: '0' });
    expect(askedMoney).toBe(1e7);
    expect((await advisor().executeRecommendation(stock)).success).toBe(true);
    // Не десятая часть кассы, а до предела дивидендов, 200 000 ₡, и комиссия 0.1 %.
    expect(cash.toNumber()).toBeCloseTo(1e7 - 200_200, 0);
    const fund = await recommend({ type: 'buy_fund', targetId: FUND, amount: '1000000' });
    expect(await advisor().executeRecommendation(fund)).toEqual({ success: true, message: 'Вложено в фонд «Стабильный индекс»: 200.00K ₡' });
    expect(Number(finance().bank.balance)).toBe(0);
  });

  it('«продать» продаёт всю позицию — и бумаги, и паи', async () => {
    setBalance(100_000);
    finance().buyStock(STOCK.id, D(7));
    finance().investInFund(FUND, D(10_000));
    await advisor().executeRecommendation(await recommend({ type: 'sell_stock', targetId: STOCK.id }));
    expect(finance().positions).toHaveLength(0);
    await advisor().executeRecommendation(await recommend({ type: 'sell_fund', targetId: FUND }));
    expect(finance().fundInvestments).toHaveLength(0);
  });
});

describe('автотрейдер (п. 133)', () => {
  it('совет обычной уверенности исполняется при настройках по умолчанию', async () => {
    setBalance(100_000);
    enableTrader();
    advice = [{ type: 'buy_stock', targetId: STOCK.id, amount: '10000', confidence: 0.56 }];
    await advisor().runAutoTrader();
    expect(finance().positions).toHaveLength(1);
  });

  it('покупка — не убыток, пополнение счёта — не прибыль', async () => {
    setBalance(100_000);
    enableTrader();
    advice = [{ type: 'buy_stock', targetId: STOCK.id, amount: '10000', confidence: 0.9 }];
    await advisor().runAutoTrader();
    setBalance(5_000_000);
    advice = [];
    for (let i = 0; i < 5; i++) await advisor().runAutoTrader();

    const stats = advisor().autoTraderStats;
    expect([stats.totalProfitLoss, stats.accumulatedLoss, stats.frozenProfit]).toEqual(['0', '0', '0']);
    expect(Number(finance().bank.savingsBalance)).toBe(0);
    expect(Number(finance().bank.balance)).toBe(5_000_000);
  });

  it('итог равен прибыли закрытых сделок', async () => {
    setBalance(100_000);
    enableTrader();
    advice = [{ type: 'buy_stock', targetId: STOCK.id, amount: '10000', confidence: 0.9 }];
    await advisor().runAutoTrader();
    advice = [];
    await sync(1.2);
    await advisor().runAutoTrader();
    expect(finance().positions).toHaveLength(0);
    const earned = Number(finance().bank.balance) - 100_000;
    // Разница с балансом — комиссия покупки: в прибыль сделки входит только комиссия продажи.
    expect(earned).toBeGreaterThan(1500);
    expect(Math.abs(Number(advisor().autoTraderStats.totalProfitLoss) - earned)).toBeLessThan(20);
  });

  it.each([STOCK.id, STOCK.symbol])('одну и ту же бумагу (%s) не докупает каждые 30 секунд', async (targetId) => {
    // Счёт большой: сделку ограничивает потолок в 20 000 ₡, и он не тает вместе со счётом.
    setBalance(5_000_000);
    enableTrader();
    advice = [{ type: 'buy_stock', targetId, amount: '500000', confidence: 0.9 }];
    for (let i = 0; i < 9; i++) await advisor().runAutoTrader();
    expect(Number(finance().positions[0].totalInvested)).toBeLessThanOrEqual(20_000);
  });

  it('кассу базы автотрейдер не трогает, а сверх предела фондов не покупает (bigplan 77)', async () => {
    enableTrader();
    advice = [{ type: 'buy_fund', targetId: FUND, amount: '15000', confidence: 0.9 }];
    await advisor().runAutoTrader();
    expect(finance().fundInvestments).toHaveLength(0);

    setBalance(1_000_000);
    finance().investInFund('high_dividend', D(200_000));
    await advisor().runAutoTrader();
    expect(finance().fundInvestments.map((i) => i.fundId)).toEqual(['high_dividend']);
    expect(cash.toNumber()).toBe(1e7);
  });

  it('счёт кончился посреди захода — следующую покупку касса не оплачивает (bigplan 77)', async () => {
    setBalance(10_000);
    enableTrader();
    advisor().updateAdvisorSettings({ maxInvestmentPercent: 50 });
    advisor().stopAutoTrader();
    advice = STOCK_DEFINITIONS.slice(0, 4).map((s) => ({ type: 'buy_stock', targetId: s.id, amount: '5000', confidence: 0.9 }));
    await advisor().runAutoTrader();
    expect(finance().positions.length).toBeGreaterThanOrEqual(2);
    expect(cash.toNumber()).toBe(1e7);
  });

  it('пока ждали советов, открыли другой слот — сделок в нём не будет', async () => {
    setBalance(100_000);
    enableTrader();
    advice = [{ type: 'buy_stock', targetId: STOCK.id, amount: '10000', confidence: 0.9 }];
    const run = advisor().runAutoTrader();
    fin.hydrateFinance({ bank: { balance: '100000' }, fundModel: 2 });
    await run;
    expect(finance().positions).toHaveLength(0);
  });
});

describe('советник принадлежит слоту (п. 43)', () => {
  const legacy = (tier: string) =>
    storage.set('advisor-storage', JSON.stringify({
      state: {
        advisor: { tier, purchasedAt: 5, autoTrading: { enabled: false, minConfidence: 0.7, riskTolerance: 'high' } },
        autoTraderStats: { accumulatedLoss: '999' },
      },
      version: 0,
    }));

  it('сохраняется со слотом и не переезжает в другой', () => {
    enableTrader();
    advisor().updateAdvisorSettings({ maxInvestmentPercent: 33 });
    const saved = JSON.parse(JSON.stringify(fin.serializeFinance()));

    fin.hydrateFinance({ bank: { balance: '100' }, advisor: { advisor: { tier: 'none' } } });
    expect(advisor().advisor.tier).toBe('none');
    expect(advisor().autoTraderInterval).toBeNull();

    fin.hydrateFinance(saved);
    expect(advisor().advisor.tier).toBe('premium');
    expect(advisor().advisor.autoTrading.maxInvestmentPercent).toBe(33);
    vi.advanceTimersByTime(1500);
    expect(advisor().autoTraderInterval).not.toBeNull();
  });

  it('новая игра начинается без советника прежней', () => {
    enableTrader();
    advisor().startAutoTrader();
    fin.resetFinanceState();
    expect(advisor().advisor.tier).toBe('none');
    expect(advisor().autoTraderInterval).toBeNull();
  });

  it('купленный до переноса подхватывается старым сейвом, но не новым', () => {
    legacy('premium');
    fin.hydrateFinance({ bank: { balance: '100' } });
    expect(advisor().advisor).toMatchObject({ tier: 'premium', purchasedAt: 5 });
    expect(advisor().advisor.autoTrading).toMatchObject({ minConfidence: 0.55, riskTolerance: 'high', takeProfitPercent: 10 });
    expect(advisor().autoTraderStats.accumulatedLoss).toBe('0');

    fin.hydrateFinance({ advisor: { advisor: { tier: 'none' } } });
    expect(advisor().advisor.tier).toBe('none');
  });

  it('смена аккаунта стирает старый ключ', async () => {
    legacy('premium');
    const { clearAllUserData } = await import('../utils/settingsApi');
    clearAllUserData();
    expect(storage.has('advisor-storage')).toBe(false);
    fin.hydrateFinance(undefined);
    expect(advisor().advisor.tier).toBe('none');
  });

  it('битая секция даёт значения по умолчанию', () => {
    for (const bad of [42, 'x', [], { advisor: 7 }, { advisor: { tier: 'gold', autoTrading: { minConfidence: 'много', riskTolerance: 'yolo' } }, autoTraderStats: null }]) {
      fin.hydrateFinance({ advisor: bad });
      expect(advisor().advisor.tier).toBe('none');
      expect(advisor().advisor.autoTrading).toMatchObject({ minConfidence: 0.55, riskTolerance: 'medium' });
      expect(advisor().autoTraderStats.tradingCapital).toBe('0');
    }
  });
});

describe('долг другим игрокам и доход вложений (bigplan 72)', () => {
  const HOURLY = 100_000 * 0.006;
  const income = () => fin.incomeSummary().vaultPerHour.toNumber();
  const deposit = () => fin.useFinanceStore.setState((s) => ({ bank: { ...s.bank, savingsBalance: '100000' } }));
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it('о займах спрашивают один раз при входе, а при вложениях — не чаще раза в пять минут', async () => {
    // Один вопрос нужен «Чистой стоимости» (bigplan 73); займов нет — больше она не спрашивает.
    for (let i = 0; i < 20; i++) finance().updateFinance();
    await settle();
    vi.setSystemTime(Date.now() + 60 * 60_000);
    for (let i = 0; i < 20; i++) finance().updateFinance();
    expect(askedLoans).toBe(1);
    askedLoans = 0;
    deposit();
    for (let i = 0; i < 20; i++) {
      income();
      await settle();
    }
    expect(askedLoans).toBe(1);
    vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
    income();
    await settle();
    expect(askedLoans).toBe(2);
  });

  it('незакрытый заём вычитается из вложенного, а сбой ответа не превращает его в «долгов нет»', async () => {
    deposit();
    borrowed = { ok: true, loans: [{ remainingBalance: '60000', collateralCredits: '10000', status: 'defaulted' }] };
    income();
    await settle();
    expect(income()).toBeCloseTo(HOURLY / 2, 6);

    borrowed = { ok: false, error: 'Биржа занята' };
    await advisor().fetchMyP2PData();
    expect(advisor().myLoansAsBorrower).toEqual([]);
    expect(income()).toBeCloseTo(HOURLY / 2, 6);
  });
});
