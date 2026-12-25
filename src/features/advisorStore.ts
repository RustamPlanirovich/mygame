/**
 * Advisor Store
 * Финансовый помощник и AI-интеграция
 */

import { create } from 'zustand';
import Decimal from 'break_eternity.js';
import type {
  FinancialAdvisorConfig,
  FinancialAdvisorTier,
  AdvisorRecommendation,
  AIMarketAnalysis,
  P2PLoanOffer,
  P2PLoan,
  AIDividendPrediction,
} from '../core/gameTypes.ai';
import { ADVISOR_PRICES } from '../core/gameTypes.ai';
import { D, formatNumber } from '../core/math/format';
import { planUnfreeze, recordClosedTrade, type TraderCapital } from '../core/systems/autoTraderCapital';
import { FINANCE_CONFIG } from '../core/gameTypes.finance';
import { unsecuredDebt } from '../core/systems/investmentIncome';
import { getFundDefinition } from '../core/constants/funds';
import { advicePurchase, findAdviceStock, isAdviceUseful, TRADER_MIN_BUY, TRADER_TRADES_PER_HOUR, type AdviceFacts } from '../core/systems/advisorAdvice';
import { purchasePower } from '../core/systems/bankTopUp';
import { roomLeft } from '../core/systems/incomeCap';
import {
  RISK_PROFILE,
  normalizeDividends,
  normalizeMarketAnalysis,
  normalizeRecommendations,
} from '../utils/advisorPayload';
import { serverErrorText } from '../core/i18n/serverError';
import { bankMoneyFacts, incomeRoom, isStockPriceSourceServer, registerAdvisorBridge, useFinanceStore } from './financeStore';

// ==========================================
// API ФУНКЦИИ
// ==========================================

const API_BASE = `${import.meta.env.VITE_API_URL || ''}/api`;

const pendingP2P = new Map<string, string>();

/*
 * Запрос не дошёл или ответ не прочитался. Раньше сюда попадало само исключение: «TypeError: Failed to fetch» (bigplan 73).
 * Повторить безопасно: ключ операции до ответа сервера остаётся прежним (см. fetchWithAuth).
 */
const NO_ANSWER = 'Сервер не ответил. Проверьте связь и повторите: второй раз деньги не спишутся.';

async function fetchWithAuth(url: string, options: RequestInit = {}) {
  const token = localStorage.getItem('authToken');
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const mutation = url.startsWith('/p2p/') && options.method && options.method !== 'GET';
  const fingerprint = `${token}:${options.method}:${url}:${options.body ?? ''}`;
  if (mutation) {
    // Сетевой сбой сохраняет ключ для повтора; ответ сервера завершает логическую операцию.
    if (!pendingP2P.has(fingerprint)) pendingP2P.set(fingerprint, crypto.randomUUID());
    Object.assign(headers, { 'X-P2P-Version': '2', 'Idempotency-Key': pendingP2P.get(fingerprint) });
  }
  const response = await fetch(`${API_BASE}${url}`, { ...options, headers });
  const result = await response.json();
  if (mutation) pendingP2P.delete(fingerprint);
  return result;
}

// ==========================================
// STORE ТИПЫ
// ==========================================

interface P2PStats {
  openOffers: number;
  availableAmount: string;
  averageRate: number;
  totalLoans: number;
  activeLoans: number;
  paidLoans: number;
  defaultedLoans: number;
  totalVolume: string;
}

interface OfflineTrade {
  session: number;
  type: 'profit' | 'loss';
  asset: string;
  action: string;
  amount: string;
  profit: string;
  returnPercent: string;
}

interface OfflineProfitResult {
  hasOfflineProfit: boolean;
  reason?: string;
  offlineMinutes?: number;
  offlineTimeFormatted?: string;
  tradesExecuted?: number;
  totalProfit?: string;
  trades?: OfflineTrade[];
  riskTolerance?: string;
  efficiencyPercent?: number;
}

interface AutoTraderStats extends TraderCapital {
  tradesThisHour: number;
  lastHourReset: number;
  isPaused: boolean;
  pauseReason: string;
  /** Показывать ли блок «Защита капитала». */
  capitalProtectionActive: boolean;
}

/** Чем кончилась попытка выполнить совет: причину отказа показываем игроку. */
export interface ExecuteResult {
  success: boolean;
  error?: string;
  /** Что именно сделано: сумма могла оказаться меньше предложенной. */
  message?: string;
}

interface AdvisorStore {
  // Конфигурация помощника
  advisor: FinancialAdvisorConfig;

  // AI анализ рынка
  marketAnalysis: AIMarketAnalysis | null;
  lastAnalysisUpdate: number;
  isLoadingAnalysis: boolean;

  // Рекомендации
  recommendations: AdvisorRecommendation[];
  /** Советы уже приходили: пустой список значит «нечего советовать», а не «ещё считаем» (bigplan 77). */
  adviceLoaded: boolean;

  // P2P данные (кэш)
  p2pOffers: P2PLoanOffer[];
  myP2POffers: P2PLoanOffer[];
  myLoansAsLender: P2PLoan[];
  myLoansAsBorrower: P2PLoan[];
  p2pStats: P2PStats | null;
  p2pCreditScore: number;
  p2pRequests: { id: string; borrowerName: string; amount: string; interestRate: number; termDays: number; purpose: string; expiresAt: number }[];
  fetchP2PRequests: () => Promise<void>;
  fundP2PRequest: (id: string) => Promise<{ success: boolean; error?: string }>;

  // AI дивиденды
  dividendPrediction: AIDividendPrediction | null;
  lastDividendUpdate: number;

  // AI статус
  aiEnabled: boolean;

  // Интервал автотрейдера
  autoTraderInterval: ReturnType<typeof setInterval> | null;

  // Статистика автотрейдера
  autoTraderStats: AutoTraderStats;

  // Действия
  purchaseAdvisor: (tier: FinancialAdvisorTier, payCredits: (amount: Decimal) => boolean) => boolean;
  upgradeToPremiun: (payCredits: (amount: Decimal) => boolean) => boolean;
  updateAdvisorSettings: (settings: Partial<FinancialAdvisorConfig['autoTrading']>) => void;
  startAutoTrader: () => void;
  stopAutoTrader: () => void;

  // AI
  checkAIStatus: () => Promise<void>;
  fetchMarketAnalysis: (prices: Record<string, string>) => Promise<void>;
  fetchRecommendations: () => Promise<void>;
  executeRecommendation: (id: string) => Promise<ExecuteResult>;
  fetchAIDividends: (stocks: Array<{ id: string; symbol: string; sector: string; dividendYield: number; currentPrice: string }>) => Promise<AIDividendPrediction | null>;
  getAIDividendYield: (stockId: string) => number | null;

