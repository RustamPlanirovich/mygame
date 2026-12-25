/**
 * Типы для финансовой системы
 * Фаза 6: Банковская система, инвестиции, кредиты, акции
 */

import type { DataPoint } from './gameTypes.analytics';

/** Точка «Чистой стоимости». `whole` — сейф биржи и займы между игроками уже учтены (bigplan 73). */
export interface NetWorthPoint extends DataPoint {
  whole?: true;
}
import type { PendingIncome } from './systems/investmentIncome';
import { UI_COLOR, UI_EXTRA } from './tuning/colorParams';
import type { ColorParam } from './tuning/tuning';

// ==========================================
// БАНКОВСКИЙ СЧЁТ
// ==========================================

/**
 * Банковский счёт игрока
 */
export interface BankAccount {
  /** Баланс текущего счёта (кредиты) */
  balance: string;
  /** Баланс сберегательного счёта (кредиты) */
  savingsBalance: string;
  /**
   * Ставка сберегательного счёта ЗА ПЕРИОД (5 минут), не годовая. В сейве лежит, но
   * при загрузке всегда перетирается значением из `FINANCE_CONFIG`: ставка — параметр
   * баланса, а не собственность игрока, иначе старые сейвы навсегда остались бы с 2%.
   */
  interestRate: number;
  /** Timestamp последнего начисления процентов */
  lastInterestPaid: number;
  /**
   * Сколько лежало на вкладе в тот момент. Проценты за период идут с меньшего из «было» и
   * «есть»: иначе вернувшийся игрок вносил бы деньги до того, как придёт время сервера, и
   * получал на них проценты за все часы отсутствия (bigplan 72).
   */
  interestBase?: string;
  /** Статистика */
  stats: {
    /** Всего заработано процентов */
    totalInterestEarned: string;
    /** Всего внесено на сберегательный */
    totalDeposited: string;
    /** Всего снято со сберегательного */
    totalWithdrawn: string;
  };
}

// ==========================================
// КРЕДИТЫ
// ==========================================

/**
 * Статус кредита
 */
export type LoanStatus = 'active' | 'paid' | 'defaulted';

/**
 * Тип залога
 */
export type CollateralType = 'buildings' | 'resources' | 'savings' | 'none';

/**
 * Залог по кредиту
 */
export interface LoanCollateral {
  type: CollateralType;
  /** Оценочная стоимость залога */
  value: string;
  /** Описание залога (ID зданий или ресурсы) */
  description: string;
}

/**
 * Кредит
 */
export interface Loan {
  /** Уникальный ID кредита */
  id: string;
  /** Сумма кредита (принципал) */
  principal: string;
  /** Годовая процентная ставка */
  interestRate: number;
  /** Срок кредита в игровых днях */
  termDays: number;
  /** Остаток к выплате */
  remainingBalance: string;
  /** Ежемесячный платёж (каждые 30 игровых минут) */
  monthlyPayment: string;
  /** Timestamp начала кредита */
  startDate: number;
  /** Timestamp окончания кредита */
  dueDate: number;
  /** Следующий платёж (timestamp) */
  nextPaymentDate: number;
  /** Статус кредита */
  status: LoanStatus;
  /** Залог (опционально) */
  collateral?: LoanCollateral;
  /** Количество просроченных платежей */
  missedPayments: number;
  /**
   * Сколько уже внесено в счёт ближайшего планового платежа. Платить можно частями, но дата
   * сдвигается, только когда набрался весь платёж (аудит 12.2026, п. 132). Нет в старых сейвах.
   */
  periodPaid?: string;
  /** О каком сроке уже предупредили (timestamp платежа): иначе напоминание повторялось бы после каждого входа. */
  remindedFor?: number;
  /**
   * Когда объявлен дефолт. Есть только у дефолтов с последствиями: старые, случившиеся за
   * 15 секунд из-за ошибки (п. 37), остаются без отметки — ни долга, ни запрета по ним нет.
   */
  defaultedAt?: number;
  /** История платежей */
  paymentHistory: LoanPayment[];
}

