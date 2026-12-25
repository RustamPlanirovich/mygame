/**
 * Finance Store
 * Фаза 6: Zustand store для финансовой системы
 */

import { create } from 'zustand';
import Decimal from 'break_eternity.js';
import type {
  FinanceState,
  Stock,
  StockPosition,
  StockTransaction,
  InvestmentFund,
  FundInvestment,
  Loan,
  LoanProduct,
  CreditScoreEvent,
} from '../core/gameTypes.finance';
import type { Notification } from '../core/gameTypes';
import {
  FINANCE_CONFIG,
  INITIAL_FINANCE_STATE,
} from '../core/gameTypes.finance';
import { computeSavingsInterest } from '../core/systems/savingsInterest';
import {
  addPending,
  clampDividendYield,
  creditedHours,
  dividendHourlyRate,
  fundHourlyRate,
  incomePerHour,
  pendingTotal,
  withoutDebt,
  type IncomeSource,
  type PendingIncome,
} from '../core/systems/investmentIncome';
import { stockBuyAllowance, type StockBuyAllowance } from '../core/systems/stockBuyLimit';
import { OFFLINE_MAX_SECONDS } from '../core/systems/offlineProgress';
import { createAllStocks } from '../core/constants/stocks';
import {
  createAllFunds,
  getFundDefinition,
  LOAN_PRODUCTS,
  calculateInterestRate,
  INITIAL_FUND_NAV,
  oldFundGrowth,
} from '../core/constants/funds';
import {
  DIVIDEND_PRINCIPAL_CAP,
  FUND_PRINCIPAL_CAP,
  INCOME_PAYOUT_MINUTES,
  LOAN_MISSED_PENALTY_PERCENT,
  STOCK_DAILY_BUY_FLOOR,
  STOCK_DAILY_BUY_PERCENT,
} from '../core/constants/financeParams';
import {
  updateAllStockPrices,
  updateAllFundNavs,
  fundNavAt,
  generateRandomMarketEvent,
  applyMarketEvent,
  type MarketEvent,
} from '../utils/stockSimulator';
import {
  createLoan,
  processLoanPayment,
  checkMissedPayments,
  updateCreditScore,
  calculateMaxLoanCapacity,
  isLoanProductAvailable,
  calculateEarlyPayoff,
  buildsCreditHistory,
  defaultLockReason,
  duePayment,
  installmentLeft,
  isReminderDue,
  isOwedDefault,
  maxLoanForProduct,
  outstandingDebt,
  pledgedSavings,
  requiredCollateral,
  trimLoans,
} from '../utils/loanCalculator';
import { D, formatNumber } from '../core/math/format';
import { plural } from '../core/i18n/plural';
import type { BankFacts } from '../core/systems/runLoss';
import { shortageText, topUpPlan } from '../core/systems/bankTopUp';
import type { IncomeRoom } from '../core/systems/incomeCap';
import { moveBetween, transferRefusal, type BankPlace, type MoneyFacts } from '../core/systems/moneyTransfer';
import { addNetWorthPoint, netWorthRows, netWorthTotal, type NetWorthRow, type OutsideMoney, type OwnMoney } from '../core/systems/netWorth';
import { getServerStockPrices } from '../utils/marketApi';
import { notify } from '../utils/notifications';

// ==========================================
// ТИПЫ STORE
// ==========================================

/** Престиж и вознесение: банк с нуля, а купленный советник остаётся — о нём решения не было. */
export interface FinanceResetOptions {
  keepAdvisor?: boolean;
}

interface FinanceStore extends FinanceState {
  // Данные рынка (не сохраняются, генерируются)
  stocks: Stock[];
  funds: InvestmentFund[];
  marketEvents: MarketEvent[];
  /** Цены пришли с сервера и ещё свежи: только тогда открыты торги (см. isStockPriceSourceServer). */
  stockPricesLive: boolean;
  
  // Инициализация
  initializeFinance: () => void;
  
  // Банковские операции
  depositToSavings: (amount: Decimal) => boolean;
  withdrawFromSavings: (amount: Decimal) => boolean;
  depositToBank: (amount: Decimal) => void;  // Перевод кредитов игры -> bank.balance
  withdrawFromBank: (amount: Decimal) => boolean;  // Перевод bank.balance -> кредиты игры
  /** Списать со счёта, добрав недостающее из кассы базы. */
  payFromAccount: (cost: Decimal) => { success: boolean; error?: string };
  /** Перевод между кассой базы, счётом и вкладом одним шагом. Сейф биржи — features/moneyTransfer.ts. */
  transferMoney: (from: BankPlace, to: BankPlace, amount: Decimal) => { success: boolean; error?: string };
  processInterest: () => void;
  
  // Кредиты
  takeLoan: (productId: string, amount: Decimal) => { success: boolean; loan?: Loan; error?: string };
  makePayment: (
    loanId: string,
    amount: Decimal,
    options?: { closeLoan?: boolean; at?: number },
  ) => { success: boolean; isFullyPaid: boolean; error?: string };
  payOffLoan: (loanId: string) => { success: boolean; error?: string };
  /** Срок наступил — списать взнос из кассы самим, скоро наступит — предупредить. */
  collectDueLoans: () => void;
  checkAllLoans: () => void;
  
  // Акции
  buyStock: (stockId: string, shares: Decimal) => { success: boolean; error?: string };
  /** Дневной лимит покупок: сколько всего и сколько осталось. */
  getStockBuyAllowance: () => StockBuyAllowance;
  sellStock: (stockId: string, shares: Decimal) => { success: boolean; profit: Decimal; error?: string };
  updateStockPrices: () => void;
  /** Забрать авторитетные цены акций с сервера (единые для всех игроков) */
  syncStockPricesFromServer: () => Promise<boolean>;
  /** Доход с вложений: начислить дивиденды и доход фондов, раз в полчаса — выплатить. */
  processInvestmentIncome: () => void;
  
  // Фонды
  investInFund: (fundId: string, amount: Decimal) => { success: boolean; error?: string };
  withdrawFromFund: (fundId: string, shares: Decimal) => { success: boolean; profit: Decimal; error?: string };
  updateFundPrices: () => void;
  
  // Обновление финансов (вызывается из game loop).
  // Без параметров: реализация и все её подшаги (проценты, цены, кредиты, дивиденды)
  // сами берут Date.now(), поэтому объявленный когда-то deltaMs никто не передавал.
  updateFinance: () => void;
  
  // Утилиты
  recalculateNetWorth: (creditsBalance: Decimal) => void;
  getAvailableLoanProducts: () => LoanProduct[];
  getPositionValue: (stockId: string) => Decimal;
  getTotalPortfolioValue: () => Decimal;
  
  // Сброс
  resetFinance: (options?: FinanceResetOptions) => void;
}

// ==========================================
// СИНХРОНИЗАЦИЯ ЦЕН С СЕРВЕРОМ
// ==========================================

/**
 * Цены акций считает сервер (server/market-sim) — это единственный источник правды.
 * Раньше каждый клиент крутил свой Math.random() в stockSimulator, и 100 игроков
 * видели 100 разных цен одной бумаги.
 *
 * Локальная симуляция остаётся ОФЛАЙН-режимом: она работает, только если сервер
 * недоступен (или ещё ни разу не ответил).
 *
 * Эти поля намеренно живут вне store: они не должны попадать в persist.
 */
let lastServerSyncAt = 0;
let lastServerSyncAttemptAt = 0;
let serverAuthoritative = false;
/** Завершилась ли хоть одна попытка связи: до неё локальный симулятор молчит. */
let serverSyncSettled = false;
/** Время биржи по часам сервера — им, а не часами игрока, меряются паи, дивиденды и дневной лимит. */
let serverTimeMs = 0;

/** Как долго доверяем последнему ответу сервера, прежде чем считать себя офлайн. */
const SERVER_TRUST_MS = 3 * FINANCE_CONFIG.STOCK_UPDATE_INTERVAL_MS;
/** Не чаще одной попытки в минуту (сервер всё равно двигает цены раз в 5 минут). */
const SERVER_SYNC_THROTTLE_MS = 60 * 1000;

/**
 * Можно ли верить ценам на экране. Пока нет — акции и паи не продаются и не покупаются.
 *
 * Аудит 12.2026, п. 36: после загрузки бумаги пару секунд стояли по БАЗОВЫМ ценам из констант,
 * а без связи цены рисовал локальный генератор. Купить по базовой и продать по настоящей (или
 * поймать удачный случайный шаг, отключив сеть) можно было сколько угодно раз.
 */
export function isStockPriceSourceServer(): boolean {
  const age = Date.now() - lastServerSyncAt;
  return serverAuthoritative && age >= 0 && age < SERVER_TRUST_MS;
}

const TRADING_CLOSED = 'Торги закрыты: ждём цены с сервера';

/** Каталог только что пересоздан с базовыми ценами — прежний ответ сервера к нему не относится. */
function distrustPrices(): void {
  serverAuthoritative = false;
  serverSyncSettled = false;
  lastServerSyncAttemptAt = 0;
}

// ==========================================
// МОСТ К ИГРОВЫМ КРЕДИТАМ
// ==========================================

/*
 * В игре два разных кошелька: `currency.credits` в gameStore (то, чем строят и что игрок
 * называет «балансом») и `bank.balance` здесь (расчётный счёт: акции, дивиденды, вклады).
 *
 * Кредит зачислялся на bank.balance, а платежи по нему списывались оттуда же. Для игрока это
 * выглядело как «взял кредит — деньги не пришли»: чтобы ими воспользоваться, надо было найти
 * в банке кнопку «Вывести в кредиты игры», о которой ниоткуда не узнать.
 *
 * Решение: КРЕДИТЫ — инструмент игровых кредитов. Тело кредита приходит сразу в
 * currency.credits, платежи и досрочное погашение списываются оттуда же. Расчётный счёт
 * остаётся тем, чем и был — счётом для биржи и вкладов.
 *
 * Мост инжектируется, а не импортируется: gameStore уже импортирует financeStore, и прямой
 * импорт в обратную сторону дал бы цикл модулей.
 */
export interface GameCreditsAdapter {
  /** Текущий баланс игровых кредитов. */
  read: () => Decimal;
  /** Начислить игровые кредиты. */
  add: (amount: Decimal) => void;
  /** Списать игровые кредиты. false — если не хватило. */
  spend: (amount: Decimal) => boolean;
  /** Сообщение в «Журнал» партии. Нет его (юнит-тест стора) — показываем плашкой. */
  notice?: (notice: BankNotice) => void;
}