  // P2P
  fetchP2POffers: () => Promise<void>;
  fetchMyP2PData: () => Promise<void>;
  fetchP2PStats: () => Promise<void>;
  createP2POffer: (
    amount: string,
    interestRate: number,
    termDays: number,
    minCreditScore: number,
    requiresCollateral?: boolean
  ) => Promise<{ success: boolean; error?: string }>;
  cancelP2POffer: (offerId: string) => Promise<{ success: boolean; error?: string }>;
  borrowP2P: (
    offerId: string,
    creditScore: number
  ) => Promise<{ success: boolean; amountReceived?: string; error?: string }>;
  payP2PLoan: (loanId: string, amount: string) => Promise<{ success: boolean; error?: string }>;
  /** Закрыть весь остаток из своего залога, не дожидаясь срока. */
  payP2PFromCollateral: (loanId: string) => Promise<{ success: boolean; error?: string }>;

  // Офлайн-трейдинг
  offlineProfit: OfflineProfitResult | null;
  saveOfflineState: (slotId: number) => Promise<void>;
  calculateOfflineProfit: (slotId: number) => Promise<OfflineProfitResult | null>;
  sendHeartbeat: (slotId: number) => Promise<void>;
  clearOfflineProfit: () => void;

  // Автоматический трейдинг
  runAutoTrader: () => Promise<void>;

  // Сброс
  resetAdvisor: () => void;
}

// ==========================================
// НАЧАЛЬНОЕ СОСТОЯНИЕ
// ==========================================

const INITIAL_ADVISOR_STATE: FinancialAdvisorConfig = {
  tier: 'none',
  autoTrading: {
    enabled: false,
    maxInvestmentPercent: 10,
    // Уверенность советов биржи держится около 0.53: при прежних 0.7 проходил один из семи,
    // а почти все советы одного профиля не проходили никогда (аудит 12.2026, п. 52).
    // Ниже не опускать: уверенность меньше 0.5 не бывает, и порог 0.5 — это «без отбора». На модели рынка 0.55
    // находит покупку в 40–60 % часов и приносит больше, чем 0.50–0.53 (bigplan 78).
    minConfidence: 0.55,
    riskTolerance: 'medium',
    allowLoans: false,
    allowLending: false,
    takeProfitPercent: 10, // Фиксировать при +10%
    stopLossPercent: 5, // Продавать при -5%
  },
};

const INITIAL_TRADER_STATS: AutoTraderStats = {
  tradesThisHour: 0,
  lastHourReset: 0,
  totalProfitLoss: '0',
  isPaused: false,
  pauseReason: '',
  tradingCapital: '0',
  frozenProfit: '0',
  accumulatedLoss: '0',
  capitalProtectionActive: true,
  totalSavedToSavings: '0',
};

// ==========================================
// ИСПОЛНЕНИЕ СОВЕТОВ
// ==========================================

type TradeResult = ExecuteResult & { profit?: Decimal };

const findStock = (targetId: string) => findAdviceStock(targetId, useFinanceStore.getState().stocks);

/** Деньги, пределы и портфель на сейчас — одни и те же для суммы на кнопке совета и для самой сделки. */
export function adviceFacts(): AdviceFacts {
  const finance = useFinanceStore.getState();
  const { account, cash } = bankMoneyFacts();
  return {
    money: purchasePower(account, cash),
    fundRoom: roomLeft(incomeRoom('fund')),
    stockRoom: finance.getStockBuyAllowance().left,
    dividendRoom: roomLeft(incomeRoom('stock')),
    heldStocks: finance.positions.map((p) => p.stockId),
    heldFunds: finance.fundInvestments.map((i) => i.fundId),
  };
}

/**
 * Одна дорога от совета к сделке — для кнопки «Выполнить» и для автотрейдера.
 *
 * Аудит 12.2026, п. 134: кнопка передавала сумму в ₡ туда, где ждут ЧИСЛО АКЦИЙ («купить на
 * 5000 ₡» становилось «купить 5000 штук»), сделка отклонялась, а совет всё равно помечался
 * «Выполнено». У автотрейдера была своя, исправная копия — теперь она одна.
 *
 * Деньги — счёт в банке и касса базы вместе, как у покупок во «Вложениях» (bigplan 77): только по счёту советник
 * отвечал «нет денег» тому, у кого в кассе двадцать миллионов.
 *
 * @param traderMax потолок одной покупки автотрейдера, ₡. Он торгует только со счёта: кассу базы без спроса не тратит.
 */
function executeTrade(rec: AdvisorRecommendation, traderMax?: Decimal): TradeResult {
  const finance = useFinanceStore.getState();
  const stock = findStock(rec.targetId);
  const facts = adviceFacts();
  const purchase = advicePurchase(rec, traderMax ? { ...facts, money: D(finance.bank.balance) } : facts);
  if (purchase?.refusal) return { success: false, error: purchase.refusal };
  const cost = purchase && (traderMax ? purchase.cost.min(traderMax) : purchase.cost);
  const amount = D(rec.amount ?? '0');

  switch (rec.type) {
    case 'buy_stock': {
      if (!stock || !cost) return { success: false, error: 'Акция не найдена' };
      // Комиссия входит в сумму; хвост 1e-9 — запас на округление, чтобы не попросить больше баланса.
      const spend = cost.div(1 + FINANCE_CONFIG.STOCK_TRADING_FEE).mul(1 - 1e-9);
      const result = finance.buyStock(stock.id, spend.div(D(stock.currentPrice)));
      return { ...result, message: `Куплены акции ${stock.symbol} на ${formatNumber(cost)} ₡` };
    }
    case 'sell_stock': {
      const position = stock && finance.positions.find((p) => p.stockId === stock.id);
      if (!stock || !position) return { success: false, error: 'Этих акций в портфеле нет' };
      const result = finance.sellStock(stock.id, D(position.shares));
      return { ...result, message: `Проданы все акции ${stock.symbol}` };
    }
    case 'buy_fund': {
      if (!cost) return { success: false, error: 'Фонд не найден' };
      const result = finance.investInFund(rec.targetId, cost);
      return { ...result, message: `Вложено в фонд «${getFundDefinition(rec.targetId)?.name ?? ''}»: ${formatNumber(cost)} ₡` };
    }
    case 'sell_fund': {
      const investment = finance.fundInvestments.find((i) => i.fundId === rec.targetId);
      if (!investment) return { success: false, error: 'Паёв этого фонда в портфеле нет' };
      const result = finance.withdrawFromFund(rec.targetId, D(investment.shares));
      return { ...result, message: 'Паи фонда проданы' };
    }
    case 'take_loan':
      if (amount.lte(0)) return { success: false, error: 'Советник не назвал сумму: оформите кредит на вкладке «Займы»' };
      return { ...finance.takeLoan(rec.targetId, amount), message: `Взят кредит на ${formatNumber(amount)} ₡` };
    case 'pay_loan':
      if (amount.lte(0)) return { success: false, error: 'Советник не назвал сумму: погасите кредит на вкладке «Займы»' };
      return { ...finance.makePayment(rec.targetId, amount), message: 'Платёж по кредиту внесён' };
    default:
      return { success: false, error: 'Этот совет выполняется вручную: «Займы», «Я дал в долг»' };
  }
}