/**
 * Платёж по кредиту
 */
export interface LoanPayment {
  /** Timestamp платежа */
  date: number;
  /** Сумма платежа */
  amount: string;
  /** Сумма на погашение основного долга */
  principalPart: string;
  /** Сумма процентов */
  interestPart: string;
  /** Остаток после платежа */
  remainingAfter: string;
}

/**
 * Доступный кредитный продукт
 */
export interface LoanProduct {
  id: string;
  name: string;
  /** Минимальная сумма */
  minAmount: string;
  /** Максимальная сумма (множитель от creditScore) */
  maxAmountMultiplier: number;
  /** Базовая процентная ставка */
  baseInterestRate: number;
  /** Срок в днях */
  termDays: number;
  /** Требуется ли залог */
  requiresCollateral: boolean;
  /** Минимальный кредитный рейтинг */
  minCreditScore: number;
  /** Описание */
  description: string;
}

// ==========================================
// АКЦИИ
// ==========================================

/**
 * Секторы фондового рынка
 */
export type StockSector =
  | 'energy'
  | 'mining'
  | 'technology'
  | 'manufacturing'
  | 'aerospace'
  | 'entertainment'
  | 'biotech'
  | 'exotic';

/**
 * Уровень волатильности
 */
export type VolatilityLevel = 'low' | 'medium' | 'high' | 'very_high' | 'extreme';

/**
 * Акция
 */
export interface Stock {
  /** Уникальный ID */
  id: string;
  /** Тикер (3-4 буквы) */
  symbol: string;
  /** Полное название компании */
  name: string;
  /** Сектор */
  sector: StockSector;
  /** Текущая цена */
  currentPrice: string;
  /** Цена закрытия предыдущего дня */
  previousClose: string;
  /** Изменение за день в % */
  dayChange: number;
  /** Объём торгов за день */
  volume: string;
  /** Рыночная капитализация */
  marketCap: string;
  /** Дивидендная ставка за DIVIDEND_YIELD_HOURS часов (0.03 = 3%); за час — dividendHourlyRate */
  dividendYield: number;
  /** История цен (30 дней) */
  priceHistory: DataPoint[];
  /** Уровень волатильности */
  volatility: VolatilityLevel;
  /** Базовая цена (для симуляции) */
  basePrice: string;
  /** Тренд (-1 до 1, влияет на направление движения) */
  trend: number;
  /** Эмодзи для отображения */
  emoji: string;
  /** Описание компании */
  description: string;
}

/**
 * Позиция в акциях (портфель игрока)
 */
export interface StockPosition {
  /** ID акции */
  stockId: string;
  /** Количество акций */
  shares: string;
  /** Средняя цена покупки */
  avgBuyPrice: string;
  /** Всего инвестировано */
  totalInvested: string;
  /** Текущая стоимость */
  currentValue: string;
  /** Нереализованная прибыль/убыток */
  unrealizedPnL: string;
  /** Нереализованная P&L в % */
  unrealizedPnLPercent: number;
  /** Полученные дивиденды */
  dividendsReceived: string;
  /** Дата первой покупки */
  firstPurchaseDate: number;
}

/**
 * Транзакция по акциям
 */
export interface StockTransaction {
  id: string;
  stockId: string;
  type: 'buy' | 'sell';
  shares: string;
  pricePerShare: string;
  totalAmount: string;
  fee: string;
  timestamp: number;
}

// ==========================================
// ИНВЕСТИЦИОННЫЕ ФОНДЫ
// ==========================================

/**
 * Тип инвестиционного фонда
 */
export type FundType = 'index' | 'sector' | 'growth' | 'income' | 'balanced';

/**
 * Уровень риска фонда
 */
export type RiskLevel = 1 | 2 | 3 | 4 | 5;

/**
 * Состав фонда
 */
export interface FundComposition {
  stockId: string;
  /** Вес в портфеле (0-1) */
  weight: number;
}

/**
 * Инвестиционный фонд
 */