/** Что банк сделал или сделает сам. Плашка гасла за секунды, а игрока в этот момент чаще всего нет (bigplan 77). */
export type BankNotice = Pick<Notification, 'type' | 'title' | 'message' | 'link'>;

let gameCredits: GameCreditsAdapter | null = null;

/** Вызывается один раз из gameStore при инициализации модуля. */
export function registerGameCreditsAdapter(adapter: GameCreditsAdapter): void {
  gameCredits = adapter;
}

/**
 * Кошелёк для операций по кредитам. Если мост не зарегистрирован (юнит-тест стора без
 * gameStore), падать нельзя — работаем по расчётному счёту, как раньше.
 */
function creditsWallet(): GameCreditsAdapter | null {
  return gameCredits;
}

/** Сообщение о кредите банка: в «Журнал», нажатие ведёт к долгу. */
function tellAboutLoan(type: 'success' | 'info' | 'warning', title: string, message: string): void {
  if (gameCredits?.notice) gameCredits.notice({ type, title, message, link: { to: 'finance', tab: 'loans', loans: 'bank' } });
  else notify[type](`${title}. ${message}`, 10_000);
}

// ==========================================
// МОСТ К ИИ-СОВЕТНИКУ
// ==========================================

/**
 * Советник хранится в снимке финансов слота, но живёт в advisorStore, а тот импортирует этот
 * файл — поэтому снова мост, а не импорт (аудит 12.2026, п. 43).
 */
export interface AdvisorBridge {
  serialize: () => unknown;
  hydrate: (raw: unknown) => void;
  reset: () => void;
  /** Прогноз ставки дивидендов; null — прогноза нет. */
  dividendYield: (stockId: string) => number | null;
  /** Сколько игрок должен другим игрокам сверх залога; null — сервер ещё не ответил. */
  playerDebt: () => Decimal | null;
  /** Займы между игроками целиком, для «Чистой стоимости»; null — сервер ещё не ответил. */
  playerLoans: () => { lent: Decimal; borrowed: Decimal } | null;
  /** Перечитать займы, если пора. */
  refreshPlayerLoans: () => void;
}

let advisorBridge: AdvisorBridge | null = null;
/** Секция советника из сейва, если мост ещё не поднят: возвращаем её в следующий сейв как есть. */
let pendingAdvisor: unknown;

export function registerAdvisorBridge(bridge: AdvisorBridge): void {
  advisorBridge = bridge;
  if (pendingAdvisor !== undefined) bridge.hydrate(pendingAdvisor);
  pendingAdvisor = undefined;
}

/** Сейф биржи. Мост, а не импорт: marketStore сам импортирует этот файл. */
export interface VaultBridge {
  /** Кредиты сейфа вместе с занятыми; null — сервер ещё не ответил. */
  credits: () => Decimal | null;
  /** Перечитать, если пора. */
  refresh: () => void;
}

let vaultBridge: VaultBridge | null = null;

export function registerVaultBridge(bridge: VaultBridge): void {
  vaultBridge = bridge;
}

/** null — сервер ещё не ответил. Мостов нет (юнит-тест стора) — вне партии ничего нет. Зовётся и из рендера: только чтение. */
function outsideMoney(): OutsideMoney | null {
  const vault = vaultBridge ? vaultBridge.credits() : D(0);
  const loans = advisorBridge ? advisorBridge.playerLoans() : { lent: D(0), borrowed: D(0) };
  return vault && loans ? { vault, ...loans } : null;
}

/** Ставка, по которой бумага заплатит: прогноз советника, иначе ставка биржи. За час — dividendHourlyRate. */
export function getEffectiveDividendYield(stock: Pick<Stock, 'id' | 'dividendYield'>): number {
  return clampDividendYield(advisorBridge?.dividendYield(stock.id) ?? stock.dividendYield);
}

// ==========================================
// ЧИСТАЯ СТОИМОСТЬ
// ==========================================

/**
 * Активы и долги на сейчас. Расчётный счёт здесь обязателен: без него перевод денег в банк
 * «обеднял» игрока на всю сумму перевода (аудит 12.2026, п. 42).
 */
function valuate(state: FinanceState, creditsBalance: Decimal) {
  const portfolio = [...state.positions, ...state.fundInvestments].reduce(
    (sum, item) => sum.add(D(item.currentValue)),
    D(0),
  );
  const liquidAssets = creditsBalance
    .add(D(state.bank.balance))
    .add(D(state.bank.savingsBalance))
    .add(portfolio);
  const totalDebt = outstandingDebt(state.loans);
  return { liquidAssets, totalDebt, netWorth: liquidAssets.sub(totalDebt) };
}

function ownMoney(state: FinanceState, credits: Decimal): OwnMoney {
  const sum = (items: readonly { currentValue: string }[]) => items.reduce((total, item) => total.add(D(item.currentValue)), D(0));
  return {
    credits,
    account: D(state.bank.balance),
    savings: D(state.bank.savingsBalance),
    stocks: sum(state.positions),
    funds: sum(state.fundInvestments),
    bankDebt: outstandingDebt(state.loans),
  };
}

// ==========================================
// ДОХОД ВКЛАДА И ВЛОЖЕНИЙ
// ==========================================

type Investment = IncomeSource & { kind: 'vault' | 'stock' | 'fund' };

const VAULT_HOURLY_RATE = FINANCE_CONFIG.SAVINGS_INTEREST_RATE * (3_600_000 / FINANCE_CONFIG.INTEREST_INTERVAL_MS);

/** Вклад, акции и паи с их ставками за час. */
function investmentsOf(state: Pick<FinanceStore, 'bank' | 'positions' | 'fundInvestments' | 'stocks'>): Investment[] {
  return [
    { kind: 'vault', id: 'vault', value: D(state.bank.savingsBalance), hourlyRate: VAULT_HOURLY_RATE },
    ...state.positions.flatMap((position): Investment[] => {
      const stock = state.stocks.find((s) => s.id === position.stockId);
      if (!stock) return [];
      return [{ kind: 'stock', id: stock.id, value: D(position.currentValue), hourlyRate: dividendHourlyRate(getEffectiveDividendYield(stock)) }];
    }),
    ...state.fundInvestments.flatMap((investment): Investment[] => {
      const fund = getFundDefinition(investment.fundId);
      if (!fund) return [];
      return [{ kind: 'fund', id: fund.id, value: D(investment.currentValue), hourlyRate: fundHourlyRate(fund, state.stocks) }];
    }),
  ];
}

/**
 * Вложения, с которых идёт доход: за вычетом долгов банку и другим игрокам (правило 2 в
 * core/systems/investmentIncome.ts). null — неизвестно: сервер ещё не сказал, должны ли вы
 * игрокам. Тогда начисление ждёт ответа, а не считает, что долгов нет.
 */
function ownInvestments(state: FinanceStore): Investment[] | null {
  const investments = investmentsOf(state);
  if (!investments.some((i) => i.value.gt(0))) return investments;
  const owed = advisorBridge ? advisorBridge.playerDebt() : D(0);
  return owed && withoutDebt(investments, outstandingDebt(state.loans).add(owed));
}

function hourlyIncomeOf(investments: readonly Investment[]) {
  const only = (kind: Investment['kind']) => investments.filter((i) => i.kind === kind);
  return {
    vault: incomePerHour(only('vault'), D(FINANCE_CONFIG.SAVINGS_INTEREST_PRINCIPAL_CAP)),
    dividends: incomePerHour(only('stock'), D(DIVIDEND_PRINCIPAL_CAP.get())),
    funds: incomePerHour(only('fund'), D(FUND_PRINCIPAL_CAP.get())),
  };
}

const sumOf = (income: ReturnType<typeof hourlyIncomeOf>) =>
  income.vault.total.add(income.dividends.total).add(income.funds.total);

export interface IncomeSummary {
  /** Доход вклада за час. */
  vaultPerHour: Decimal;
  /** Дивиденды и доход фондов за час. */
  investmentsPerHour: Decimal;
  /** Сколько дохода в час отнимают долги. */
  debtCostPerHour: Decimal;
  /** Начислено по акциям и фондам, но ещё не выплачено. */
  pending: Decimal;
  minutesToPayout: number;
}

/**
 * Сводка для панелей: те же функции, которыми считается начисление.
 * @param extraDebt «а если взять ещё столько» — подпись под формой кредита
 */
export function incomeSummary(extraDebt: Decimal = D(0)): IncomeSummary {
  const state = useFinanceStore.getState();
  // Долг игрокам ещё не известен — вычитаем хотя бы известный, банку.
  const own = ownInvestments(state) ?? withoutDebt(investmentsOf(state), outstandingDebt(state.loans));
  const income = hourlyIncomeOf(extraDebt.gt(0) ? withoutDebt(own, extraDebt) : own);
  const period = INCOME_PAYOUT_MINUTES.get();
  const left = state.lastDividendPayout + period * 60_000 - (serverTimeMs || Date.now());
  return {
    vaultPerHour: income.vault.total,
    investmentsPerHour: income.dividends.total.add(income.funds.total),
    debtCostPerHour: sumOf(hourlyIncomeOf(investmentsOf(state))).sub(sumOf(income)).max(0),
    pending: pendingTotal(state.incomeAccrual.stocks).add(pendingTotal(state.incomeAccrual.funds)),
    minutesToPayout: Math.min(period, Math.max(0, Math.ceil(left / 60_000))),
  };
}

/**
 * Сколько принесёт за час ещё одна сумма во вкладе или фонде — теми же функциями, что начисление: с потолком и
 * долгами. «0.6 % от суммы» рядом с формой соврало бы всем, у кого вклад уже выше потолка (bigplan 73).
 */