/*
 * ДОЛГ ДРУГИМ ИГРОКАМ — для дохода вклада и вложений (bigplan 72): заёмное его не приносит, а о
 * займах знает только сервер. Держим отдельно от `myLoansAsBorrower`: тот при ошибке ответа
 * становится пустым списком, и сбой связи выглядел бы как «долгов нет».
 */
let playerDebt: Decimal | null = null;
let playerDebtAskedAt = 0;
/** Займы меняются редко, а после своих действий список перечитывается сразу. */
const PLAYER_DEBT_REFRESH_MS = 5 * 60_000;
const PLAYER_DEBT_RETRY_MS = 60_000;

function rememberPlayerDebt(loans: P2PLoan[]): void {
  playerDebt = unsecuredDebt(loans);
}

/** null — сервер ещё не отвечал. Сам спрашивает, когда ответ устарел; зовётся, только если есть что начислять. */
function currentPlayerDebt(): Decimal | null {
  const age = Date.now() - playerDebtAskedAt;
  if (age < 0 || age >= (playerDebt === null ? PLAYER_DEBT_RETRY_MS : PLAYER_DEBT_REFRESH_MS)) {
    playerDebtAskedAt = Date.now();
    fetchWithAuth('/p2p/my/loans-as-borrower')
      .then((res) => {
        if (res.ok) rememberPlayerDebt(res.loans);
      })
      .catch(() => {}); // нет связи — спросим снова, прежний ответ остаётся в силе
  }
  return playerDebt;
}

/*
 * ЗАЙМЫ МЕЖДУ ИГРОКАМИ — для «Чистой стоимости» (bigplan 73). null — сервер ещё не отвечал. Нет ни займов, ни
 * своих предложений — меняться нечему, и после первого ответа больше не спрашиваем: это четыре запроса.
 */
let playerLoans: { lent: Decimal; borrowed: Decimal } | null = null;
let playerLoansAskedAt = 0;
let playerLoansSettled = false;

function rememberPlayerLoans(asLender: P2PLoan[], asBorrower: P2PLoan[], hasOffers: boolean): void {
  // Просроченный дотла (`defaulted`) заём — всё ещё долг, пока остаток не погашен.
  const open = (loans: P2PLoan[]) => loans.filter((l) => l.status === 'active' || l.status === 'defaulted');
  const left = (loans: P2PLoan[]) =>
    open(loans).reduce((sum, l) => sum.add(D(l.remainingBalance)), D(0));
  playerLoans = { lent: left(asLender), borrowed: left(asBorrower) };
  playerLoansSettled = !hasOffers && open([...asLender, ...asBorrower]).every((l) => D(l.remainingBalance).lte(0));
}

function refreshPlayerLoans(): void {
  const age = Date.now() - playerLoansAskedAt;
  if (!playerLoansSettled && (age < 0 || age >= (playerLoans === null ? PLAYER_DEBT_RETRY_MS : PLAYER_DEBT_REFRESH_MS))) {
    void useAdvisorStore.getState().fetchMyP2PData();
  }
}

/**
 * Номер загруженной партии. Автотрейдер ждёт ответа сервера, а за это время игрок может открыть
 * другой слот: без сверки сделки и статистика старого слота попадали бы в новый.
 */
let slotEpoch = 0;

// ==========================================
// СОЗДАНИЕ STORE
// ==========================================

/*
 * Здесь был `persist` с ключом 'advisor-storage' — один на БРАУЗЕР. Советник за 500 000 ₡
 * доставался следующему вошедшему аккаунту и сразу торговал на его деньги, а на другом устройстве
 * пропадал (аудит 12.2026, п. 43). Теперь он лежит в сейве слота, рядом с финансами: см.
 * registerAdvisorBridge внизу файла.
 */
/**
 * С чем автотрейдер остаётся без игрока. Профиль риска — в словах сервера: туда уходило «high»,
 * он такого не знает, и без игрока все торговали как «сбалансированные» (аудит 12.2026, п. 208).
 */
export function offlineTradingState() {
  const { autoTrading } = useAdvisorStore.getState().advisor;
  const finance = useFinanceStore.getState();
  return {
    autotraderEnabled: autoTrading.enabled,
    riskTolerance: RISK_PROFILE[autoTrading.riskTolerance] ?? RISK_PROFILE.medium,
    maxInvestmentPercent: autoTrading.maxInvestmentPercent,
    takeProfitPercent: autoTrading.takeProfitPercent,
    stopLossPercent: autoTrading.stopLossPercent,
    portfolio: finance.positions,
    balance: finance.bank.balance,
  };
}