export interface InvestmentFund {
  id: string;
  name: string;
  type: FundType;
  riskLevel: RiskLevel;
  /** Состав фонда */
  composition: FundComposition[];
  /** Текущая стоимость пая */
  navPerShare: string;
  /** История NAV */
  navHistory: DataPoint[];
  /** Описание фонда */
  description: string;
  /** Минимальная инвестиция */
  minInvestment: string;
}

/**
 * Инвестиция в фонд
 */
export interface FundInvestment {
  fundId: string;
  /** Количество паёв */
  shares: string;
  /** Вложенная сумма */
  investedAmount: string;
  /** Текущая стоимость */
  currentValue: string;
  /** Нереализованная P&L */
  unrealizedPnL: string;
  /** Дата инвестирования */
  investmentDate: number;
  /** Сколько этот фонд уже выплатил. Нет в сейвах до bigplan 72: фонд дохода не платил. */
  incomeReceived?: string;
}

// ==========================================
// КРЕДИТНЫЙ РЕЙТИНГ
// ==========================================

/**
 * Категория кредитного рейтинга
 */
export type CreditScoreCategory = 
  | 'excellent'   // 800-850
  | 'very_good'   // 740-799
  | 'good'        // 670-739
  | 'fair'        // 580-669
  | 'poor';       // 300-579

/**
 * Событие, влияющее на кредитный рейтинг
 */
export interface CreditScoreEvent {
  type: 'loan_paid' | 'loan_defaulted' | 'payment_missed' | 'payment_on_time' | 'new_loan';
  change: number;
  timestamp: number;
  description: string;
}

// ==========================================
// ФИНАНСОВОЕ СОСТОЯНИЕ
// ==========================================

/**
 * Полное финансовое состояние игрока
 */
export interface FinanceState {
  /** Банковский счёт */
  bank: BankAccount;
  
  /** Активные кредиты */
  loans: Loan[];
  
  /** Максимальная сумма кредита (зависит от creditScore и активов) */
  maxLoanCapacity: string;
  
  /** Кредитный рейтинг (300-850) */
  creditScore: number;
  
  /** История изменений кредитного рейтинга */
  creditScoreHistory: CreditScoreEvent[];
  
  /** Позиции в акциях */
  positions: StockPosition[];
  
  /** История транзакций по акциям */
  stockTransactions: StockTransaction[];
  
  /** Инвестиции в фонды */
  fundInvestments: FundInvestment[];
  
  /** Чистая стоимость (все активы - все обязательства) */
  netWorth: string;
  
  /** Ликвидные активы (наличные + акции) */
  liquidAssets: string;
  
  /** Всего долгов */
  totalDebt: string;
  
  /** История чистой стоимости */
  netWorthHistory: NetWorthPoint[];
  
  /** Последнее обновление цен акций */
  lastStockUpdate: number;
  
  /** Последняя выплата дохода с вложений — дивидендов и фондов, по часам биржи */
  lastDividendPayout: number;

  /** Доход с вложений, начисленный после неё: `at` — до какого момента, по часам биржи */
  incomeAccrual: { at: number; stocks: PendingIncome; funds: PendingIncome };

  /** Куплено акций за сутки `day` (номер суток по часам сервера) — для дневного лимита */
  stockBuyDay: { day: number; bought: string };
  
  /** Статистика */
  stats: {
    /** Всего заработано на акциях */
    totalStockProfits: string;
    /** Всего потеряно на акциях */
    totalStockLosses: string;
    /** Всего получено дивидендов */
    totalDividends: string;
    /** Всего получено выплат от фондов */
    totalFundIncome: string;
    /** Всего выплачено процентов по кредитам */
    totalLoanInterestPaid: string;
    /** Количество успешно закрытых кредитов */
    loansFullyPaid: number;
    /** Количество дефолтов */
    loansDefaulted: number;
  };
}

// ==========================================
// КОНФИГУРАЦИЯ ФИНАНСОВОЙ СИСТЕМЫ
// ==========================================