export function extraIncomePerHour(target: { kind: 'vault' } | { kind: 'fund' | 'stock'; id: string }, amount: Decimal): Decimal {
  const state = useFinanceStore.getState();
  const after: FinanceStore =
    target.kind === 'vault'
      ? { ...state, bank: { ...state.bank, savingsBalance: D(state.bank.savingsBalance).add(amount).toString() } }
      : target.kind === 'stock'
      ? {
          ...state,
          positions: [
            ...state.positions,
            { stockId: target.id, shares: '0', avgBuyPrice: '0', totalInvested: '0', currentValue: amount.toString(), unrealizedPnL: '0', unrealizedPnLPercent: 0, dividendsReceived: '0', firstPurchaseDate: 0 },
          ],
        }
      : {
          ...state,
          fundInvestments: [
            ...state.fundInvestments,
            { fundId: target.id, shares: '0', investedAmount: '0', currentValue: amount.toString(), unrealizedPnL: '0', investmentDate: 0 },
          ],
        };
  const incomeOf = (s: FinanceStore) => sumOf(hourlyIncomeOf(ownInvestments(s) ?? withoutDebt(investmentsOf(s), outstandingDebt(s.loans))));
  return incomeOf(after).sub(incomeOf(state)).max(0);
}

/** Предел дохода и сколько под ним занято своими деньгами — для строки над формой и кнопки «До предела» (bigplan 77). */
export function incomeRoom(kind: 'vault' | 'fund' | 'stock'): IncomeRoom {
  const state = useFinanceStore.getState();
  const own = ownInvestments(state) ?? withoutDebt(investmentsOf(state), outstandingDebt(state.loans));
  const cap = { vault: FINANCE_CONFIG.SAVINGS_INTEREST_PRINCIPAL_CAP, fund: FUND_PRINCIPAL_CAP.get(), stock: DIVIDEND_PRINCIPAL_CAP.get() }[kind];
  // Вложение без дохода места не занимает — как в `incomePerHour`.
  const used = own.filter((i) => i.kind === kind && i.hourlyRate > 0).reduce((sum, i) => sum.add(i.value), D(0));
  return { cap: D(cap), used: used.min(cap) };
}

/**
 * Деньги на покупку акций и паёв: со счёта в банке, недостающее — из кассы базы (bigplan 73).
 *
 * Зовётся ПОСЛЕДНЕЙ проверкой сделки, сразу перед `set` с позицией: после неё отказать уже нечему, поэтому
 * деньги из кассы не могут уйти, а бумаги не появиться. Возвращает счёт после покупки — его пишет тот же `set`.
 */
function takeForPurchase(balance: Decimal, cost: Decimal): { ok: true; balance: Decimal } | { ok: false; error: string } {
  const wallet = creditsWallet();
  const cash = wallet ? wallet.read() : null;
  const plan = topUpPlan(cost, balance, cash ?? D(0));
  const refused = { ok: false, error: shortageText(cost, balance, cash) } as const;
  if (plan.shortage.gt(0)) return refused;
  // Касса — первой: её списание может отказать, и тогда не меняется ничего. Счёт спишет сама покупка.
  if (plan.fromCash.gt(0) && !wallet?.spend(plan.fromCash)) return refused;
  return { ok: true, balance: balance.sub(plan.fromAccount) };
}

/** Деньги партии для перевода. Сейф здесь не участвует: о нём знает только `features/moneyTransfer.ts`. */
export function bankMoneyFacts(state: Pick<FinanceState, 'bank' | 'loans'> = useFinanceStore.getState()): MoneyFacts {
  return {
    cash: creditsWallet()?.read() ?? D(0),
    account: D(state.bank.balance),
    savings: D(state.bank.savingsBalance),
    pledged: pledgedSavings(state.loans),
    vault: null,
    debt: outstandingDebt(state.loans),
    sandbox: false,
    vaultWaiting: false,
  };
}

/** Последние события рейтинга и сделки: списки росли без конца (аудит 12.2026, п. 174). */
const lastEvents = (list: CreditScoreEvent[]) => list.slice(-FINANCE_CONFIG.MAX_CREDIT_EVENTS);
const lastTransactions = (list: StockTransaction[]) => list.slice(-FINANCE_CONFIG.MAX_STOCK_TRANSACTIONS);

// ==========================================
// СОЗДАНИЕ STORE
// ==========================================

/*
 * Здесь был `persist` с ключом 'finance-storage' — ОДИН на аккаунт, независимо от слота.
 * Финансы при этом уже сохраняются в серверный сейв слота (serializeFinance ниже вызывается
 * из gameStore.saveGame), поэтому localStorage дублировал их и восстанавливался при
 * монтировании РАНЬШЕ загрузки слота. Результат: кредиты, взятые на одной карте, висели
 * на всех остальных — это и есть пункт 8 в bigplan.md.
 *
 * Persist убран целиком: единственный источник правды — сейв слота. Старый ключ подчищает
 * cleanupLegacyLocalStorage().
 */
