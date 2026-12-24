/**
 * Определения инвестиционных фондов и кредитных продуктов
 * Фаза 6: 5 инвестиционных фондов и кредитные продукты
 */

import type { 
  InvestmentFund, 
  FundComposition, 
  FundType, 
  RiskLevel,
  LoanProduct
} from '../gameTypes.finance';
import { tuneFields } from '../tuning/balance';

/**
 * Определение инвестиционного фонда (без динамических данных)
 */
export interface FundDefinition {
  id: string;
  name: string;
  type: FundType;
  riskLevel: RiskLevel;
  /** Обычный доход за час, доля; сколько выйдет сейчас — fundHourlyRate. */
  hourlyIncome: number;
  composition: FundComposition[];
  description: string;
  minInvestment: number;
  emoji: string;
}

/**
 * Все инвестиционные фонды
 */
export const FUND_DEFINITIONS: FundDefinition[] = [
  {
    id: 'stable_index',
    name: 'Stable Index Fund',
    type: 'index',
    riskLevel: 1,
    hourlyIncome: 0.009,
    composition: [
      { stockId: 'ores', weight: 0.25 },
      { stockId: 'enrg', weight: 0.25 },
      { stockId: 'mech', weight: 0.25 },
      { stockId: 'arms', weight: 0.25 },
    ],
    description: 'Самый спокойный фонд: стабильные компании с высокими дивидендами. Выплаты почти не скачут.',
    minInvestment: 1000,
    emoji: '🏦',
  },
  {
    id: 'growth_leaders',
    name: 'Growth Leaders Fund',
    type: 'growth',
    riskLevel: 3,
    hourlyIncome: 0.016,
    composition: [
      { stockId: 'chip', weight: 0.30 },
      { stockId: 'slrs', weight: 0.25 },
      { stockId: 'aero', weight: 0.25 },
      { stockId: 'game', weight: 0.20 },
    ],
    description: 'Фонд роста: быстрорастущие технологические компании. Платит больше, но выплаты заметно скачут.',
    minInvestment: 5000,
    emoji: '📈',
  },
  {
    id: 'tech_innovation',
    name: 'Tech Innovation Fund',
    type: 'sector',
    riskLevel: 4,
    hourlyIncome: 0.022,
    composition: [
      { stockId: 'chip', weight: 0.25 },
      { stockId: 'qntm', weight: 0.30 },
      { stockId: 'medi', weight: 0.25 },
      { stockId: 'cryo', weight: 0.20 },
    ],
    description: 'Высокий риск: передовые технологии и биотехнологии. В удачный день платит вдвое, в плохой — почти ничего.',
    minInvestment: 10000,
    emoji: '🔬',
  },
  {
    id: 'high_dividend',
    name: 'High Dividend Income Fund',
    type: 'income',
    riskLevel: 2,
    hourlyIncome: 0.012,
    composition: [
      { stockId: 'arms', weight: 0.30 },
      { stockId: 'enrg', weight: 0.30 },
      { stockId: 'ores', weight: 0.25 },
      { stockId: 'mech', weight: 0.15 },
    ],
    description: 'Доходный фонд: компании с высокими дивидендами. Ровные выплаты чуть выше индексного.',
    minInvestment: 2500,
    emoji: '💰',
  },
  {
    id: 'balanced_portfolio',
    name: 'Balanced Portfolio Fund',
    type: 'balanced',
    riskLevel: 2,
    hourlyIncome: 0.011,
    composition: [
      { stockId: 'ores', weight: 0.15 },
      { stockId: 'enrg', weight: 0.15 },
      { stockId: 'chip', weight: 0.15 },
      { stockId: 'aero', weight: 0.15 },
      { stockId: 'mech', weight: 0.15 },
      { stockId: 'arms', weight: 0.15 },
      { stockId: 'game', weight: 0.10 },
    ],
    description: 'Семь компаний из разных секторов. Середина между спокойным и рискованным.',
    minInvestment: 3000,
    emoji: '⚖️',
  },
];

/*
 * Доход фонда — за час (bigplan 72): было 5–18% ГОДОВЫХ при забеге в несколько часов. Вклад даёт
 * 0,6% в час и ничем не рискует, поэтому самый спокойный фонд обязан платить больше.
 */
for (const fund of FUND_DEFINITIONS) {
  tuneFields(fund, {
    prefix: `finance.fund.${fund.id}`,
    group: 'Финансы',
    section: 'Фонды',
    fields: {
      hourlyIncome: {
        label: `Доход за час: ${fund.name}`,
        hint: 'Доля: 0.01 — 1% от стоимости паёв в час. У вклада 0.006.',
        min: 0,
        max: 1,
        step: 0.001,
      },
    },
  });
}

/**
 * Кредитные продукты
 */