export const useAdvisorStore = create<AdvisorStore>()(
    (set, get) => ({
      advisor: INITIAL_ADVISOR_STATE,
      marketAnalysis: null,
      lastAnalysisUpdate: 0,
      isLoadingAnalysis: false,
      recommendations: [],
      adviceLoaded: false,
      p2pOffers: [],
      myP2POffers: [],
      myLoansAsLender: [],
      myLoansAsBorrower: [],
      p2pStats: null,
      p2pCreditScore: 500,
      p2pRequests: [],
      dividendPrediction: null,
      lastDividendUpdate: 0,
      aiEnabled: false,
      autoTraderInterval: null,
      autoTraderStats: INITIAL_TRADER_STATS,
      
      // Офлайн-прибыль
      offlineProfit: null,

      // ========================================
      // ПОКУПКА ПОМОЩНИКА
      // ========================================

      purchaseAdvisor: (tier, payCredits) => {
        if (tier === 'none') return true;

        const priceData = ADVISOR_PRICES[tier];
        const price = D(priceData.credits);

        if (!payCredits(price)) {
          return false;
        }

        set({
          advisor: {
            ...get().advisor,
            tier,
            purchasedAt: Date.now(),
          },
        });

        // Для премиума автоматически запускаем автотрейдер
        if (tier === 'premium') {
          get().startAutoTrader();
        }

        return true;
      },

      upgradeToPremiun: (payCredits) => {
        const state = get();
        
        if (state.advisor.tier !== 'basic') {
          return false;
        }

        // Цена апгрейда = разница между премиум и базовым
        const upgradeCost = D(ADVISOR_PRICES.premium.credits).sub(D(ADVISOR_PRICES.basic.credits));

        if (!payCredits(upgradeCost)) {
          return false;
        }

        set({
          advisor: {
            ...state.advisor,
            tier: 'premium',
            purchasedAt: Date.now(),
          },
        });

        // Запускаем автотрейдер
        get().startAutoTrader();

        return true;
      },

      updateAdvisorSettings: (settings) => {
        set({
          advisor: {
            ...get().advisor,
            autoTrading: {
              ...get().advisor.autoTrading,
              ...settings,
            },
          },
        });

        // Если включили/выключили автоторговлю
        const state = get();
        if (state.advisor.tier === 'premium') {
          if (settings.enabled === true) {
            state.startAutoTrader();
          } else if (settings.enabled === false) {
            state.stopAutoTrader();
          }
        }
      },

      startAutoTrader: () => {
        const state = get();
        
        console.log('[AutoTrader] Starting...');
        
        // Останавливаем предыдущий если есть
        if (state.autoTraderInterval) {
          clearInterval(state.autoTraderInterval);
        }

        // Запускаем автотрейдер каждые 30 секунд
        const interval = setInterval(() => {
          const currentState = get();
          console.log('[AutoTrader] Interval tick');
          if (currentState.advisor.tier === 'premium' && currentState.advisor.autoTrading.enabled) {
            currentState.runAutoTrader();
          }
        }, 30 * 1000); // 30 секунд

        // Первый запуск сразу
        console.log('[AutoTrader] First run');
        if (state.advisor.autoTrading.enabled) {
          state.runAutoTrader();
        }

        set({ autoTraderInterval: interval });
      },

      stopAutoTrader: () => {
        const state = get();
        if (state.autoTraderInterval) {
          clearInterval(state.autoTraderInterval);
          set({ autoTraderInterval: null });
        }
      },

      // ========================================
      // AI СТАТУС И АНАЛИЗ
      // ========================================

      checkAIStatus: async () => {
        try {
          const response = await fetch(`${API_BASE}/ai/status`);
          const data = await response.json();
          if (data.ok) {
            set({ aiEnabled: data.aiEnabled });
          }
        } catch (error) {
          console.error('Error checking AI status:', error);
          set({ aiEnabled: false });
        }
      },

      fetchMarketAnalysis: async (prices) => {
        const state = get();

        // Данные кэшируются на сервере (Oracle), можем запрашивать чаще
        // Но клиент всё равно ограничиваем до 1 раза в минуту для снижения нагрузки
        if (Date.now() - state.lastAnalysisUpdate < 60 * 1000) {
          return;
        }

        set({ isLoadingAnalysis: true });

        try {
          const pricesParam = encodeURIComponent(JSON.stringify(prices));
          const response = await fetchWithAuth(`/ai/market-prediction?prices=${pricesParam}`);

          if (response.ok) {
            const analysis = normalizeMarketAnalysis(response.prediction);

            set({
              marketAnalysis: analysis,
              lastAnalysisUpdate: Date.now(),
              isLoadingAnalysis: false,
            });
          } else {
            set({ isLoadingAnalysis: false });
          }
        } catch (error) {
          console.error('Error fetching market analysis:', error);
          set({ isLoadingAnalysis: false });
        }
      },

      fetchRecommendations: async () => {
        const state = get();

        if (state.advisor.tier === 'none') {
          return;
        }

        try {
          const financeStore = useFinanceStore.getState();
          const money = bankMoneyFacts();
          
          // Определяем профиль риска на основе настроек автотрейдера
          const riskTolerance = RISK_PROFILE[state.advisor.autoTrading.riskTolerance] ?? RISK_PROFILE.medium;

          const response = await fetchWithAuth('/ai/advisor-recommendations', {
            method: 'POST',
            body: JSON.stringify({
              // Паи тоже: без них сервер не советует продавать фонды, которые у игрока есть.
              portfolio: [...financeStore.positions, ...financeStore.fundInvestments],
              // Счёт и касса вместе — столько же, сколько видит сама покупка.
              balance: purchasePower(money.account, money.cash).toString(),
              riskTolerance, // Передаём профиль риска для персонализации
            }),
          });

          if (response.ok && response.recommendations) {
            set({ recommendations: normalizeRecommendations(response.recommendations), adviceLoaded: true });
          }
        } catch (error) {
          console.error('Error fetching recommendations:', error);
        }
      },

      executeRecommendation: async (id) => {
        const rec = get().recommendations.find((r) => r.id === id);

        if (!rec || rec.executed) {
          return { success: false, error: 'Совет уже выполнен или устарел' };
        }

        const { success, error, message } = executeTrade(rec);
        // «Выполнено» — только если сделка прошла: раньше отметка ставилась и на отказ (п. 134).
        if (!success) return { success, error };

        set({
          recommendations: get().recommendations.map((r) =>
            r.id === id ? { ...r, executed: true, executedAt: Date.now(), result: 'success' } : r
          ),
        });
        return { success, message };
      },

      // ========================================
      // AI ДИВИДЕНДЫ
      // ========================================

      fetchAIDividends: async (_stocks) => {
        const state = get();

        // Дивиденды теперь кэшируются на сервере (Oracle)
        // Клиент ограничиваем до 1 раза в 5 минут
        const DIVIDEND_UPDATE_INTERVAL = 5 * 60 * 1000;
        if (Date.now() - state.lastDividendUpdate < DIVIDEND_UPDATE_INTERVAL) {
          return state.dividendPrediction;
        }

        try {
          // Больше не нужно передавать stocks - сервер хранит данные для всех акций
          const response = await fetchWithAuth('/ai/dividends', {
            method: 'POST',
            body: JSON.stringify({}),
          });

          if (response.ok) {
            const prediction: AIDividendPrediction = {
              dividendUpdates: normalizeDividends(response.dividendUpdates),
              marketConditions:
                typeof response.marketConditions === 'string' ? response.marketConditions : 'Стабильные условия',
              generatedAt: Date.now(),
              source: response.source === 'ai' ? 'ai' : 'fallback',
            };

            set({
              dividendPrediction: prediction,
              lastDividendUpdate: Date.now(),
            });

            return prediction;
          }

          return null;
        } catch (error) {
          console.error('Error fetching AI dividends:', error);
          return null;
        }
      },

      getAIDividendYield: (stockId) => {
        const state = get();

        if (!state.dividendPrediction || !state.dividendPrediction.dividendUpdates) {
          return null;
        }

        const update = state.dividendPrediction.dividendUpdates.find((u) => u.stockId === stockId);
        return update ? update.newYield : null;
      },

      // ========================================
      // P2P КРЕДИТОВАНИЕ
      // ========================================

      fetchP2POffers: async () => {
        try {
          const response = await fetchWithAuth('/p2p/offers');

          if (response.ok) {
            set({ p2pOffers: response.offers });
          }
        } catch (error) {
          console.error('Error fetching P2P offers:', error);
        }
      },

      fetchMyP2PData: async () => {
        // Этот ответ расскажет и о долге: отдельный запрос о нём в ближайшие минуты лишний.
        playerDebtAskedAt = playerLoansAskedAt = Date.now();
        try {
          const [offersRes, lenderRes, borrowerRes, profileRes] = await Promise.all([
            fetchWithAuth('/p2p/my/offers'),
            fetchWithAuth('/p2p/my/loans-as-lender'),
            fetchWithAuth('/p2p/my/loans-as-borrower'),
            fetchWithAuth('/p2p/my/profile'),
          ]);

          if (borrowerRes.ok) rememberPlayerDebt(borrowerRes.loans);
          if (borrowerRes.ok && lenderRes.ok) {
            rememberPlayerLoans(
              lenderRes.loans,
              borrowerRes.loans,
              !offersRes.ok || ((offersRes.offers ?? []) as { status: string }[]).some((o) => o.status === 'active' || o.status === 'open'),
            );
          }
          set({
            p2pCreditScore: profileRes.ok ? profileRes.profile.score : get().p2pCreditScore,
            myP2POffers: offersRes.ok ? offersRes.offers : [],
            myLoansAsLender: lenderRes.ok ? lenderRes.loans : [],
            myLoansAsBorrower: borrowerRes.ok ? borrowerRes.loans : [],
          });
        } catch (error) {
          console.error('Error fetching my P2P data:', error);
        }
      },

      fetchP2PStats: async () => {
        try {
          const response = await fetchWithAuth('/p2p/stats');

          if (response.ok) {
            set({ p2pStats: response.stats });
          }
        } catch (error) {
          console.error('Error fetching P2P stats:', error);
        }
      },

      fetchP2PRequests: async () => {
        try {
          const response = await fetchWithAuth('/p2p/requests');
          if (response.ok) set({ p2pRequests: response.requests });
        } catch (error) { console.error('Не удалось загрузить запросы финансирования', error); }
      },

      fundP2PRequest: async (id) => {
        try {
          const response = await fetchWithAuth(`/p2p/requests/${id}/fund`, { method: 'POST' });
          if (!response.ok) return { success: false, error: serverErrorText(response, 'Не удалось выдать заём') };
          await Promise.all([get().fetchMyP2PData(), get().fetchP2PRequests()]);
          return { success: true };
        } catch { return { success: false, error: NO_ANSWER }; }
      },

      createP2POffer: async (amount, interestRate, termDays, minCreditScore, requiresCollateral = false) => {
        try {
          const response = await fetchWithAuth('/p2p/offers', {
            method: 'POST',
            body: JSON.stringify({ amount, interestRate, termDays, minCreditScore, requiresCollateral }),
          });

          if (response.ok) {
            await get().fetchMyP2PData();
            void get().fetchP2PStats();
            return { success: true };
          }

          return { success: false, error: serverErrorText(response, 'Не удалось создать предложение') };
        } catch {
          return { success: false, error: NO_ANSWER };
        }
      },

      cancelP2POffer: async (offerId) => {
        try {
          const response = await fetchWithAuth(`/p2p/offers/${offerId}`, {
            method: 'DELETE',
          });

          // И при отказе тоже: «уже взяли» значит, что список на экране устарел (bigplan 77).
          await get().fetchMyP2PData();
          void get().fetchP2PStats();
          return response.ok ? { success: true } : { success: false, error: serverErrorText(response, 'Не удалось отменить предложение') };
        } catch {
          return { success: false, error: NO_ANSWER };
        }
      },

      borrowP2P: async (offerId, creditScore) => {
        try {
          const response = await fetchWithAuth(`/p2p/borrow/${offerId}`, {
            method: 'POST',
            body: JSON.stringify({ creditScore }),
          });

          // Отказ «уже закрыто» — тоже повод перечитать: иначе предложение стояло бы с живой кнопкой до полуминуты.
          await Promise.all([get().fetchMyP2PData(), get().fetchP2POffers()]);
          void get().fetchP2PStats();
          if (response.ok) return { success: true, amountReceived: response.amountReceived };

          return { success: false, error: serverErrorText(response, 'Не удалось взять заём') };
        } catch {
          return { success: false, error: NO_ANSWER };
        }
      },

      payP2PLoan: async (loanId, amount) => {
        try {
          const response = await fetchWithAuth(`/p2p/loans/${loanId}/pay`, {
            method: 'POST',
            body: JSON.stringify({ amount }),
          });

          if (response.ok) {
            await get().fetchMyP2PData();
            return { success: true };
          }

          return { success: false, error: serverErrorText(response, 'Платёж не прошёл') };
        } catch {
          return { success: false, error: NO_ANSWER };
        }
      },

      payP2PFromCollateral: async (loanId) => {
        try {
          const response = await fetchWithAuth(`/p2p/loans/${loanId}/pay-collateral`, { method: 'POST', body: '{}' });
          await get().fetchMyP2PData();
          return response.ok ? { success: true } : { success: false, error: serverErrorText(response, 'Не удалось закрыть заём из залога') };
        } catch {
          return { success: false, error: NO_ANSWER };
        }
      },

      // ========================================
      // АВТОМАТИЧЕСКИЙ ТРЕЙДИНГ
      // ========================================

      runAutoTrader: async () => {
        const state = get();

        console.log('[AutoTrader] Running...', {
          tier: state.advisor.tier,
          enabled: state.advisor.autoTrading.enabled,
        });

        if (state.advisor.tier !== 'premium' || !state.advisor.autoTrading.enabled) {
          console.log('[AutoTrader] Skipped - not premium or disabled');
          return;
        }

        // Проверяем stop-loss
        if (state.autoTraderStats.isPaused) {
          console.log('[AutoTrader] PAUSED:', state.autoTraderStats.pauseReason);
          return;
        }

        // Пока цены не с сервера, торги закрыты: решать по базовым или выдуманным ценам нечего.
        if (!isStockPriceSourceServer()) return;

        const epoch = slotEpoch;
        const { autoTrading } = state.advisor;
        const financeStore = useFinanceStore.getState();
        const balance = D(financeStore.bank.balance);
        
        // === КОНСТАНТЫ ЗАЩИТЫ КАПИТАЛА ===
        const ABSOLUTE_MAX_TRADE = D(20000);     // Макс. сумма одной сделки
        
        // Сбрасываем счётчик сделок каждый час
        const now = Date.now();
        let stats = { ...state.autoTraderStats };
        if (now - stats.lastHourReset > 60 * 60 * 1000) {
          stats = {
            ...stats,
            tradesThisHour: 0,
            lastHourReset: now,
          };
        }
        
        // === ИНИЦИАЛИЗАЦИЯ СИСТЕМЫ ЗАЩИТЫ КАПИТАЛА ===
        // Инициализируем торговый капитал если нужно
        if (stats.tradingCapital === '0' || D(stats.tradingCapital).lte(0)) {
          // Торговый капитал = min(% от баланса, ABSOLUTE_MAX_TRADE)
          const initialCapital = Decimal.min(
            balance.mul(autoTrading.maxInvestmentPercent / 100),
            ABSOLUTE_MAX_TRADE
          );
          stats.tradingCapital = initialCapital.toString();
          console.log('[AutoTrader] Initialized trading capital:', stats.tradingCapital);
        }
        
        // === ЗАРАБОТАННОЕ — НА ВКЛАД ===
        const unfreeze = planUnfreeze(stats);
        // Деньги могут быть вложены в новые бумаги — тогда перевод ждёт следующего цикла.
        if (unfreeze && (unfreeze.toSavings.lte(0) || financeStore.depositToSavings(unfreeze.toSavings))) {
          stats = unfreeze.next;
          console.log('[AutoTrader] Transferred to savings:', unfreeze.toSavings.toString());
        }
        
        // Проверяем лимит сделок
        if (stats.tradesThisHour >= TRADER_TRADES_PER_HOUR) {
          console.log('[AutoTrader] Hourly trade limit reached:', stats.tradesThisHour);
          set({ autoTraderStats: stats });
          return;
        }
        
        // === РАСЧЁТ ДОСТУПНОЙ СУММЫ ДЛЯ ТОРГОВЛИ ===
        // Эффективный капитал = торговый капитал - накопленные убытки
        let effectiveTradingCapital = D(stats.tradingCapital).sub(D(stats.accumulatedLoss));
        
        // Если эффективный капитал истощён, но на балансе есть деньги - пересчитываем
        // Это позволяет продолжать торговлю, беря новый капитал из доступных средств
        if (effectiveTradingCapital.lt(100) && balance.gt(1000)) {
          console.log('[AutoTrader] Effective capital exhausted, recalculating from balance...');
          
          // Новый торговый капитал = min(% от баланса, абсолютный лимит)
          const newTradingCapital = Decimal.min(
            balance.mul(autoTrading.maxInvestmentPercent / 100),
            ABSOLUTE_MAX_TRADE
          );
          
          // Сбрасываем систему защиты для нового цикла
          // НО сохраняем замороженную прибыль и общую статистику!
          stats.tradingCapital = newTradingCapital.toString();
          stats.accumulatedLoss = '0';
          
          effectiveTradingCapital = newTradingCapital;
          
          console.log('[AutoTrader] New trading capital set:', stats.tradingCapital);
        }
        
        // Используем меньшее из: эффективный капитал, % от баланса, абсолютный лимит
        const maxInvestment = Decimal.min(
          Decimal.min(effectiveTradingCapital, balance.mul(autoTrading.maxInvestmentPercent / 100)),
          ABSOLUTE_MAX_TRADE
        );
        
        // Не торгуем если капитал слишком мал
        if (maxInvestment.lt(100)) {
          console.log('[AutoTrader] Effective capital too low:', maxInvestment.toString());
          set({ autoTraderStats: stats });
          return;
        }
        
        console.log('[AutoTrader] Capital Protection Status:', {
          tradingCapital: stats.tradingCapital,
          frozenProfit: stats.frozenProfit,
          accumulatedLoss: stats.accumulatedLoss,
          effectiveCapital: effectiveTradingCapital.toString(),
          maxInvestment: maxInvestment.toString(),
          totalSavedToSavings: stats.totalSavedToSavings,
        });

        let executedCount = 0;

        console.log('[AutoTrader] Settings:', {
          maxInvestmentPercent: autoTrading.maxInvestmentPercent,
          minConfidence: autoTrading.minConfidence,
          riskTolerance: autoTrading.riskTolerance,
          balance: balance.toString(),
          maxInvestment: maxInvestment.toString(),
          tradesThisHour: stats.tradesThisHour,
        });

        // === АВТОМАТИЧЕСКАЯ ФИКСАЦИЯ ПРИБЫЛИ / УБЫТКОВ ===
        const takeProfitPercent = autoTrading.takeProfitPercent || 10;
        const positionStopLoss = autoTrading.stopLossPercent || 5;
        
        console.log('[AutoTrader] Checking positions for take-profit/stop-loss:', {
          takeProfitPercent,
          positionStopLoss,
        });

        const currentFinanceState = useFinanceStore.getState();
        for (const position of currentFinanceState.positions) {
          const stock = currentFinanceState.stocks.find(s => s.id === position.stockId);
          if (!stock) continue;

          const avgPrice = D(position.avgBuyPrice);
          const currentPrice = D(stock.currentPrice);
          const shares = D(position.shares);
          
          if (shares.lte(0)) continue;

          const profitPercent = currentPrice.sub(avgPrice).div(avgPrice).mul(100).toNumber();
          
          console.log(`[AutoTrader] Position ${stock.symbol}: profit ${profitPercent.toFixed(1)}%`);

          // Take-profit: продаём если выросли на X%
          if (profitPercent >= takeProfitPercent) {
            console.log(`[AutoTrader] TAKE-PROFIT: ${stock.symbol} +${profitPercent.toFixed(1)}% - selling all`);
            const result = currentFinanceState.sellStock(stock.id, shares);
            if (result.success) {
              executedCount++;
              stats = recordClosedTrade(stats, result.profit);
              stats.tradesThisHour++;
              console.log(`[AutoTrader] Sold ${stock.symbol}, profit: ${result.profit?.toString()}`);
            }
            continue;
          }

          // Stop-loss для позиции: продаём если упали на X%
          if (profitPercent <= -positionStopLoss) {
            console.log(`[AutoTrader] POSITION STOP-LOSS: ${stock.symbol} ${profitPercent.toFixed(1)}% - selling all`);
            const result = currentFinanceState.sellStock(stock.id, shares);
            if (result.success) {
              executedCount++;
              stats = recordClosedTrade(stats, result.profit);
              stats.tradesThisHour++;
              console.log(`[AutoTrader] Sold ${stock.symbol} at loss: ${result.profit?.toString()}`);
            }
            continue;
          }
        }

        // Также проверяем фонды
        for (const investment of currentFinanceState.fundInvestments) {
          const fund = currentFinanceState.funds.find(f => f.id === investment.fundId);
          if (!fund) continue;

          const invested = D(investment.investedAmount);
          const currentValue = D(investment.currentValue);
          const shares = D(investment.shares);
          
          if (shares.lte(0) || invested.lte(0)) continue;

          const profitPercent = currentValue.sub(invested).div(invested).mul(100).toNumber();
          
          console.log(`[AutoTrader] Fund ${fund.name}: profit ${profitPercent.toFixed(1)}%`);

          // Take-profit для фондов
          if (profitPercent >= takeProfitPercent) {
            console.log(`[AutoTrader] FUND TAKE-PROFIT: ${fund.name} +${profitPercent.toFixed(1)}% - withdrawing all`);
            const result = currentFinanceState.withdrawFromFund(fund.id, shares);
            if (result.success) {
              executedCount++;
              stats = recordClosedTrade(stats, result.profit);
              stats.tradesThisHour++;
              console.log(`[AutoTrader] Withdrew from ${fund.name}, profit: ${result.profit?.toString()}`);
            }
            continue;
          }

          // Stop-loss для фондов
          if (profitPercent <= -positionStopLoss) {
            console.log(`[AutoTrader] FUND STOP-LOSS: ${fund.name} ${profitPercent.toFixed(1)}% - withdrawing all`);
            const result = currentFinanceState.withdrawFromFund(fund.id, shares);
            if (result.success) {
              executedCount++;
              stats = recordClosedTrade(stats, result.profit);
              stats.tradesThisHour++;
            }
            continue;
          }
        }

        // Обновляем статистику после фиксации
        set({ autoTraderStats: stats });

        // Получаем свежие рекомендации
        await get().fetchRecommendations();
        if (epoch !== slotEpoch) return;

        const allRecs = get().recommendations;
        console.log('[AutoTrader] All recommendations:', allRecs.length);

        const recommendations = allRecs
          .filter((r) => !r.executed && r.confidence >= autoTrading.minConfidence)
          .sort((a, b) => b.confidence - a.confidence);

        console.log('[AutoTrader] Filtered recommendations:', recommendations.length);

        for (const rec of recommendations) {
          console.log('[AutoTrader] Checking rec:', {
            type: rec.type,
            targetId: rec.targetId,
            confidence: rec.confidence,
            amount: rec.amount,
          });

          // Проверяем тип рекомендации и настройки
          if (rec.type === 'take_loan' && !autoTrading.allowLoans) {
            console.log('[AutoTrader] Skipped - loans not allowed');
            continue;
          }
          if (rec.type === 'lend_credits' && !autoTrading.allowLending) {
            console.log('[AutoTrader] Skipped - lending not allowed');
            continue;
          }

          // Для погашения кредита - умная стратегия
          if (rec.type === 'pay_loan') {
            const currentBalance = D(useFinanceStore.getState().bank.balance);
            const loanAmount = D(rec.amount || '0'); // Полная сумма долга
            
            // Стратегия погашения:
            // 1. Если баланс >= 1.5x долга - можем закрыть полностью
            // 2. Иначе - платим не более 10% от баланса
            
            let payAmount: Decimal;
            
            if (currentBalance.gte(loanAmount.mul(1.5))) {
              // Достаточно денег - закрываем полностью
              payAmount = loanAmount;
              console.log('[AutoTrader] Full loan payoff - balance is 1.5x+ of debt');
            } else {
              // Платим частями - максимум 10% от баланса
              payAmount = Decimal.min(loanAmount, currentBalance.mul(0.1));
              console.log('[AutoTrader] Partial payment - 10% of balance');
            }
            
            if (payAmount.lte(100)) {
              console.log('[AutoTrader] Skipped - payment amount too small:', payAmount.toString());
              continue;
            }
            
            console.log('[AutoTrader] Paying loan:', payAmount.toString(), 'of', loanAmount.toString());
            const result = financeStore.makePayment(rec.targetId, payAmount);
            if (result.success) {
              executedCount++;
              set({
                recommendations: get().recommendations.map((r) =>
                  r.id === rec.id ? { ...r, executed: true, executedAt: Date.now(), result: 'success' } : r
                ),
              });
            }
            continue;
          }

          // Советы повторяются каждые 30 секунд: без вычета уже купленного бот докупал бы одну и
          // ту же бумагу снова и снова, пока не вложит в неё весь счёт.
          let room = maxInvestment;
          if (rec.type === 'buy_stock' || rec.type === 'buy_fund') {
            const current = useFinanceStore.getState();
            const held = rec.type === 'buy_stock'
              ? current.positions.find((p) => p.stockId === findStock(rec.targetId)?.id)
              : current.fundInvestments.find((i) => i.fundId === rec.targetId);
            if (held) room = room.sub(D(held.currentValue));
            // Предел дохода занят — покупка не принесёт ничего, деньги просто застряли бы в ней (bigplan 77).
            if (!isAdviceUseful(rec, adviceFacts()) || D(rec.amount || '0').min(room).lt(TRADER_MIN_BUY)) {
              console.log('[AutoTrader] Skipped - amount too small');
              continue;
            }
          }

          const { success, error, profit } = executeTrade(rec, room);
          if (!success) console.log('[AutoTrader] Failed:', rec.type, rec.targetId, error);
          else if (profit) stats = recordClosedTrade(stats, profit);
          
          console.log('[AutoTrader] Execution result:', success);
          
          if (success) {
            executedCount++;
            stats.tradesThisHour++;
            set({
              recommendations: get().recommendations.map((r) =>
                r.id === rec.id ? { ...r, executed: true, executedAt: Date.now(), result: 'success' } : r
              ),
              autoTraderStats: stats,
            });
            
            // Проверяем лимит сделок после каждой
            if (stats.tradesThisHour >= TRADER_TRADES_PER_HOUR) {
              console.log('[AutoTrader] Hourly limit reached, stopping');
              break;
            }
          }
        }

        // Обновляем статистику
        set({ autoTraderStats: stats });

        console.log('[AutoTrader] Finished. Executed:', executedCount, 'P/L:', stats.totalProfitLoss);
      },

      // ========================================
      // ОФЛАЙН-ТРЕЙДИНГ
      // ========================================

      saveOfflineState: async (slotId: number) => {
        if (get().advisor.tier !== 'premium') return;
        
        try {
          await fetchWithAuth('/offline-trading/save-state', {
            method: 'POST',
            body: JSON.stringify({ slotId, ...offlineTradingState() }),
          });
        } catch (error) {
          console.error('[Offline Trading] Failed to save state:', error);
        }
      },

      calculateOfflineProfit: async (slotId: number) => {
        try {
          const response = await fetchWithAuth('/offline-trading/calculate', {
            method: 'POST',
            body: JSON.stringify({ slotId }),
          });
          
          // Ни одной сделки — рассказывать не о чем: окно открывалось с «+0» (аудит 12.2026, п. 208).
          if (response.ok && response.hasOfflineProfit && response.tradesExecuted > 0) {
            const result: OfflineProfitResult = {
              hasOfflineProfit: true,
              offlineMinutes: response.offlineMinutes,
              offlineTimeFormatted: response.offlineTimeFormatted,
              tradesExecuted: response.tradesExecuted,
              totalProfit: response.totalProfit,
              trades: response.trades,
              riskTolerance: response.riskTolerance,
              efficiencyPercent: response.efficiencyPercent,
            };
            
            set({ offlineProfit: result });
            return result;
          }
          
          return null;
        } catch (error) {
          console.error('[Offline Trading] Failed to calculate profit:', error);
          return null;
        }
      },

      sendHeartbeat: async (slotId: number) => {
        try {
          await fetchWithAuth('/offline-trading/heartbeat', {
            method: 'POST',
            body: JSON.stringify({ slotId }),
          });
        } catch {
          // Игнорируем ошибки heartbeat
        }
      },

      clearOfflineProfit: () => {
        set({ offlineProfit: null });
      },

      // ========================================
      // СБРОС
      // ========================================

      resetAdvisor: () => {
        slotEpoch++;
        get().stopAutoTrader();
        set({
          advisor: INITIAL_ADVISOR_STATE,
          marketAnalysis: null,
          lastAnalysisUpdate: 0,
          recommendations: [],
          adviceLoaded: false,
          p2pOffers: [],
          myP2POffers: [],
          myLoansAsLender: [],
          myLoansAsBorrower: [],
          p2pStats: null,
          p2pCreditScore: 500,
          p2pRequests: [],
          offlineProfit: null,
          autoTraderStats: INITIAL_TRADER_STATS,
        });
      },
    })
);