export const useFinanceStore = create<FinanceStore>()(
    (set, get) => ({
      // Начальное состояние
      ...INITIAL_FINANCE_STATE,
      stocks: [],
      funds: [],
      marketEvents: [],
      stockPricesLive: false,
      
      // ========================================
      // ИНИЦИАЛИЗАЦИЯ
      // ========================================
      
      initializeFinance: () => {
        const stocks = createAllStocks();
        const funds = createAllFunds();
        
        distrustPrices();
        // lastDividendPayout не трогаем: это вызывается при каждой загрузке, и обнулённый
        // здесь таймер не давал выплате наступить никогда (аудит 12.2026, п. 40).
        set({
          stocks,
          funds,
          stockPricesLive: false,
          lastStockUpdate: Date.now(),
        });
      },
      
      // ========================================
      // БАНКОВСКИЕ ОПЕРАЦИИ
      // ========================================
      
      depositToSavings: (amount: Decimal) => {
        const state = get();
        const currentBalance = D(state.bank.balance);
        
        if (amount.lte(0) || amount.gt(currentBalance)) {
          return false;
        }
        
        const newBalance = currentBalance.sub(amount);
        const newSavings = D(state.bank.savingsBalance).add(amount);
        const newTotalDeposited = D(state.bank.stats.totalDeposited).add(amount);
        
        set({
          bank: {
            ...state.bank,
            balance: newBalance.toString(),
            savingsBalance: newSavings.toString(),
            stats: {
              ...state.bank.stats,
              totalDeposited: newTotalDeposited.toString(),
            },
          },
        });
        
        return true;
      },
      
      withdrawFromSavings: (amount: Decimal) => {
        const state = get();
        const currentSavings = D(state.bank.savingsBalance);
        
        // Залог по кредиту снять нельзя, пока кредит не закрыт.
        if (amount.lte(0) || amount.gt(currentSavings.sub(pledgedSavings(state.loans)))) {
          return false;
        }
        
        const newSavings = currentSavings.sub(amount);
        const newBalance = D(state.bank.balance).add(amount);
        const newTotalWithdrawn = D(state.bank.stats.totalWithdrawn).add(amount);
        
        set({
          bank: {
            ...state.bank,
            balance: newBalance.toString(),
            savingsBalance: newSavings.toString(),
            stats: {
              ...state.bank.stats,
              totalWithdrawn: newTotalWithdrawn.toString(),
            },
          },
        });
        
        return true;
      },
      
      /*
       * Окно «Перевести» и кнопки вклада (bigplan 73). «Из кассы на вклад» — тоже один шаг: раньше это были два
       * перевода на разных вкладках, и деньги застревали на счёте, где не приносят ничего.
       */
      transferMoney: (from, to, amount) => {
        const wallet = creditsWallet();
        const state = get();
        const facts = bankMoneyFacts(state);
        const refusal = transferRefusal(from, to, amount, facts);
        if (refusal) return { success: false, error: refusal };
        const next = moveBetween(facts, from, to, amount);

        // Списание из кассы может отказать — тогда не меняется ничего; начисление отказать не может.
        if (from === 'cash' && !wallet?.spend(amount)) return { success: false, error: 'В кассе базы столько уже нет.' };
        const stats = state.bank.stats;
        set({
          bank: {
            ...state.bank,
            balance: next.account.toString(),
            savingsBalance: next.savings.toString(),
            stats: {
              ...stats,
              totalDeposited: to === 'savings' ? D(stats.totalDeposited).add(amount).toString() : stats.totalDeposited,
              totalWithdrawn: from === 'savings' ? D(stats.totalWithdrawn).add(amount).toString() : stats.totalWithdrawn,
            },
          },
        });
        if (to === 'cash') wallet?.add(amount);
        return { success: true };
      },
      
      /** Заплатить за услугу банка (советник): тем же порядком, что и за бумаги, — счёт, потом касса. */
      payFromAccount: (cost) => {
        const bank = get().bank;
        const payment = takeForPurchase(D(bank.balance), cost);
        if (!payment.ok) return { success: false, error: payment.error };
        set({ bank: { ...bank, balance: payment.balance.toString() } });
        return { success: true };
      },
      
      // Перевод кредитов игры -> счёт в банке
      depositToBank: (amount: Decimal) => {
        const state = get();
        const newBalance = D(state.bank.balance).add(amount);
        
        set({
          bank: {
            ...state.bank,
            balance: newBalance.toString(),
          },
        });
      },
      
      // Перевод со счёта в банке -> кредиты игры
      withdrawFromBank: (amount: Decimal) => {
        const state = get();
        const currentBalance = D(state.bank.balance);
        
        if (amount.lte(0) || amount.gt(currentBalance)) {
          return false;
        }
        
        const newBalance = currentBalance.sub(amount);
        
        set({
          bank: {
            ...state.bank,
            balance: newBalance.toString(),
          },
        });
        
        return true;
      },
      
      /*
       * Начисление процентов. Вся арифметика — в чистом `computeSavingsInterest`
       * (`core/systems/savingsInterest.ts`), там же объяснено, почему ставка линейная,
       * с ограниченного тела вклада и с потолком отсутствия. Здесь только состояние.
       */
      processInterest: () => {
        // По часам биржи, а не игрока: часы, переведённые на полсуток вперёд, приносили проценты
        // за полсуток — и так сколько угодно раз (bigplan 72). Пока сервер молчит, время копится.
        if (!isStockPriceSourceServer()) return;

        const state = get();
        const now = serverTimeMs;
        // Таймер из будущего — след часов игрока; без сброса вклад молчал бы, пока время не догонит.
        if (state.bank.lastInterestPaid > now) {
          set({ bank: { ...state.bank, lastInterestPaid: now, interestBase: state.bank.savingsBalance } });
          return;
        }

        const savings = D(state.bank.savingsBalance);
        const own = savings.gt(0) ? ownInvestments(state) : [];
        if (own === null) return;

        const result = computeSavingsInterest({
          savings: (own.find((i) => i.kind === 'vault')?.value ?? D(0))
            .min(D(state.bank.interestBase ?? state.bank.savingsBalance)),
          ratePerPeriod: state.bank.interestRate,
          principalCap: D(FINANCE_CONFIG.SAVINGS_INTEREST_PRINCIPAL_CAP),
          elapsedMs: now - state.bank.lastInterestPaid,
          intervalMs: FINANCE_CONFIG.INTEREST_INTERVAL_MS,
          // Тот же потолок, что у офлайн-добычи: банк не может быть выгоднее базы.
          maxElapsedMs: OFFLINE_MAX_SECONDS * 1000,
        });

        // Период не закрылся — трогать состояние нечем: цикл дёргает это раз в 5 секунд,
        // и лишний set() гонял бы перерисовку всей финансовой панели впустую.
        if (result.consumedMs === 0) return;

        const newSavings = savings.add(result.interest).toString();
        const newTotalInterest = D(state.bank.stats.totalInterestEarned).add(result.interest);

        set({
          bank: {
            ...state.bank,
            savingsBalance: newSavings,
            interestBase: newSavings,
            lastInterestPaid: state.bank.lastInterestPaid + result.consumedMs,
            stats: {
              ...state.bank.stats,
              totalInterestEarned: newTotalInterest.toString(),
            },
          },
        });
      },
      
      // ========================================
      // КРЕДИТЫ
      // ========================================
      
      takeLoan: (productId: string, amount: Decimal) => {
        // Лимит — от денег на сейчас. Раньше он пересчитывался только при открытой панели, и
        // банк выдавал под активы, которых уже нет (аудит 12.2026, п. 132).
        const wallet = creditsWallet();
        get().recalculateNetWorth(wallet ? wallet.read() : D(0));
        const state = get();
        const product = LOAN_PRODUCTS.find(p => p.id === productId);
        
        if (!product) {
          return { success: false, error: 'Кредитный продукт не найден' };
        }
        
        const availability = isLoanProductAvailable(
          product,
          state.creditScore,
          state.loans.filter(l => l.status === 'active').length
        );
        
        if (!availability.available) {
          return { success: false, error: availability.reason };
        }
        
        const locked = defaultLockReason(state.loans);
        if (locked) {
          return { success: false, error: locked };
        }
        
        const minAmount = D(product.minAmount);
        const debt = D(state.totalDebt);
        const maxAmount = maxLoanForProduct(product, state.creditScore, D(state.maxLoanCapacity), debt);
        
        // Иначе игрок прочёл бы «максимальная сумма: 0 ₡» и не понял, куда делся лимит.
        if (debt.gt(0) && maxAmount.lt(minAmount)) {
          return {
            success: false,
            error: `Вы уже должны банку ${formatNumber(debt)} ₡, а предел общий на все кредиты. Погасите часть долга`,
          };
        }
        
        if (amount.lt(minAmount)) {
          return { success: false, error: `Минимальная сумма: ${formatNumber(minAmount)} ₡` };
        }
        
        if (amount.gt(maxAmount)) {
          return { success: false, error: `Максимальная сумма: ${formatNumber(maxAmount)} ₡` };
        }
        
        /*
         * Залог банк берёт сам — замораживает часть вклада. Раньше его должна была передать
         * панель, но не передавала, и бизнес- и мегакредит не оформлялись никогда
         * (аудит 12.2026, п. 41).
         */
        const pledge = requiredCollateral(product, amount);
        const freeSavings = D(state.bank.savingsBalance).sub(pledgedSavings(state.loans));
        if (pledge.gt(freeSavings)) {
          return {
            success: false,
            error: `Нужен залог ${formatNumber(pledge)} ₡ на вкладе (свободно ${formatNumber(freeSavings.max(0))} ₡)`,
          };
        }
        const collateral = pledge.gt(0)
          ? { type: 'savings' as const, value: pledge.toString(), description: 'Заморожено на вкладе' }
          : undefined;
        
        // Рассчитываем эффективную ставку
        const effectiveRate = calculateInterestRate(product.baseInterestRate, state.creditScore);
        
        // Создаём кредит
        const loan = createLoan(product, amount, effectiveRate, collateral);

        // Обновляем кредитный рейтинг (небольшое снижение за новый кредит)
        const { newScore, event } = updateCreditScore(state.creditScore, {
          type: 'new_loan',
          change: -5,
          description: `Оформлен новый кредит: ${product.name}`,
        });

        const newTotalDebt = D(state.totalDebt).add(D(loan.remainingBalance));
        const loans = trimLoans([...state.loans, loan]);
        const creditScoreHistory = lastEvents([...state.creditScoreHistory, event]);

        /*
         * Тело кредита зачисляем в ИГРОВЫЕ кредиты — это тот баланс, который игрок видит
         * в TopBar и которым строит. Раньше сумма уходила на bank.balance, и кредит выглядел
         * не зачисленным. Расчётный счёт — только запасной путь, если мост не поднят.
         */
        if (wallet) {
          wallet.add(amount);
          set({
            loans,
            creditScore: newScore,
            creditScoreHistory,
            totalDebt: newTotalDebt.toString(),
          });
        } else {
          set({
            bank: {
              ...state.bank,
              balance: D(state.bank.balance).add(amount).toString(),
            },
            loans,
            creditScore: newScore,
            creditScoreHistory,
            totalDebt: newTotalDebt.toString(),
          });
        }

        return { success: true, loan };
      },
      
      /** `at` — каким временем проведён платёж: списанный банком — своим сроком, даже если игрока не было. */
      makePayment: (loanId: string, amount: Decimal, { closeLoan = false, at = Date.now() } = {}) => {
        const state = get();
        const loanIndex = state.loans.findIndex(l => l.id === loanId);
        
        if (loanIndex === -1) {
          return { success: false, isFullyPaid: false, error: 'Кредит не найден' };
        }
        
        const loan = state.loans[loanIndex];
        
        // Долг после дефолта никуда не делся — его принимаем так же, как обычный платёж.
        if (loan.status !== 'active' && !isOwedDefault(loan)) {
          return { success: false, isFullyPaid: false, error: 'Кредит уже закрыт' };
        }
        if (amount.lte(0)) {
          return { success: false, isFullyPaid: false, error: 'Сумма должна быть положительной' };
        }
        
        // Обрабатываем платёж. `paid` — сколько спишет банк: не больше остатка долга.
        const { updatedLoan, payment, paid, isFullyPaid, onTime } = processLoanPayment(loan, amount, { closeLoan, now: at });
        
        /*
         * Платёж списывается из того же кошелька, куда пришло тело кредита — из игровых
         * кредитов (см. registerGameCreditsAdapter). Иначе игрок получал деньги в одном
         * месте, а платить должен был из другого.
         */
        const wallet = creditsWallet();
        const balance = wallet ? wallet.read() : D(state.bank.balance);
        if (paid.gt(balance)) {
          return { success: false, isFullyPaid: false, error: 'Недостаточно кредитов' };
        }

        /*
         * Рейтинг поднимает закрытие кредита и плановый взнос, а не любой платёж: 130 платежей
         * по копейке доводили его с 595 до 850 (аудит 12.2026, п. 132).
         */
        let creditEvent: Omit<CreditScoreEvent, 'timestamp'> | null = null;
        if (loan.status === 'defaulted') {
          if (isFullyPaid) creditEvent = { type: 'loan_paid', change: 0, description: 'Долг после дефолта погашен' };
        } else if (isFullyPaid) {
          creditEvent = buildsCreditHistory(loan, at)
            ? { type: 'loan_paid', change: FINANCE_CONFIG.CREDIT_SCORE_LOAN_PAID, description: 'Кредит полностью выплачен' }
            : { type: 'loan_paid', change: 0, description: 'Кредит выплачен слишком быстро, рейтинг не изменился' };
        } else if (onTime) {
          creditEvent = { type: 'payment_on_time', change: FINANCE_CONFIG.CREDIT_SCORE_PAYMENT_ON_TIME, description: 'Платёж вовремя' };
        }
        const rated = creditEvent && updateCreditScore(state.creditScore, creditEvent);
        
        // Обновляем статистику
        const newLoans = [...state.loans];
        newLoans[loanIndex] = updatedLoan;
        
        const newLoanInterestPaid = D(state.stats.totalLoanInterestPaid).add(D(payment.interestPart));

        // Сначала списываем деньги: если списание не прошло (баланс изменился между проверкой
        // и списанием), кредит не должен считаться оплаченным.
        if (wallet) {
          if (!wallet.spend(paid)) {
            return { success: false, isFullyPaid: false, error: 'Недостаточно кредитов' };
          }
        }

        set({
          ...(wallet
            ? {}
            : {
                bank: {
                  ...state.bank,
                  balance: balance.sub(paid).toString(),
                },
              }),
          loans: trimLoans(newLoans),
          ...(rated && {
            creditScore: rated.newScore,
            creditScoreHistory: lastEvents([...state.creditScoreHistory, rated.event]),
          }),
          totalDebt: outstandingDebt(newLoans).toString(),
          stats: {
            ...state.stats,
            totalLoanInterestPaid: newLoanInterestPaid.toString(),
            loansFullyPaid: isFullyPaid && loan.status === 'active' ? state.stats.loansFullyPaid + 1 : state.stats.loansFullyPaid,
          },
        });

        return { success: true, isFullyPaid };
      },
      
      payOffLoan: (loanId: string) => {
        const state = get();
        const loan = state.loans.find(l => l.id === loanId);
        
        if (!loan) {
          return { success: false, error: 'Кредит не найден' };
        }
        
        const { earlyPayoffAmount } = calculateEarlyPayoff(loan);
        // closeLoan: сумма со скидкой закрывает долг целиком. Раньше она проходила как обычный
        // платёж, и скидка так и оставалась висеть непогашенным остатком (аудит 12.2026, п. 131).
        return get().makePayment(loanId, earlyPayoffAmount, { closeLoan: true });
      },
      
      /*
       * ПЛАТЁЖ СПИСЫВАЕТ БАНК (bigplan 77). «Платежи списываются оттуда же» было написано давно, а списывать должен был
       * сам игрок: кто поверил тексту, получал штраф 5 % при полной кассе. Взнос берём целиком или не берём вовсе: не
       * хватило — дальше идёт обычная просрочка (checkAllLoans).
       *
       * Платежи за отсутствие проводятся каждый своим сроком: они вовремя, просто игрок их не видел.
       */
      collectDueLoans: () => {
        const now = Date.now();
        const byDate = [...get().loans].sort((a, b) => a.nextPaymentDate - b.nextPaymentDate);
        for (const { id } of byDate) {
          let paid = D(0);
          let count = 0;
          for (;;) {
            const loan = get().loans.find(l => l.id === id);
            const due = loan && duePayment(loan, now);
            if (!loan || !due || !get().makePayment(id, due, { at: loan.nextPaymentDate }).success) break;
            paid = paid.add(due);
            count++;
          }
          const loan = get().loans.find(l => l.id === id);
          if (count === 0 || !loan) continue;
          tellAboutLoan(
            'success',
            count === 1 ? `Платёж по кредиту списан: ${formatNumber(paid)} ₡` : `Платежи по кредиту списаны (${count}): ${formatNumber(paid)} ₡`,
            loan.status === 'active'
              ? `Из кассы базы. Осталось ${formatNumber(D(loan.remainingBalance))} ₡, следующий платёж — ${new Date(loan.nextPaymentDate).toLocaleDateString('ru-RU')}.`
              : `Из кассы базы. Кредит на ${formatNumber(D(loan.principal))} ₡ закрыт.`,
          );
        }

        const soon = get().loans.filter(l => isReminderDue(l, now));
        if (soon.length === 0) return;
        const wallet = creditsWallet();
        for (const loan of soon) {
          const amount = installmentLeft(loan);
          const cash = wallet ? wallet.read() : D(get().bank.balance);
          const short = cash.lt(amount);
          tellAboutLoan(
            short ? 'warning' : 'info',
            `Скоро платёж по кредиту: ${formatNumber(amount)} ₡`,
            'Банк спишет его сам из кассы базы меньше чем через сутки. ' +
              (short
                ? `Сейчас там ${formatNumber(cash)} ₡: не хватит — штраф ${LOAN_MISSED_PENALTY_PERCENT.get()} % от остатка.`
                : 'Денег в кассе хватает, оставьте их там.'),
          );
        }
        set({ loans: get().loans.map(l => (soon.includes(l) ? { ...l, remindedFor: l.nextPaymentDate } : l)) });
      },
      
      checkAllLoans: () => {
        get().collectDueLoans();
        const state = get();
        const now = Date.now();
        const checks = state.loans.map(loan => checkMissedPayments(loan, now));
        const missed = checks.filter(c => c.isMissed);
        if (missed.length === 0) return;

        const wallet = creditsWallet();
        let balance = D(state.bank.balance);
        let savings = D(state.bank.savingsBalance);
        let creditScore = state.creditScore;
        const newEvents: CreditScoreEvent[] = [];

        const loans = checks.map(({ isMissed, isDefaulted, updatedLoan }) => {
          if (!isMissed) return updatedLoan;

          const title = `Кредит на ${formatNumber(D(updatedLoan.principal))} ₡`;
          const { newScore, event } = updateCreditScore(creditScore, isDefaulted
            ? { type: 'loan_defaulted', change: FINANCE_CONFIG.CREDIT_SCORE_DEFAULT, description: 'Дефолт по кредиту' }
            : { type: 'payment_missed', change: FINANCE_CONFIG.CREDIT_SCORE_PAYMENT_MISSED, description: 'Просрочен платёж по кредиту' });
          creditScore = newScore;
          newEvents.push(event);

          if (!isDefaulted) {
            const left = FINANCE_CONFIG.MISSED_PAYMENTS_TO_DEFAULT - updatedLoan.missedPayments;
            tellAboutLoan(
              'warning',
              `${title}: платёж просрочен`,
              `В кассе базы не нашлось ${formatNumber(installmentLeft(updatedLoan))} ₡. Штраф ${LOAN_MISSED_PENALTY_PERCENT.get()} % от остатка, ` +
              `следующий срок — ${new Date(updatedLoan.nextPaymentDate).toLocaleDateString('ru-RU')}. ` +
              `Ещё ${left} ${plural(left, 'просрочка', 'просрочки', 'просрочек')} — и банк взыщет весь долг.`,
            );
            return updatedLoan;
          }

          /*
           * Дефолт — это взыскание, а не прощение долга. Раньше кредит просто получал отметку
           * «дефолт», деньги оставались у игрока, и не платить было выгоднее, чем платить
           * (аудит 12.2026, п. 37). Банк забирает залог, затем кредиты колонии, расчётный счёт и
           * остаток вклада; чего не хватило — остаётся долгом и закрывает новые кредиты.
           */
          let debt = D(updatedLoan.remainingBalance);
          const take = (available: Decimal) => {
            const taken = debt.min(available).max(0);
            debt = debt.sub(taken);
            return taken;
          };

          const pledge = updatedLoan.collateral?.type === 'savings' ? D(updatedLoan.collateral.value) : D(0);
          savings = savings.sub(take(savings.min(pledge)));
          if (wallet) {
            const fromCredits = take(wallet.read());
            if (fromCredits.gt(0) && !wallet.spend(fromCredits)) debt = debt.add(fromCredits);
          }
          balance = balance.sub(take(balance));
          // Залог под другие кредиты не трогаем: он обеспечивает их, а не этот долг.
          const pledgedElsewhere = pledgedSavings(state.loans.filter(l => l.id !== updatedLoan.id));
          savings = savings.sub(take(savings.sub(pledgedElsewhere)));

          tellAboutLoan(
            'warning',
            `${title}: банк взыскал долг`,
            debt.gt(0)
              ? `Платежи просрочены ${updatedLoan.missedPayments} раза. Списано всё, что нашлось, остался долг ${formatNumber(debt)} ₡: пока он есть, новых кредитов не будет.`
              : `Платежи просрочены ${updatedLoan.missedPayments} раза. Долг ${formatNumber(D(updatedLoan.remainingBalance))} ₡ списан полностью.`,
          );
          return { ...updatedLoan, remainingBalance: debt.toString() };
        });

        set({
          bank: { ...state.bank, balance: balance.toString(), savingsBalance: savings.toString() },
          loans: trimLoans(loans),
          creditScore,
          creditScoreHistory: lastEvents([...state.creditScoreHistory, ...newEvents]),
          totalDebt: outstandingDebt(loans).toString(),
          stats: {
            ...state.stats,
            loansDefaulted: state.stats.loansDefaulted + missed.filter(c => c.isDefaulted).length,
          },
        });
      },
      
      // ========================================
      // АКЦИИ
      // ========================================
      
      buyStock: (stockId: string, shares: Decimal) => {
        const state = get();
        const stock = state.stocks.find(s => s.id === stockId);
        
        if (!stock) {
          return { success: false, error: 'Акция не найдена' };
        }
        
        if (shares.lte(0)) {
          return { success: false, error: 'Количество должно быть положительным' };
        }
        
        if (!isStockPriceSourceServer()) {
          return { success: false, error: TRADING_CLOSED };
        }
        
        const price = D(stock.currentPrice);
        const totalCost = price.mul(shares);
        
        const allowance = state.getStockBuyAllowance();
        if (totalCost.gt(allowance.left)) {
          return {
            success: false,
            error: `Дневной лимит покупки акций: осталось ${formatNumber(allowance.left)} ₡ из ${formatNumber(allowance.limit)} ₡`,
          };
        }
        
        const fee = totalCost.mul(FINANCE_CONFIG.STOCK_TRADING_FEE);
        const totalWithFee = totalCost.add(fee);
        
        const payment = takeForPurchase(D(state.bank.balance), totalWithFee);
        if (!payment.ok) return { success: false, error: payment.error };
        
        // Обновляем или создаём позицию
        const existingPosition = state.positions.find(p => p.stockId === stockId);
        let newPositions: StockPosition[];
        
        if (existingPosition) {
          const existingShares = D(existingPosition.shares);
          const existingInvested = D(existingPosition.totalInvested);
          const newShares = existingShares.add(shares);
          const newInvested = existingInvested.add(totalCost);
          const newAvgPrice = newInvested.div(newShares);
          
          const updatedPosition: StockPosition = {
            ...existingPosition,
            shares: newShares.toString(),
            avgBuyPrice: newAvgPrice.toString(),
            totalInvested: newInvested.toString(),
            currentValue: newShares.mul(price).toString(),
            unrealizedPnL: newShares.mul(price).sub(newInvested).toString(),
            unrealizedPnLPercent: newShares.mul(price).sub(newInvested).div(newInvested).mul(100).toNumber(),
          };
          
          newPositions = state.positions.map(p =>
            p.stockId === stockId ? updatedPosition : p
          );
        } else {
          const newPosition: StockPosition = {
            stockId,
            shares: shares.toString(),
            avgBuyPrice: price.toString(),
            totalInvested: totalCost.toString(),
            currentValue: totalCost.toString(),
            unrealizedPnL: '0',
            unrealizedPnLPercent: 0,
            dividendsReceived: '0',
            firstPurchaseDate: Date.now(),
          };
          newPositions = [...state.positions, newPosition];
        }
        
        // Создаём транзакцию
        const transaction: StockTransaction = {
          id: `tx_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          stockId,
          type: 'buy',
          shares: shares.toString(),
          pricePerShare: price.toString(),
          totalAmount: totalCost.toString(),
          fee: fee.toString(),
          timestamp: Date.now(),
        };
        
        set({
          bank: {
            ...state.bank,
            balance: payment.balance.toString(),
          },
          positions: newPositions,
          stockTransactions: lastTransactions([...state.stockTransactions, transaction]),
          stockBuyDay: { day: allowance.state.day, bought: D(allowance.state.bought).add(totalCost).toString() },
        });
        
        return { success: true };
      },
      
      getStockBuyAllowance: () => {
        const state = get();
        const wallet = creditsWallet();
        return stockBuyAllowance({
          netWorth: valuate(state, wallet ? wallet.read() : D(0)).netWorth,
          percent: STOCK_DAILY_BUY_PERCENT.get(),
          floor: STOCK_DAILY_BUY_FLOOR.get(),
          timeMs: serverTimeMs || Date.now(),
          state: state.stockBuyDay,
        });
      },
      
      sellStock: (stockId: string, shares: Decimal) => {
        const state = get();
        const stock = state.stocks.find(s => s.id === stockId);
        const position = state.positions.find(p => p.stockId === stockId);
        
        if (!stock) {
          return { success: false, profit: D(0), error: 'Акция не найдена' };
        }
        
        if (!position) {
          return { success: false, profit: D(0), error: 'Нет позиции в этой акции' };
        }
        
        if (shares.lte(0)) {
          return { success: false, profit: D(0), error: 'Количество должно быть положительным' };
        }
        
        if (!isStockPriceSourceServer()) {
          return { success: false, profit: D(0), error: TRADING_CLOSED };
        }
        
        const positionShares = D(position.shares);
        if (shares.gt(positionShares)) {
          return { success: false, profit: D(0), error: 'Недостаточно акций' };
        }
        
        const price = D(stock.currentPrice);
        const totalSale = price.mul(shares);
        const fee = totalSale.mul(FINANCE_CONFIG.STOCK_TRADING_FEE);
        const netSale = totalSale.sub(fee);
        
        // Рассчитываем прибыль/убыток
        const avgBuyPrice = D(position.avgBuyPrice);
        const costBasis = avgBuyPrice.mul(shares);
        const profit = netSale.sub(costBasis);
        
        // Обновляем позицию
        const newShares = positionShares.sub(shares);
        let newPositions: StockPosition[];
        
        if (newShares.lte(0)) {
          // Позиция полностью закрыта
          newPositions = state.positions.filter(p => p.stockId !== stockId);
        } else {
          const totalInvested = D(position.totalInvested);
          const newInvested = totalInvested.sub(costBasis);
          
          const updatedPosition: StockPosition = {
            ...position,
            shares: newShares.toString(),
            totalInvested: newInvested.toString(),
            currentValue: newShares.mul(price).toString(),
            unrealizedPnL: newShares.mul(price).sub(newInvested).toString(),
            unrealizedPnLPercent: newShares.mul(price).sub(newInvested).div(newInvested).mul(100).toNumber(),
          };
          
          newPositions = state.positions.map(p =>
            p.stockId === stockId ? updatedPosition : p
          );
        }
        
        // Создаём транзакцию
        const transaction: StockTransaction = {
          id: `tx_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          stockId,
          type: 'sell',
          shares: shares.toString(),
          pricePerShare: price.toString(),
          totalAmount: netSale.toString(),
          fee: fee.toString(),
          timestamp: Date.now(),
        };
        
        const newBalance = D(state.bank.balance).add(netSale);
        
        // Обновляем статистику
        const newStats = { ...state.stats };
        if (profit.gt(0)) {
          newStats.totalStockProfits = D(state.stats.totalStockProfits).add(profit).toString();
        } else {
          newStats.totalStockLosses = D(state.stats.totalStockLosses).add(profit.abs()).toString();
        }
        
        set({
          bank: {
            ...state.bank,
            balance: newBalance.toString(),
          },
          positions: newPositions,
          stockTransactions: lastTransactions([...state.stockTransactions, transaction]),
          stats: newStats,
        });
        
        return { success: true, profit };
      },
      
      updateStockPrices: () => {
        const state = get();
        const now = Date.now();
        
        if (now - state.lastStockUpdate < FINANCE_CONFIG.STOCK_UPDATE_INTERVAL_MS) {
          return;
        }
        
        // Пока сервер отвечает, его цены — истина: локальный случайный шаг НЕ делаем,
        // иначе цены снова разъедутся между игроками.
        // До первого ответа — тоже ждём: на экране ещё базовые цены, а не «последние известные».
        if (isStockPriceSourceServer() || !serverSyncSettled) {
          return;
        }
        
        let stocks = updateAllStockPrices(state.stocks);
        
        // Проверяем на случайные события
        const event = generateRandomMarketEvent(stocks);
        let newEvents = state.marketEvents;
        
        if (event) {
          stocks = applyMarketEvent(stocks, event);
          newEvents = [...state.marketEvents.slice(-9), event]; // Храним последние 10 событий
        }
        
        // Позиции НЕ переоцениваем: по выдуманной цене считались бы чистая стоимость и лимит кредита.
        set({
          stocks,
          lastStockUpdate: now,
          marketEvents: newEvents,
        });
      },
      
      syncStockPricesFromServer: async () => {
        const now = Date.now();
        const sinceAttempt = now - lastServerSyncAttemptAt;
        // Отрицательное — часы игрока ушли назад; ждать, пока догонят, незачем.
        if (sinceAttempt >= 0 && sinceAttempt < SERVER_SYNC_THROTTLE_MS) {
          return isStockPriceSourceServer();
        }
        lastServerSyncAttemptAt = now;
        
        try {
          const response = await getServerStockPrices();
          
          // Флаг authoritative — «разрешение» принимать серверные цены.
          if (!response?.ok || !response.authoritative || !Array.isArray(response.stocks)) {
            serverAuthoritative = false;
            return false;
          }
          
          const quotes = new Map(response.stocks.map((q) => [q.id, q]));
          const state = get();
          
          const stocks = state.stocks.map((stock) => {
            const q = quotes.get(stock.id);
            if (!q || !(q.currentPrice > 0)) return stock;
            
            const priceStr = String(q.currentPrice);
            const history = [...stock.priceHistory];
            const last = history[history.length - 1];
            if (!last || last.value !== priceStr) {
              history.push({ timestamp: response.timeMs ?? now, value: priceStr });
              if (history.length > FINANCE_CONFIG.MAX_PRICE_HISTORY_POINTS) {
                history.shift();
              }
            }
            
            return {
              ...stock,
              currentPrice: priceStr,
              previousClose: String(q.previousClose),
              dayChange: q.dayChange,
              volume: String(q.volume),
              dividendYield: q.dividendYield,
              priceHistory: history,
            };
          });
          
          // Позиции пересчитываем по тем же серверным ценам
          const positions = state.positions.map((position) => {
            const stock = stocks.find((s) => s.id === position.stockId);
            if (!stock) return position;
            
            const currentValue = D(position.shares).mul(D(stock.currentPrice));
            const invested = D(position.totalInvested);
            const unrealizedPnL = currentValue.sub(invested);
            
            return {
              ...position,
              currentValue: currentValue.toString(),
              unrealizedPnL: unrealizedPnL.toString(),
              unrealizedPnLPercent: invested.gt(0) ? unrealizedPnL.div(invested).mul(100).toNumber() : 0,
            };
          });
          
          lastServerSyncAt = now;
          serverTimeMs = response.timeMs ?? now;
          serverAuthoritative = true;
          set({ stocks, positions, lastStockUpdate: now, stockPricesLive: true });
          // Торги открылись — пай обязан быть уже по этим ценам. Иначе до следующего пересчёта он
          // стоит начальные 100 ₡, и после каждой загрузки его можно взять дешевле настоящей цены.
          get().updateFundPrices();
          return true;
        } catch (error) {
          // Последним ценам верим ещё SERVER_TRUST_MS: из-за одного потерянного запроса биржу
          // не закрываем. Дальше — локальная картинка без торгов.
          console.warn('[finance] не удалось получить цены с сервера:', error);
          return isStockPriceSourceServer();
        } finally {
          serverSyncSettled = true;
        }
      },
      
      processInvestmentIncome: () => {
        // По ценам и часам сервера: иначе выплаты добывались бы переводом часов.
        if (!isStockPriceSourceServer()) return;

        const state = get();
        const now = serverTimeMs;
        const payoutMs = INCOME_PAYOUT_MINUTES.get() * 60_000;

        // Время сервера шагает раз в 5 минут, а сюда заходим раз в 5 секунд.
        let accrual = state.incomeAccrual;
        if (accrual.at !== now) {
          const own = ownInvestments(state);
          if (own === null) return;
          const perHour = hourlyIncomeOf(own);
          const hours = creditedHours(accrual.at, now, payoutMs);
          accrual = {
            at: now,
            stocks: addPending(accrual.stocks, perHour.dividends.byId, hours),
            funds: addPending(accrual.funds, perHour.funds.byId, hours),
          };
        }

        const sincePayout = now - state.lastDividendPayout;
        // Меньше нуля — таймер ставили по часам игрока, а они спешат: отсчёт заново, без выплаты.
        if (sincePayout < payoutMs) {
          if (accrual !== state.incomeAccrual || sincePayout < 0) {
            set({ incomeAccrual: accrual, lastDividendPayout: Math.min(state.lastDividendPayout, now) });
          }
          return;
        }

        const dividends = pendingTotal(accrual.stocks);
        const fundIncome = pendingTotal(accrual.funds);
        const total = dividends.add(fundIncome);
        set({
          bank: { ...state.bank, balance: D(state.bank.balance).add(total).toString() },
          positions: state.positions.map(position => {
            const paid = accrual.stocks[position.stockId];
            return paid
              ? { ...position, dividendsReceived: D(position.dividendsReceived).add(D(paid)).toString() }
              : position;
          }),
          fundInvestments: state.fundInvestments.map(investment => {
            const paid = accrual.funds[investment.fundId];
            return paid
              ? { ...investment, incomeReceived: D(investment.incomeReceived ?? '0').add(D(paid)).toString() }
              : investment;
          }),
          incomeAccrual: { at: accrual.at, stocks: {}, funds: {} },
          lastDividendPayout: now,
          stats: {
            ...state.stats,
            totalDividends: D(state.stats.totalDividends).add(dividends).toString(),
            totalFundIncome: D(state.stats.totalFundIncome).add(fundIncome).toString(),
          },
        });
        if (total.gte(1)) notify.success(`Доход с вложений: +${formatNumber(total)} ₡ на счёт в банке`);
      },
      
      // ========================================
      // ФОНДЫ
      // ========================================
      
      investInFund: (fundId: string, amount: Decimal) => {
        const state = get();
        const fund = state.funds.find(f => f.id === fundId);
        
        if (!fund) {
          return { success: false, error: 'Фонд не найден' };
        }
        
        if (!isStockPriceSourceServer()) {
          return { success: false, error: TRADING_CLOSED };
        }
        
        const minInvestment = D(fund.minInvestment);
        if (amount.lt(minInvestment)) {
          return { success: false, error: `Минимальная инвестиция: ${formatNumber(minInvestment)} ₡` };
        }
        
        const payment = takeForPurchase(D(state.bank.balance), amount);
        if (!payment.ok) return { success: false, error: payment.error };
        
        const navPerShare = D(fund.navPerShare);
        const shares = amount.div(navPerShare);
        
        // Обновляем или создаём инвестицию
        const existingInvestment = state.fundInvestments.find(i => i.fundId === fundId);
        let newInvestments: FundInvestment[];
        
        if (existingInvestment) {
          const existingShares = D(existingInvestment.shares);
          const existingInvested = D(existingInvestment.investedAmount);
          const newShares = existingShares.add(shares);
          const newInvested = existingInvested.add(amount);
          const newValue = newShares.mul(navPerShare);
          
          const updatedInvestment: FundInvestment = {
            ...existingInvestment,
            shares: newShares.toString(),
            investedAmount: newInvested.toString(),
            currentValue: newValue.toString(),
            unrealizedPnL: newValue.sub(newInvested).toString(),
          };
          
          newInvestments = state.fundInvestments.map(i =>
            i.fundId === fundId ? updatedInvestment : i
          );
        } else {
          const newInvestment: FundInvestment = {
            fundId,
            shares: shares.toString(),
            investedAmount: amount.toString(),
            currentValue: amount.toString(),
            unrealizedPnL: '0',
            investmentDate: Date.now(),
          };
          newInvestments = [...state.fundInvestments, newInvestment];
        }
        
        set({
          bank: {
            ...state.bank,
            balance: payment.balance.toString(),
          },
          fundInvestments: newInvestments,
        });
        
        return { success: true };
      },
      
      withdrawFromFund: (fundId: string, shares: Decimal) => {
        const state = get();
        const fund = state.funds.find(f => f.id === fundId);
        const investment = state.fundInvestments.find(i => i.fundId === fundId);
        
        if (!fund) {
          return { success: false, profit: D(0), error: 'Фонд не найден' };
        }
        
        if (!investment) {
          return { success: false, profit: D(0), error: 'Нет инвестиции в этот фонд' };
        }
        
        if (shares.lte(0)) {
          return { success: false, profit: D(0), error: 'Количество должно быть положительным' };
        }
        
        if (!isStockPriceSourceServer()) {
          return { success: false, profit: D(0), error: TRADING_CLOSED };
        }
        
        const investmentShares = D(investment.shares);
        if (shares.gt(investmentShares)) {
          return { success: false, profit: D(0), error: 'Недостаточно паёв' };
        }
        
        const navPerShare = D(fund.navPerShare);
        const withdrawAmount = shares.mul(navPerShare);
        
        // Рассчитываем пропорциональную стоимость инвестиции
        const shareRatio = shares.div(investmentShares);
        const costBasis = D(investment.investedAmount).mul(shareRatio);
        const profit = withdrawAmount.sub(costBasis);
        
        // Обновляем инвестицию
        const newShares = investmentShares.sub(shares);
        let newInvestments: FundInvestment[];
        
        if (newShares.lte(0)) {
          newInvestments = state.fundInvestments.filter(i => i.fundId !== fundId);
        } else {
          const newInvested = D(investment.investedAmount).sub(costBasis);
          const newValue = newShares.mul(navPerShare);
          
          const updatedInvestment: FundInvestment = {
            ...investment,
            shares: newShares.toString(),
            investedAmount: newInvested.toString(),
            currentValue: newValue.toString(),
            unrealizedPnL: newValue.sub(newInvested).toString(),
          };
          
          newInvestments = state.fundInvestments.map(i =>
            i.fundId === fundId ? updatedInvestment : i
          );
        }
        
        const newBalance = D(state.bank.balance).add(withdrawAmount);
        
        set({
          bank: {
            ...state.bank,
            balance: newBalance.toString(),
          },
          fundInvestments: newInvestments,
        });
        
        return { success: true, profit };
      },
      
      updateFundPrices: () => {
        // Пай считается от цен бумаг: пока они не с сервера, стоит последняя известная стоимость.
        if (!isStockPriceSourceServer()) return;
        
        const state = get();
        const funds = updateAllFundNavs(state.funds, state.stocks, serverTimeMs);
        
        // Обновляем стоимость инвестиций
        const updatedInvestments = state.fundInvestments.map(investment => {
          const fund = funds.find(f => f.id === investment.fundId);
          if (!fund) return investment;
          
          const shares = D(investment.shares);
          const navPerShare = D(fund.navPerShare);
          const currentValue = shares.mul(navPerShare);
          const invested = D(investment.investedAmount);
          if (currentValue.toString() === investment.currentValue) return investment;
          
          return {
            ...investment,
            currentValue: currentValue.toString(),
            unrealizedPnL: currentValue.sub(invested).toString(),
          };
        });
        
        // Цены двигаются раз в 5 минут, а сюда заходим раз в 5 секунд.
        if (funds === state.funds && updatedInvestments.every((inv, i) => inv === state.fundInvestments[i])) return;
        
        set({
          funds,
          fundInvestments: updatedInvestments,
        });
      },
      
      // ========================================
      // ОБНОВЛЕНИЕ ФИНАНСОВ
      // ========================================
      
      updateFinance: () => {
        const state = get();
        
        // Проценты на сбережения
        state.processInterest();
        
        // Авторитетные цены с сервера (сама себя троттлит, не блокирует тик)
        void state.syncStockPricesFromServer();
        const stockPricesLive = isStockPriceSourceServer();
        if (stockPricesLive !== state.stockPricesLive) set({ stockPricesLive });
        
        // Обновление цен акций (локальная симуляция — только когда сервер недоступен)
        state.updateStockPrices();
        
        // Обновление NAV фондов
        state.updateFundPrices();
        
        // Проверка кредитов
        state.checkAllLoans();
        
        // Дивиденды и доход фондов
        state.processInvestmentIncome();
        
        // Чистая стоимость. Раньше её считала только открытая панель, и график «за 24 ч» состоял
        // из минут, когда панель держали открытой (аудит 12.2026, п. 42 и 194).
        const wallet = creditsWallet();
        if (wallet) state.recalculateNetWorth(wallet.read());
      },
      
      // ========================================
      // УТИЛИТЫ
      // ========================================
      
      recalculateNetWorth: (creditsBalance: Decimal) => {
        const state = get();
        /*
         * Предел кредита и дневной лимит акций — по-прежнему от денег партии: сейф переживает престиж, и под
         * него банк выдавал бы долг, который со сбросом сгорит. «Чистая стоимость» — всё, что есть у игрока.
         */
        const { liquidAssets, totalDebt } = valuate(state, creditsBalance);
        vaultBridge?.refresh();
        advisorBridge?.refreshPlayerLoans();
        const outside = outsideMoney();
        const netWorth = netWorthTotal(netWorthRows(ownMoney(state, creditsBalance), outside));
        
        // Максимальная сумма кредита
        const maxLoanCapacity = calculateMaxLoanCapacity(
          state.creditScore,
          liquidAssets,
          totalDebt
        );
        
        // История чистой стоимости
        const now = Date.now();
        // Точка раз в 5 минут, а не на каждый вызов: при открытой панели их 20 в секунду, и 288
        // точек «за сутки» покрывали 15 секунд (аудит 12.2026, п. 194).
        const lastPoint = state.netWorthHistory[state.netWorthHistory.length - 1];
        const sinceLast = lastPoint ? now - lastPoint.timestamp : Infinity;
        // Пока сейф не загружен, сумма неполная: такая точка нарисовала бы обвал, которого не было.
        const wait = !outside || (sinceLast >= 0 && sinceLast < FINANCE_CONFIG.NET_WORTH_POINT_INTERVAL_MS);
        const newHistory = wait
          ? state.netWorthHistory
          : addNetWorthPoint(state.netWorthHistory, { timestamp: now, value: netWorth.toString() }, FINANCE_CONFIG.MAX_PRICE_HISTORY_POINTS);
        
        set({
          liquidAssets: liquidAssets.toString(),
          totalDebt: totalDebt.toString(),
          netWorth: netWorth.toString(),
          maxLoanCapacity: maxLoanCapacity.toString(),
          netWorthHistory: newHistory,
        });
      },
      
      getAvailableLoanProducts: () => {
        const state = get();
        return LOAN_PRODUCTS.filter(p => p.minCreditScore <= state.creditScore);
      },
      
      getPositionValue: (stockId: string) => {
        const position = get().positions.find(p => p.stockId === stockId);
        return position ? D(position.currentValue) : D(0);
      },
      
      getTotalPortfolioValue: () => {
        const state = get();
        const stocksValue = state.positions.reduce(
          (sum, p) => sum.add(D(p.currentValue)),
          D(0)
        );
        const fundsValue = state.fundInvestments.reduce(
          (sum, i) => sum.add(D(i.currentValue)),
          D(0)
        );
        return stocksValue.add(fundsValue);
      },
      
      // ========================================
      // СБРОС
      // ========================================
      
      resetFinance: (options) => {
        const { stocks, funds } = get();
        // Проценты и выплаты идут по часам биржи; часы игрока — пока она ещё не ответила.
        const now = serverTimeMs || Date.now();
        // Цены общие для всех игроков, к партии они не относятся: каталог с ценами сервера
        // оставляем, иначе новая игра начиналась бы с базовых цен (аудит 12.2026, п. 36).
        const keepPrices = stocks.length > 0;
        if (!keepPrices) distrustPrices();
        set({
          ...INITIAL_FINANCE_STATE,
          // В константе — время загрузки страницы, а не начала партии.
          bank: { ...INITIAL_FINANCE_STATE.bank, lastInterestPaid: now },
          lastStockUpdate: Date.now(),
          lastDividendPayout: now,
          incomeAccrual: { at: now, stocks: {}, funds: {} },
          stocks: keepPrices ? stocks : createAllStocks(),
          funds: keepPrices ? funds : createAllFunds(),
          marketEvents: [],
        });
        if (options?.keepAdvisor) return;
        pendingAdvisor = undefined;
        advisorBridge?.reset();
      },
    })
);