export const FINANCE_CONFIG = {
  /**
   * Ставка сберегательного счёта ЗА ОДИН ПЕРИОД (5 минут), не годовая.
   *
   * Было 0.02 (2% за пятиминутку) со сложным процентом — ×300 в сутки и `Infinity`
   * годовых: вклад 500 000 ₡ за три недели превращался в 2·10⁵⁵ ₡ и обесценивал всю
   * экономику, потому что снятое уходит в игровые кредиты. Теперь 0.05% за период —
   * это +14.4% в сутки ЛИНЕЙНО с тела вклада (см. `core/systems/savingsInterest.ts`).
   */
  SAVINGS_INTEREST_RATE: 0.0005,
  
  /**
   * Тело вклада, на которое капают проценты. Сверх этой суммы деньги просто лежат.
   * Потолок, а не процент от баланса: иначе доход растёт вместе с вкладом и любой
   * сберегательный счёт снова становится экспонентой, обгоняющей производство.
   * 1M ₡ при цене корабля 5–200 тыс. — ощутимый, но не главный источник дохода.
   */
  SAVINGS_INTEREST_PRINCIPAL_CAP: '1000000',
  
  /** Интервал начисления процентов (каждые 5 минут игрового времени) */
  INTEREST_INTERVAL_MS: 5 * 60 * 1000,
  
  /** Интервал обновления цен акций (каждые 5 минут) */
  STOCK_UPDATE_INTERVAL_MS: 5 * 60 * 1000,
  
  /** Комиссия за покупку/продажу акций */
  STOCK_TRADING_FEE: 0.001, // 0.1%
  
  /** Начальный кредитный рейтинг */
  INITIAL_CREDIT_SCORE: 600,
  
  /** Минимальный кредитный рейтинг */
  MIN_CREDIT_SCORE: 300,
  
  /** Максимальный кредитный рейтинг */
  MAX_CREDIT_SCORE: 850,
  
  /** Изменение рейтинга за вовремя выплаченный кредит */
  CREDIT_SCORE_LOAN_PAID: 10,
  
  /** Изменение рейтинга за просроченный платёж */
  CREDIT_SCORE_PAYMENT_MISSED: -20,
  
  /** Изменение рейтинга за дефолт */
  CREDIT_SCORE_DEFAULT: -100,
  
  /** Изменение рейтинга за платёж вовремя (один раз за плановый период) */
  CREDIT_SCORE_PAYMENT_ON_TIME: 2,

  /** Дефолт после стольких пропущенных платежей */
  MISSED_PAYMENTS_TO_DEFAULT: 3,

  /** Интервал точек «чистой стоимости»: 288 точек по 5 минут — ровно сутки */
  NET_WORTH_POINT_INTERVAL_MS: 5 * 60 * 1000,

  /*
   * Потолки списков (аудит 12.2026, п. 174): они росли без конца и в памяти, и в сейве, а
   * показывает игра только хвост.
   */
  MAX_CREDIT_EVENTS: 100,
  MAX_CLOSED_LOANS: 20,
  MAX_LOAN_PAYMENTS: 60,
  MAX_STOCK_TRANSACTIONS: 100,
  
  /** Максимальное количество точек истории цен */
  MAX_PRICE_HISTORY_POINTS: 288,
  
  /** Максимальное количество активных кредитов */
  MAX_ACTIVE_LOANS: 3,
} as const;

// ==========================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ТИПОВ
// ==========================================

/**
 * Получает категорию кредитного рейтинга
 */
export function getCreditScoreCategory(score: number): CreditScoreCategory {
  if (score >= 800) return 'excellent';
  if (score >= 740) return 'very_good';
  if (score >= 670) return 'good';
  if (score >= 580) return 'fair';
  return 'poor';
}

/**
 * Получает название категории кредитного рейтинга
 */
export function getCreditScoreCategoryName(category: CreditScoreCategory): string {
  const names: Record<CreditScoreCategory, string> = {
    excellent: 'Превосходный',
    very_good: 'Очень хороший',
    good: 'Хороший',
    fair: 'Удовлетворительный',
    poor: 'Плохой',
  };
  return names[category];
}

/**
 * Получает цвет для категории кредитного рейтинга
 */
