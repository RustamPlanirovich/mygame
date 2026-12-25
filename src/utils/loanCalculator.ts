/**
 * Калькулятор кредитов
 * Фаза 6: Расчёт платежей, процентов и управление кредитами
 */

import Decimal from 'break_eternity.js';
import type { 
  Loan, 
  LoanPayment, 
  LoanProduct, 
  LoanCollateral,
  CreditScoreEvent
} from '../core/gameTypes.finance';
import { FINANCE_CONFIG } from '../core/gameTypes.finance';
import { calculateMaxLoanAmount } from '../core/constants/funds';
import {
  LOAN_COLLATERAL_PERCENT,
  LOAN_DEFAULT_LOCK_DAYS,
  LOAN_GRACE_DAYS,
  LOAN_HISTORY_MIN_DAYS,
  LOAN_MISSED_PENALTY_PERCENT,
} from '../core/constants/financeParams';
import { D } from '../core/math/format';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Плановый платёж раз в 30 дней; у коротких кредитов — один, в день окончания срока. */
export const PAYMENT_PERIOD_MS = 30 * DAY_MS;

/**
 * Дата платежа, следующего за `date`: через месяц, но не позже конца срока; после конца срока —
 * каждые LOAN_GRACE_DAYS.
 *
 * Раньше первый платёж всегда стоял через 30 дней, даже у недельного кредита, а каждый взнос
 * отодвигал дату ещё на 30 от СЕГОДНЯ: кредит «на 7 дней» прожил 348 (аудит 12.2026, п. 132).
 */
function nextInstallmentDate(date: number, dueDate: number): number {
  if (date >= dueDate) return date + LOAN_GRACE_DAYS.get() * DAY_MS;
  return Math.min(date + PAYMENT_PERIOD_MS, dueDate);
}

/** Доля процентов в долге: остаток с самого начала включает все проценты за срок. */
function interestShare(loan: Loan): number {
  const total = calculateTotalPayment(D(loan.principal), loan.interestRate, loan.termDays);
  if (total.lte(0)) return 0;
  return Math.max(0, 1 - D(loan.principal).div(total).toNumber());
}

/**
 * Генерирует уникальный ID для кредита
 */