// ============================================================================
// Серверное сохранение
// ============================================================================

/**
 * Снимок финансов для серверного сейва.
 *
 * Финансы хранились ТОЛЬКО в localStorage (`finance-storage`) и не попадали в серверный
 * сейв вообще. При этом AuthForm вызывает clearAllUserData() при каждом входе и
 * регистрации, а она удаляет именно этот ключ — то есть банковский счёт, вклады,
 * портфель акций, кредиты и кредитный рейтинг уничтожались при каждом логине, и на
 * другом устройстве их не было никогда.
 *
 * Набор полей совпадает с `partialize` выше: это и есть «то, что имеет смысл хранить».
 * Все значения там уже строки/числа (balance: string, netWorth: string, creditScore:
 * number), поэтому payload JSON-безопасен без конвертации Decimal.
 *
 * Намеренно НЕ сохраняются `stocks`, `funds` и `marketEvents`: цены на акции теперь
 * серверные (см. syncStockPricesFromServer), и сохранённый снимок цен при загрузке
 * конфликтовал бы с авторитетными. Они пересоздаются из констант.
 */
/**
 * Полный сброс финансов. Нужен gameStore.resetGame: новая игра обязана начинаться без
 * кредитов и портфеля предыдущей, иначе долг переезжает в свежую партию.
 */