// ==========================================
// СОВЕТНИК В СЕЙВЕ СЛОТА
// ==========================================

/**
 * Советник из старого ключа браузера — чтобы купленный раньше не пропал. Чужим он уже не будет:
 * ключ стирается при каждом входе и выходе (clearAllUserData), то есть дожил до загрузки, только
 * если игрок всё тот же. Сами его не удаляем: советник действовал на всех картах игрока, и
 * каждая из них должна успеть забрать его в свой сейв.
 *
 * Статистику автотрейдера не берём: в ней покупки записаны убытком (п. 133). Порог уверенности
 * 0.7 был значением по умолчанию, при котором трейдер не торговал, — меняем на новое.
 */
function readLegacyAdvisor(): unknown {
  try {
    const advisor = JSON.parse(localStorage.getItem('advisor-storage') ?? 'null')?.state?.advisor;
    if (!advisor || advisor.tier === 'none') return undefined;
    if (advisor.autoTrading?.minConfidence === 0.7) delete advisor.autoTrading.minConfidence;
    return { advisor };
  } catch {
    return undefined;
  }
}

/** Берём из `raw` только поля, совпавшие по типу с образцом: битый сейв даёт значения по умолчанию. */
function pickValid<T extends object>(sample: T, raw: unknown): T {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const valid = Object.entries(sample).map(([key, fallback]) => {
    const v = src[key];
    const ok = typeof v === typeof fallback && (typeof v !== 'number' || Number.isFinite(v));
    return [key, ok ? v : fallback];
  });
  return Object.fromEntries(valid) as T;
}