function generateLoanId(): string {
  return `loan_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Рассчитывает ежемесячный платёж по кредиту (аннуитет)
 * @param principal Сумма кредита
 * @param annualRate Годовая процентная ставка
 * @param termDays Срок кредита в днях
 * @returns Ежемесячный платёж
 */
export function calculateMonthlyPayment(
  principal: Decimal,
  annualRate: number,
  termDays: number
): Decimal {
  // Количество платежей (считаем месяц = 30 дней)
  const numberOfPayments = Math.ceil(termDays / 30);
  
  if (numberOfPayments <= 0) return principal;
  
  // Месячная ставка
  const monthlyRate = annualRate / 12;
  
  if (monthlyRate === 0) {
    // Беспроцентный кредит
    return principal.div(numberOfPayments);
  }
  
  // Формула аннуитета: P * (r * (1 + r)^n) / ((1 + r)^n - 1)
  const onePlusR = 1 + monthlyRate;
  const onePlusRtoN = Math.pow(onePlusR, numberOfPayments);
  
  const numerator = principal.mul(monthlyRate * onePlusRtoN);
  const denominator = onePlusRtoN - 1;
  
  return numerator.div(denominator);
}

/**
 * Рассчитывает общую сумму к выплате
 */
export function calculateTotalPayment(
  principal: Decimal,
  annualRate: number,
  termDays: number
): Decimal {
  const monthlyPayment = calculateMonthlyPayment(principal, annualRate, termDays);
  const numberOfPayments = Math.ceil(termDays / 30);
  return monthlyPayment.mul(numberOfPayments);
}

/**
 * Рассчитывает общую сумму процентов
 */
export function calculateTotalInterest(
  principal: Decimal,
  annualRate: number,
  termDays: number
): Decimal {
  const totalPayment = calculateTotalPayment(principal, annualRate, termDays);
  return totalPayment.sub(principal);
}

/**
 * Переплата за весь срок, % от взятого: сколько кредит стоит на самом деле. «15% годовых» у
 * недельного кредита — это 1,3% за неделю, а забег короче года в сотни раз (bigplan 72).
 */
export function loanOverpaymentPercent(annualRate: number, termDays: number): number {
  return calculateTotalInterest(D(100), annualRate, termDays).toNumber();
}

/**
 * Создаёт новый кредит
 */
export function createLoan(
  product: LoanProduct,
  amount: Decimal,
  effectiveRate: number,
  collateral?: LoanCollateral
): Loan {
  const now = Date.now();
  const termMs = product.termDays * 24 * 60 * 60 * 1000;
  
  const monthlyPayment = calculateMonthlyPayment(amount, effectiveRate, product.termDays);
  const totalPayment = calculateTotalPayment(amount, effectiveRate, product.termDays);
  
  return {
    id: generateLoanId(),
    principal: amount.toString(),
    interestRate: effectiveRate,
    termDays: product.termDays,
    remainingBalance: totalPayment.toString(),
    monthlyPayment: monthlyPayment.toString(),
    startDate: now,
    dueDate: now + termMs,
    nextPaymentDate: nextInstallmentDate(now, now + termMs),
    status: 'active',
    collateral,
    missedPayments: 0,
    paymentHistory: [],
  };
}

/**
 * Обрабатывает платёж по кредиту.
 *
 * `paid` — сколько РЕАЛЬНО нужно списать: больше остатка банк не берёт. Раньше списывалось всё,
 * что игрок ввёл, — переплата в 100 000 ₡ просто исчезала (аудит 12.2026, п. 37).
 *
 * `onTime` — платёж закрыл очередной плановый взнос текущего периода. Платить можно любыми
 * частями, но дату и рейтинг двигает только набранный взнос, иначе 130 платежей по 0.01 ₡
 * поднимали рейтинг с 595 до 850 и отодвигали срок навсегда (п. 132).
 *
 * @param closeLoan досрочное погашение: `paymentAmount` со скидкой закрывает долг целиком (п. 131)
 */
export function processLoanPayment(
  loan: Loan,
  paymentAmount: Decimal,
  { closeLoan = false, now = Date.now() }: { closeLoan?: boolean; now?: number } = {},
): {
  updatedLoan: Loan;
  payment: LoanPayment;
  paid: Decimal;
  isFullyPaid: boolean;
  onTime: boolean;
} {
  const remainingBalance = D(loan.remainingBalance);
  const paid = paymentAmount.gt(remainingBalance) ? remainingBalance : paymentAmount;
  const newRemainingBalance = closeLoan ? D(0) : remainingBalance.sub(paid);
  const isFullyPaid = newRemainingBalance.lte(0);

  const interestPart = paid.mul(interestShare(loan));
  const payment: LoanPayment = {
    date: now,
    amount: paid.toString(),
    principalPart: paid.sub(interestPart).toString(),
    interestPart: interestPart.toString(),
    remainingAfter: newRemainingBalance.toString(),
  };

  // Просроченный долг после дефолта гасится без графика: статус и даты не меняются.
  const active = loan.status === 'active';
  const installment = D(loan.monthlyPayment);
  let credited = D(loan.periodPaid ?? '0').add(paid);
  let nextPaymentDate = loan.nextPaymentDate;
  if (active && !isFullyPaid && installment.gt(0)) {
    // Допуск — на округление: «взнос минус внесённое» плюс внесённое не обязано дать ровно взнос.
    while (credited.gte(installment.mul(1 - 1e-9))) {
      credited = credited.sub(installment).max(0);
      nextPaymentDate = nextInstallmentDate(nextPaymentDate, loan.dueDate);
    }
  }
  const onTime =
    active &&
    nextPaymentDate > loan.nextPaymentDate &&
    now <= loan.nextPaymentDate &&
    // Взносы впрок гасят долг, но рейтинг за один период растёт один раз.
    loan.nextPaymentDate - now <= PAYMENT_PERIOD_MS;

  const updatedLoan: Loan = {
    ...loan,
    remainingBalance: newRemainingBalance.toString(),
    nextPaymentDate,
    periodPaid: isFullyPaid ? '0' : credited.toString(),
    status: active && isFullyPaid ? 'paid' : loan.status,
    paymentHistory: [...loan.paymentHistory, payment].slice(-FINANCE_CONFIG.MAX_LOAN_PAYMENTS),
  };

  return { updatedLoan, payment, paid, isFullyPaid, onTime };
}

/** Сколько платежей, какой первый и когда — игрок видит это ДО «Взять» (bigplan 77). Тем же графиком, что у взятого. */
export function loanPlan(product: LoanProduct, amount: Decimal, effectiveRate: number) {
  const loan = createLoan(product, amount, effectiveRate);
  const schedule = generatePaymentSchedule(loan);
  return { total: D(loan.remainingBalance), payments: schedule.length, payment: D(schedule[0]?.amount ?? 0), firstDate: loan.nextPaymentDate };
}

/** Сколько осталось внести за текущий срок: взнос за вычетом уже внесённого, но не больше всего долга. */
export function installmentLeft(loan: Loan): Decimal {
  return D(loan.monthlyPayment).sub(D(loan.periodPaid ?? '0')).max(0).min(D(loan.remainingBalance));
}

/** Платёж, срок которого наступил, — банк спишет его сам (bigplan 77). null — срок ещё не подошёл. */
export function duePayment(loan: Loan, now: number): Decimal | null {
  if (loan.status !== 'active' || now < loan.nextPaymentDate) return null;
  const amount = installmentLeft(loan);
  return amount.gt(0) ? amount : null;
}

/** За сколько до списания предупреждаем. */
export const PAYMENT_REMINDER_MS = DAY_MS;

/** Пора ли сказать о близком платеже: один раз на каждый срок, поэтому срок запоминает сам кредит. */
export function isReminderDue(loan: Loan, now: number): boolean {
  const left = loan.nextPaymentDate - now;
  return loan.status === 'active' && left > 0 && left <= PAYMENT_REMINDER_MS && loan.remindedFor !== loan.nextPaymentDate;
}

/**
 * Проверяет просроченный платёж.
 *
 * Один пропущенный срок — одна просрочка: дата сразу переезжает на следующий платёж. Раньше она
 * стояла на месте, а проверка идёт раз в 5 секунд, и три «просрочки» с дефолтом набегали за
 * 15 секунд (аудит 12.2026, п. 37).
 *
 * За отсутствие засчитывается тоже одна: если и следующая дата уже позади, вернувшийся игрок
 * получает LOAN_GRACE_DAYS на то, чтобы расплатиться, а не готовый дефолт на входе.
 */
export function checkMissedPayments(loan: Loan, now: number = Date.now()): {
  isMissed: boolean;
  isDefaulted: boolean;
  updatedLoan: Loan;
} {
  if (loan.status !== 'active' || now <= loan.nextPaymentDate) {
    return { isMissed: false, isDefaulted: false, updatedLoan: loan };
  }

  const missedPayments = loan.missedPayments + 1;
  const isDefaulted = missedPayments >= FINANCE_CONFIG.MISSED_PAYMENTS_TO_DEFAULT;
  const scheduled = nextInstallmentDate(loan.nextPaymentDate, loan.dueDate);

  const updatedLoan: Loan = {
    ...loan,
    missedPayments,
    nextPaymentDate: scheduled > now ? scheduled : now + LOAN_GRACE_DAYS.get() * DAY_MS,
    remainingBalance: D(loan.remainingBalance)
      .mul(1 + LOAN_MISSED_PENALTY_PERCENT.get() / 100)
      .toString(),
    ...(isDefaulted && { status: 'defaulted' as const, defaultedAt: now }),
  };

  return { isMissed: true, isDefaulted, updatedLoan };
}

/**
 * Рассчитывает досрочное погашение: остаток минус половина ещё не набежавших процентов.
 *
 * Скидка — от 0 до всех оставшихся процентов. Без нижней границы «досрочно» после срока стоило
 * дороже самого остатка: 5436 ₡ против 5066 (аудит 12.2026, п. 131).
 */
export function calculateEarlyPayoff(loan: Loan, now: number = Date.now()): {
  currentBalance: Decimal;
  earlyPayoffAmount: Decimal;
  savings: Decimal;
} {
  const remainingBalance = D(loan.remainingBalance);
  const monthsRemaining = Math.max(0, Math.ceil((loan.dueDate - now) / PAYMENT_PERIOD_MS));
  const futureInterest = remainingBalance.mul((loan.interestRate / 12) * monthsRemaining);
  // Долг после дефолта гасится целиком: скидка — за то, что платят раньше срока.
  const savings = loan.status === 'active'
    ? futureInterest.mul(0.5).min(remainingBalance.mul(interestShare(loan)))
    : D(0);

  return {
    currentBalance: remainingBalance,
    earlyPayoffAmount: remainingBalance.sub(savings),
    savings,
  };
}

/** Поднимает ли закрытие этого кредита рейтинг (см. LOAN_HISTORY_MIN_DAYS). */
export function buildsCreditHistory(loan: Loan, now: number = Date.now()): boolean {
  return now - loan.startDate >= LOAN_HISTORY_MIN_DAYS.get() * DAY_MS;
}

/** Долг, который ещё нужно отдать: активные кредиты и непогашенный остаток после дефолта. */
export function outstandingDebt(loans: readonly Loan[]): Decimal {
  return loans.reduce(
    (sum, l) => (l.status === 'active' || isOwedDefault(l) ? sum.add(D(l.remainingBalance)) : sum),
    D(0),
  );
}

/** Дефолт, по которому деньги ещё не возвращены. Старые дефолты без отметки сюда не входят. */
export function isOwedDefault(loan: Loan): boolean {
  return loan.status === 'defaulted' && loan.defaultedAt !== undefined && D(loan.remainingBalance).gt(0);
}

/** Почему банк сейчас не даёт кредит из-за прошлого дефолта; null — препятствий нет. */
export function defaultLockReason(loans: readonly Loan[], now: number = Date.now()): string | null {
  if (loans.some(isOwedDefault)) return 'Сначала погасите долг по кредиту, ушедшему в дефолт';
  const last = Math.max(0, ...loans.map(l => l.defaultedAt ?? 0));
  const left = last + LOAN_DEFAULT_LOCK_DAYS.get() * DAY_MS - now;
  return last > 0 && left > 0
    ? `После дефолта банк не выдаёт кредиты: ещё ${Math.ceil(left / DAY_MS)} дн.`
    : null;
}

/** Сколько нужно заморозить на вкладе под кредит такой суммы. */
export function requiredCollateral(product: LoanProduct, amount: Decimal): Decimal {
  return product.requiresCollateral ? amount.mul(LOAN_COLLATERAL_PERCENT.get() / 100) : D(0);
}

/** Сколько вклада уже заморожено под действующие кредиты: снять это нельзя. */
export function pledgedSavings(loans: readonly Loan[]): Decimal {
  return loans.reduce(
    (sum, l) => (l.status === 'active' && l.collateral?.type === 'savings' ? sum.add(D(l.collateral.value)) : sum),
    D(0),
  );
}

/**
 * Сколько выдадут по этому продукту: меньшее из лимита карточки и общего кредитного лимита.
 * Раньше проверялся только общий, и по карточке «до 6 000» выдавали 20 млн (п. 132).
 *
 * Лимит карточки — на все долги вместе, а не на каждый кредит: три кредита подряд давали втрое
 * больше, чем банк обещал дать (bigplan 71). `debt` — непогашенное сейчас (`outstandingDebt`).
 */
export function maxLoanForProduct(
  product: LoanProduct,
  creditScore: number,
  capacity: Decimal,
  debt: Decimal = D(0),
): Decimal {
  return capacity.min(D(calculateMaxLoanAmount(product, creditScore)).sub(debt)).max(0);
}

/**
 * Список кредитов без лишнего хвоста: действующие и неоплаченные остаются все, закрытых — только
 * последние MAX_CLOSED_LOANS (аудит 12.2026, п. 174).
 */
export function trimLoans(loans: Loan[]): Loan[] {
  const closed = loans.filter(l => l.status !== 'active' && !isOwedDefault(l));
  if (closed.length <= FINANCE_CONFIG.MAX_CLOSED_LOANS) return loans;
  const drop = new Set(closed.slice(0, closed.length - FINANCE_CONFIG.MAX_CLOSED_LOANS));
  return loans.filter(l => !drop.has(l));
}

/**
 * Обновляет кредитный рейтинг
 */
export function updateCreditScore(
  currentScore: number,
  event: Omit<CreditScoreEvent, 'timestamp'>
): { newScore: number; event: CreditScoreEvent } {
  const now = Date.now();
  let newScore = currentScore + event.change;
  
  // Ограничиваем рейтинг
  newScore = Math.max(FINANCE_CONFIG.MIN_CREDIT_SCORE, newScore);
  newScore = Math.min(FINANCE_CONFIG.MAX_CREDIT_SCORE, newScore);
  
  return {
    newScore,
    event: {
      ...event,
      timestamp: now,
    },
  };
}

/**
 * Рассчитывает максимальную сумму кредита на основе активов и рейтинга
 */
export function calculateMaxLoanCapacity(
  creditScore: number,
  totalAssets: Decimal,
  existingDebt: Decimal
): Decimal {
  // Базовая сумма = рейтинг * 100
  const baseAmount = D(creditScore * 100);
  
  // Добавляем 50% от СВОИХ активов: заёмное лежит в тех же кредитах колонии, и каждый взятый
  // кредит сам поднимал предел следующего (bigplan 71).
  const assetBonus = totalAssets.sub(existingDebt).max(0).mul(0.5);
  
  // Вычитаем существующий долг. Нижней границы в 1000 ₡ больше нет: без долга предел и так не
  // меньше 30 000, а с долгом она выдавала деньги тому, кто предел уже выбрал.
  const maxAmount = baseAmount.add(assetBonus).sub(existingDebt).max(0);
  
  return maxAmount;
}

/**
 * Проверяет, доступен ли кредитный продукт для игрока
 */
export function isLoanProductAvailable(
  product: LoanProduct,
  creditScore: number,
  activeLoans: number
): { available: boolean; reason?: string } {
  if (activeLoans >= FINANCE_CONFIG.MAX_ACTIVE_LOANS) {
    return { available: false, reason: 'Достигнут лимит активных кредитов' };
  }
  
  if (creditScore < product.minCreditScore) {
    return { 
      available: false, 
      reason: `Требуется кредитный рейтинг ${product.minCreditScore} (ваш: ${creditScore})` 
    };
  }
  
  return { available: true };
}

/**
 * Форматирует информацию о кредите
 */
export function formatLoanSummary(loan: Loan): {
  totalPaid: string;
  totalRemaining: string;
  progressPercent: number;
  daysRemaining: number;
  monthlyPaymentFormatted: string;
} {
  const principal = D(loan.principal);
  const remaining = D(loan.remainingBalance);
  const totalPayment = calculateTotalPayment(principal, loan.interestRate, loan.termDays);
  
  const totalPaid = totalPayment.sub(remaining);
  const progressPercent = totalPaid.div(totalPayment).mul(100).toNumber();
  
  const now = Date.now();
  const msRemaining = Math.max(0, loan.dueDate - now);
  const daysRemaining = Math.ceil(msRemaining / (24 * 60 * 60 * 1000));
  
  return {
    totalPaid: totalPaid.toString(),
    totalRemaining: remaining.toString(),
    progressPercent: Math.min(100, Math.max(0, progressPercent)),
    daysRemaining,
    monthlyPaymentFormatted: loan.monthlyPayment,
  };
}

/**
 * Генерирует график платежей
 */
export function generatePaymentSchedule(loan: Loan): LoanPayment[] {
  const schedule: LoanPayment[] = [];
  const monthlyPayment = D(loan.monthlyPayment);
  let remainingBalance = D(loan.remainingBalance);
  let currentDate = loan.nextPaymentDate;
  const monthlyRate = loan.interestRate / 12;
  
  while (remainingBalance.gt(0) && schedule.length < 100) {
    const interestPart = remainingBalance.mul(monthlyRate);
    let principalPart = monthlyPayment.sub(interestPart);
    
    // Последний платёж может быть меньше
    if (principalPart.gt(remainingBalance.sub(interestPart))) {
      principalPart = remainingBalance.sub(interestPart);
    }
    
    const payment = principalPart.add(interestPart);
    remainingBalance = remainingBalance.sub(payment);
    
    if (remainingBalance.lt(0)) {
      remainingBalance = D(0);
    }
    
    schedule.push({
      date: currentDate,
      amount: payment.toString(),
      principalPart: principalPart.toString(),
      interestPart: interestPart.toString(),
      remainingAfter: remainingBalance.toString(),
    });
    // Те же даты, по которым банк засчитывает просрочку, а не «начало + 30 дней × номер».
    currentDate = nextInstallmentDate(currentDate, loan.dueDate);
  }
  
  return schedule;
}