export function resetFinanceState(options?: FinanceResetOptions): void {
  useFinanceStore.getState().resetFinance(options);
}

/**
 * Финансы в конце забега: счёт, вклады, кредиты и бумаги сгорают, советник остаётся (аудит 12.2026,
 * п. 135). Зовётся при любом перезапуске — престиж, вознесение, выход из «Творческого режима»:
 * деньги одного забега не должны переезжать в следующий через банк.
 */
export function resetRunFinance(): void {
  resetFinanceState({ keepAdvisor: true });
}

/** Банк игрока одной сводкой: по ней экран престижа говорит, что сгорит (аудит 12.2026, п. 135). */
export function bankFacts(): BankFacts {
  const s = useFinanceStore.getState();
  return {
    account: D(s.bank.balance),
    savings: D(s.bank.savingsBalance),
    investments: s.getTotalPortfolioValue(),
    debt: outstandingDebt(s.loans),
  };
}

/** Слагаемые «Чистой стоимости» на сейчас — те же, из которых `recalculateNetWorth` берёт сумму. */
export function currentNetWorthRows(): { rows: NetWorthRow[]; whole: boolean } {
  const outside = outsideMoney();
  return { rows: netWorthRows(ownMoney(useFinanceStore.getState(), creditsWallet()?.read() ?? D(0)), outside), whole: outside !== null };
}