/**
 * Полная замена состояния советника при загрузке слота. Нет секции — сейв записан до переноса:
 * берём советника из старого ключа браузера, а если и там пусто, он не куплен.
 */
function hydrateAdvisor(raw: unknown): void {
  slotEpoch++;
  useAdvisorStore.getState().stopAutoTrader();

  const section = (raw ?? readLegacyAdvisor()) as { advisor?: Partial<FinancialAdvisorConfig>; autoTraderStats?: unknown } | undefined;
  const saved = section?.advisor;
  const tier = saved?.tier === 'basic' || saved?.tier === 'premium' ? saved.tier : 'none';
  const autoTrading = pickValid(INITIAL_ADVISOR_STATE.autoTrading, saved?.autoTrading);
  if (!(autoTrading.riskTolerance in RISK_PROFILE)) autoTrading.riskTolerance = 'medium';

  useAdvisorStore.setState({
    advisor: {
      tier,
      ...(typeof saved?.purchasedAt === 'number' && { purchasedAt: saved.purchasedAt }),
      autoTrading,
    },
    recommendations: [],
    adviceLoaded: false,
    autoTraderStats: pickValid(INITIAL_TRADER_STATS, section?.autoTraderStats),
  });

  if (tier === 'premium' && autoTrading.enabled) {
    // Гидрация идёт внутри загрузки сейва: торговать начинаем, когда партия уже собрана.
    const epoch = slotEpoch;
    setTimeout(() => {
      if (epoch === slotEpoch) useAdvisorStore.getState().startAutoTrader();
    }, 1000);
  }
}

registerAdvisorBridge({
  serialize: () => {
    const { advisor, autoTraderStats } = useAdvisorStore.getState();
    return { advisor, autoTraderStats };
  },
  hydrate: hydrateAdvisor,
  reset: () => useAdvisorStore.getState().resetAdvisor(),
  dividendYield: (stockId) => useAdvisorStore.getState().getAIDividendYield(stockId),
  playerDebt: currentPlayerDebt,
  playerLoans: () => playerLoans,
  refreshPlayerLoans,
});