export function getCreditScoreColor(category: CreditScoreCategory): string {
  // Ступени палитры (core/tuning/colorParams.ts), а не hex: цвета правит администратор. Отдаём
  // #rrggbb действующей правки — потребители дописывают к нему hex-прозрачность (`${color}20`).
  const colors: Record<CreditScoreCategory, ColorParam> = {
    excellent: UI_COLOR.mint[400],
    very_good: UI_EXTRA.lime,
    good: UI_EXTRA.yellow,
    fair: UI_COLOR.amber[500],
    poor: UI_COLOR.rose[400],
  };
  return colors[category].get();
}

/**
 * Получает название сектора акций
 */
export function getStockSectorName(sector: StockSector): string {
  const names: Record<StockSector, string> = {
    energy: 'Энергетика',
    mining: 'Добыча',
    technology: 'Технологии',
    manufacturing: 'Производство',
    aerospace: 'Аэрокосмос',
    entertainment: 'Развлечения',
    biotech: 'Биотехнологии',
    exotic: 'Экзотика',
  };
  return names[sector];
}

/** Название класса волатильности: в интерфейс сырой ключ (`very_high`) не попадает. */
export function getVolatilityName(level: VolatilityLevel): string {
  const names: Record<VolatilityLevel, string> = {
    low: 'Низкая',
    medium: 'Средняя',
    high: 'Высокая',
    very_high: 'Очень высокая',
    extreme: 'Экстремальная',
  };
  return names[level];
}

/**
 * Получает название типа фонда
 */
export function getFundTypeName(type: FundType): string {
  const names: Record<FundType, string> = {
    index: 'Индексный',
    sector: 'Секторный',
    growth: 'Роста',
    income: 'Доходный',
    balanced: 'Сбалансированный',
  };
  return names[type];
}

/**
 * Получает описание уровня риска
 */
export function getRiskLevelDescription(level: RiskLevel): string {
  const descriptions: Record<RiskLevel, string> = {
    1: 'Очень низкий',
    2: 'Низкий',
    3: 'Средний',
    4: 'Высокий',
    5: 'Очень высокий',
  };
  return descriptions[level];
}

/**
 * Получает цвет для уровня риска
 */
export function getRiskLevelColor(level: RiskLevel): string {
  // Ступени палитры (core/tuning/colorParams.ts), а не hex: цвета правит администратор. Отдаём
  // #rrggbb действующей правки — потребители дописывают к нему hex-прозрачность (`${color}20`).
  const colors: Record<RiskLevel, ColorParam> = {
    1: UI_COLOR.mint[400],
    2: UI_EXTRA.lime,
    3: UI_EXTRA.yellow,
    4: UI_COLOR.amber[500],
    5: UI_COLOR.rose[400],
  };
  return colors[level].get();
}

/**
 * Начальное состояние финансовой системы
 */
export const INITIAL_FINANCE_STATE: FinanceState = {
  bank: {
    balance: '0',
    savingsBalance: '0',
    interestRate: FINANCE_CONFIG.SAVINGS_INTEREST_RATE,
    lastInterestPaid: Date.now(),
    interestBase: '0',
    stats: {
      totalInterestEarned: '0',
      totalDeposited: '0',
      totalWithdrawn: '0',
    },
  },
  loans: [],
  maxLoanCapacity: '10000',
  creditScore: FINANCE_CONFIG.INITIAL_CREDIT_SCORE,
  creditScoreHistory: [],
  positions: [],
  stockTransactions: [],
  fundInvestments: [],
  netWorth: '0',
  liquidAssets: '0',
  totalDebt: '0',
  netWorthHistory: [],
  lastStockUpdate: Date.now(),
  lastDividendPayout: Date.now(),
  incomeAccrual: { at: Date.now(), stocks: {}, funds: {} },
  stockBuyDay: { day: 0, bought: '0' },
  stats: {
    totalStockProfits: '0',
    totalStockLosses: '0',
    totalDividends: '0',
    totalFundIncome: '0',
    totalLoanInterestPaid: '0',
    loansFullyPaid: 0,
    loansDefaulted: 0,
  },
};