export function serializeFinance(): Record<string, unknown> {
  const s = useFinanceStore.getState();
  return {
    bank: s.bank,
    loans: s.loans,
    maxLoanCapacity: s.maxLoanCapacity,
    creditScore: s.creditScore,
    creditScoreHistory: s.creditScoreHistory,
    positions: s.positions,
    stockTransactions: s.stockTransactions,
    fundInvestments: s.fundInvestments,
    netWorth: s.netWorth,
    liquidAssets: s.liquidAssets,
    totalDebt: s.totalDebt,
    netWorthHistory: s.netWorthHistory,
    lastStockUpdate: s.lastStockUpdate,
    lastDividendPayout: s.lastDividendPayout,
    incomeAccrual: s.incomeAccrual,
    stockBuyDay: s.stockBuyDay,
    fundModel: FUND_MODEL,
    stats: s.stats,
    advisor: advisorBridge ? advisorBridge.serialize() : pendingAdvisor,
  };
}

/** Как посчитаны паи в снимке: 2 — чистая функция fundNavAt, нет поля — старая накрутка (п. 26). */
const FUND_MODEL = 2;

/** Старый пай мог законно вырасти, но не в 36 раз за час: сверх ×1.5 от вложенного — накрутка. */
const LEGACY_FUND_MAX_GAIN = 1.5;