export const LOAN_PRODUCTS: LoanProduct[] = [
  {
    id: 'quick_loan',
    name: 'Быстрый кредит',
    minAmount: '1000',
    maxAmountMultiplier: 10, // creditScore * 10
    baseInterestRate: 0.15, // 15% годовых
    termDays: 7,
    requiresCollateral: false,
    minCreditScore: 300,
    description: 'Небольшой краткосрочный кредит без залога. Высокая ставка, но быстрое одобрение.',
  },
  {
    id: 'standard_loan',
    name: 'Стандартный кредит',
    minAmount: '5000',
    maxAmountMultiplier: 50,
    baseInterestRate: 0.10, // 10% годовых
    termDays: 30,
    requiresCollateral: false,
    minCreditScore: 500,
    description: 'Стандартный кредит на месяц. Требуется умеренный кредитный рейтинг.',
  },
  {
    id: 'business_loan',
    name: 'Бизнес кредит',
    minAmount: '25000',
    maxAmountMultiplier: 150,
    baseInterestRate: 0.08, // 8% годовых
    termDays: 90,
    requiresCollateral: true,
    minCreditScore: 650,
    description: 'Крупный бизнес-кредит под залог. Низкая ставка для надёжных заёмщиков.',
  },
  {
    id: 'mega_loan',
    name: 'Мегакредит',
    minAmount: '100000',
    maxAmountMultiplier: 500,
    baseInterestRate: 0.06, // 6% годовых
    termDays: 180,
    requiresCollateral: true,
    minCreditScore: 750,
    description: 'Огромный кредит для масштабных проектов. Только для заёмщиков с превосходным рейтингом.',
  },
];

/**
 * Получить определение фонда по ID
 */
export function getFundDefinition(fundId: string): FundDefinition | undefined {
  return FUND_DEFINITIONS.find(f => f.id === fundId);
}

/**
 * Получить фонды по типу
 */
export function getFundsByType(type: FundType): FundDefinition[] {
  return FUND_DEFINITIONS.filter(f => f.type === type);
}

/**
 * Получить фонды по уровню риска
 */
export function getFundsByRiskLevel(level: RiskLevel): FundDefinition[] {
  return FUND_DEFINITIONS.filter(f => f.riskLevel === level);
}

/**
 * Получить кредитный продукт по ID
 */
export function getLoanProduct(productId: string): LoanProduct | undefined {
  return LOAN_PRODUCTS.find(p => p.id === productId);
}

/**
 * Получить доступные кредитные продукты для данного кредитного рейтинга
 */
export function getAvailableLoanProducts(creditScore: number): LoanProduct[] {
  return LOAN_PRODUCTS.filter(p => p.minCreditScore <= creditScore);
}

/**
 * Рассчитать процентную ставку для заёмщика
 * Чем выше кредитный рейтинг, тем ниже ставка
 */
export function calculateInterestRate(baseRate: number, creditScore: number): number {
  return baseRate * interestRateModifier(creditScore);
}

/**
 * Множитель ставки за рейтинг: 300 → ×1.5, 850 → ×0.7, между ними прямая.
 *
 * Отдельной функцией, потому что панель рейтинга писала свою таблицу («700 → −15%»), а ставка
 * считалась по этой формуле и давала −8% (аудит 12.2026, п. 194). Теперь подпись и расчёт одни.
 */
export function interestRateModifier(creditScore: number): number {
  const scoreNormalized = (creditScore - 300) / (850 - 300); // 0 to 1
  return 1.5 - (scoreNormalized * 0.8); // 1.5 to 0.7
}

/**
 * Рассчитать максимальную сумму кредита
 */
export function calculateMaxLoanAmount(product: LoanProduct, creditScore: number): number {
  return creditScore * product.maxAmountMultiplier;
}

/** Начальная стоимость пая: от неё, а не от вчерашней, считается любая последующая (п. 26). */
export const INITIAL_FUND_NAV = 100;

/*
 * Как рос пай до bigplan 72: линейно от 23.12.2026, ставка — годовая за вычетом комиссии. Нужно
 * только сейвам той поры: стоимость их паёв включает этот рост, и без него вложенное похудело бы.
 */
const OLD_GROWTH_EPOCH_MS = Date.UTC(2026, 11, 23);
/** Позже прежней формулы уже не было. Граница нужна потому, что дата в сейве — по часам игрока. */
const OLD_GROWTH_END_MS = Date.UTC(2027, 0, 15);
const OLD_YEARLY_GROWTH: Record<string, number> = {
  stable_index: 0.048,
  growth_leaders: 0.11,
  tech_innovation: 0.165,
  high_dividend: 0.075,
  balanced_portfolio: 0.062,
};

/** Во сколько раз пай старого сейва дороже нынешнего к моменту `savedAt`. */
export function oldFundGrowth(fundId: string, savedAt: number): number {
  const at = Math.min(Math.max(savedAt, OLD_GROWTH_EPOCH_MS), OLD_GROWTH_END_MS);
  return 1 + ((OLD_YEARLY_GROWTH[fundId] ?? 0) * (at - OLD_GROWTH_EPOCH_MS)) / (365 * 24 * 60 * 60 * 1000);
}

/**
 * Создать инвестиционный фонд из определения
 */
export function createFundFromDefinition(def: FundDefinition): InvestmentFund {
  const now = Date.now();
  const initialNav = INITIAL_FUND_NAV;
  
  return {
    id: def.id,
    name: def.name,
    type: def.type,
    riskLevel: def.riskLevel,
    composition: def.composition,
    navPerShare: initialNav.toString(),
    navHistory: [{ timestamp: now, value: initialNav.toString() }],
    description: def.description,
    minInvestment: def.minInvestment.toString(),
  };
}

/**
 * Создать все фонды из определений
 */
export function createAllFunds(): InvestmentFund[] {
  return FUND_DEFINITIONS.map(createFundFromDefinition);
}