/**
 * Паи из сейва до починки фондов.
 *
 * Стоимость пая в сейв не попадала и после загрузки снова начиналась со 100 — столько паи и
 * стоят на самом деле. Записанная рядом `currentValue` — накрученная, ей не верим. Пересчитываем
 * КОЛИЧЕСТВО паёв под новую цену так, чтобы вложения стоили не меньше внесённого: игрок не
 * виноват, что купил пай на случайном гребне накрутки.
 */
function convertLegacyFunds(investments: FundInvestment[], funds: InvestmentFund[], stocks: Stock[]): FundInvestment[] {
  return investments.map(inv => {
    const fund = funds.find(f => f.id === inv.fundId);
    if (!fund) return inv;
    const invested = D(inv.investedAmount);
    const value = D(inv.shares).mul(INITIAL_FUND_NAV).max(invested).min(invested.mul(LEGACY_FUND_MAX_GAIN));
    return {
      ...inv,
      shares: value.div(fundNavAt(fund, stocks)).toString(),
      currentValue: value.toString(),
      unrealizedPnL: value.sub(invested).toString(),
    };
  });
}

/**
 * Паи сейва до bigplan 72, когда рост сидел в самой стоимости пая: добавляем паёв ровно на него,
 * и вложенное стоит столько же, сколько стоило. Признак такого сейва — в нём нет `incomeAccrual`.
 */
function keepOldFundGrowth(investments: FundInvestment[], savedAt: number): FundInvestment[] {
  return investments.map(inv => ({ ...inv, shares: D(inv.shares).mul(oldFundGrowth(inv.fundId, savedAt)).toString() }));
}

/** Начисленное из сейва: всё, что не похоже на сумму, пропускаем — выплата не должна стать NaN. */
function readPending(raw: unknown): PendingIncome {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && D(entry[1]).gt(0) && D(entry[1]).isFinite(),
    ),
  );
}

/**
 * Восстановление финансов из серверного сейва.
 *
 * Total by construction: любое отсутствующее или битое поле берётся из
 * INITIAL_FINANCE_STATE, поэтому старый сейв (без секции finance) и повреждённый сейв
 * дают играбельное состояние, а не падение при первом `.add()`.
 */
export function hydrateFinance(raw: unknown): void {
  const store = useFinanceStore.getState();

  /*
   * Нет секции finance — старый сейв или другая карта. Раньше здесь был просто `return`, и в
   * памяти оставались финансы ПРЕДЫДУЩЕГО слота: банковский счёт, кредиты и рейтинг переезжали
   * на новую карту. Загрузка слота обязана быть полной заменой состояния, поэтому сбрасываем
   * в начальное — иначе взятый на одной карте кредит виден на всех.
   */
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    store.resetFinance();
    advisorBridge?.hydrate(undefined);
    return;
  }

  // Каталоги акций/фондов не сохраняются — если их ещё нет, поднимаем из констант.
  if (store.stocks.length === 0) store.initializeFinance();
  const { funds, stocks } = useFinanceStore.getState();

  const r = raw as Record<string, unknown>;
  const isObj = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
  const arr = <T>(v: unknown, fallback: T[]): T[] => (Array.isArray(v) ? (v as T[]) : fallback);
  const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
  const num = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;

  const bank = (isObj(r.bank) ? r.bank : {}) as Partial<FinanceState['bank']>;
  const savedFunds = arr(r.fundInvestments, INITIAL_FINANCE_STATE.fundInvestments);
  const lastDividendPayout = num(r.lastDividendPayout, Date.now());
  const accrual = isObj(r.incomeAccrual) ? (r.incomeAccrual as Record<string, unknown>) : null;

  useFinanceStore.setState({
    /*
     * Ставка НЕ берётся из сейва (см. BankAccount.interestRate): это параметр баланса.
     * Сейвы, записанные со старой ставкой 2% за пятиминутку, иначе навсегда остались бы
     * с экспоненциальным вкладом, сколько бы мы ни правили константу.
     */
    bank: isObj(r.bank)
      ? {
          ...INITIAL_FINANCE_STATE.bank,
          ...bank,
          interestRate: FINANCE_CONFIG.SAVINGS_INTEREST_RATE,
          // Сейв до bigplan 72: на вкладе лежало то, что в нём записано.
          interestBase: str(bank.interestBase, str(bank.savingsBalance, '0')),
        }
      : INITIAL_FINANCE_STATE.bank,
    loans: trimLoans(arr(r.loans, INITIAL_FINANCE_STATE.loans)),
    maxLoanCapacity: str(r.maxLoanCapacity, INITIAL_FINANCE_STATE.maxLoanCapacity),
    creditScore: num(r.creditScore, INITIAL_FINANCE_STATE.creditScore),
    creditScoreHistory: lastEvents(arr(r.creditScoreHistory, INITIAL_FINANCE_STATE.creditScoreHistory)),
    positions: arr(r.positions, INITIAL_FINANCE_STATE.positions),
    stockTransactions: lastTransactions(arr(r.stockTransactions, INITIAL_FINANCE_STATE.stockTransactions)),
    fundInvestments: r.fundModel !== FUND_MODEL
      ? convertLegacyFunds(savedFunds, funds, stocks)
      : accrual
        ? savedFunds
        : keepOldFundGrowth(savedFunds, num(r.lastStockUpdate, 0)),
    netWorth: str(r.netWorth, INITIAL_FINANCE_STATE.netWorth),
    liquidAssets: str(r.liquidAssets, INITIAL_FINANCE_STATE.liquidAssets),
    totalDebt: str(r.totalDebt, INITIAL_FINANCE_STATE.totalDebt),
    netWorthHistory: arr(r.netWorthHistory, INITIAL_FINANCE_STATE.netWorthHistory),
    lastStockUpdate: num(r.lastStockUpdate, INITIAL_FINANCE_STATE.lastStockUpdate),
    lastDividendPayout,
    // Нет поля — сейв до bigplan 72: начисление продолжается с прошлой выплаты, а за один раз
    // зачитывается не больше одного периода, так что разовой огромной выплаты не будет.
    incomeAccrual: {
      at: num(accrual?.at, lastDividendPayout),
      stocks: readPending(accrual?.stocks),
      funds: readPending(accrual?.funds),
    },
    stockBuyDay: isStockBuyDay(r.stockBuyDay) ? r.stockBuyDay : INITIAL_FINANCE_STATE.stockBuyDay,
    stats: isObj(r.stats)
      ? { ...INITIAL_FINANCE_STATE.stats, ...(r.stats as object) }
      : INITIAL_FINANCE_STATE.stats,
  } as never);

  if (advisorBridge) advisorBridge.hydrate(r.advisor);
  else pendingAdvisor = r.advisor;
}

function isStockBuyDay(v: unknown): v is FinanceState['stockBuyDay'] {
  const d = v as Partial<FinanceState['stockBuyDay']> | null | undefined;
  return typeof d?.day === 'number' && typeof d.bought === 'string';
}
