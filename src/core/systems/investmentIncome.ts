/**
 * ДОХОД С ВЛОЖЕНИЙ: дивиденды по акциям и выплаты фондов — сколько, с чего и когда.
 *
 * ЗАЧЕМ ПЕРЕДЕЛАНО (bigplan 72). Сроки были из настоящей жизни: пай рос на 5–18% В ГОД, дивиденды
 * приходили раз В НЕДЕЛЮ. Забег длится от часа до десятков часов и обнуляет банк, поэтому вложивший
 * не видел от фондов и дивидендов ничего. Теперь ставки — за ЧАС, а выплата — раз в полчаса.
 *
 * ПРАВИЛА, без которых короткие сроки печатали бы деньги (каждое сторожит тест):
 * 1. Доход приносит только сумма до потолка — у акций свой, у фондов свой, как у вклада
 *    (savingsInterest.ts). Иначе это экспонента, обгоняющая базу.
 * 2. Долг вычитается из вложенного (`withoutDebt`). Проценты по кредиту — доли процента в сутки,
 *    доход вложений — проценты в час: «занял и вложил» кормило бы лучше любой базы.
 * 3. За отсутствие зачитывается не больше одного периода выплаты. База без игрока тоже не
 *    работает в полную силу, а вкладка, закрытая на неделю, не должна вернуться с сотней выплат.
 * 4. Время — по часам сервера: его передаёт вызывающий, `Date.now()` здесь нет намеренно.
 *
 * Доход копится непрерывно, а не начисляется снимком в день выплаты: иначе бумагу покупали бы за
 * минуту до выплаты и продавали через минуту после.
 */
import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import { DIVIDEND_YIELD_HOURS, FUND_DAY_SENSITIVITY } from '../constants/financeParams';

const HOUR_MS = 60 * 60 * 1000;

/**
 * Потолок ставки бумаги. Зеркало DIV_YIELD_CAP сервера (server/market-sim/engine.js); нужен и
 * здесь, потому что прогноз дивидендов может прийти от внешнего ИИ, а он не обязан знать меру.
 */
export const DIVIDEND_YIELD_CAP = 0.06;

/** Ставка, пригодная к выплате: мусор и отрицательное — ноль, сверх потолка — потолок. */
export function clampDividendYield(raw: unknown): number {
  return typeof raw === 'number' && raw > 0 ? Math.min(raw, DIVIDEND_YIELD_CAP) : 0;
}

/**
 * Ставка бумаги за час. Сервер присылает число 0…0,06 — столько бумага отдаёт за
 * DIVIDEND_YIELD_HOURS часов. Сами числа не менялись: их хранит состояние биржи и читают открытые
 * вкладки прежней сборки, поэтому новая мера живёт в одном месте — здесь.
 */
export function dividendHourlyRate(dividendYield: unknown): number {
  return clampDividendYield(dividendYield) / DIVIDEND_YIELD_HOURS.get();
}

interface FundLike {
  hourlyIncome: number;
  composition: readonly { stockId: string; weight: number }[];
}

/** Насколько корзина фонда подорожала за сутки биржи, в процентах. */
export function fundBasketDayChange(
  composition: FundLike['composition'],
  stocks: readonly { id: string; dayChange: number }[],
): number {
  return composition.reduce((sum, part) => {
    const change = stocks.find((s) => s.id === part.stockId)?.dayChange ?? 0;
    return sum + (Number.isFinite(change) ? change : 0) * part.weight;
  }, 0);
}

/**
 * Ставка фонда за час сейчас. В этом и риск: бумаги фонда за сутки подорожали — выплата больше,
 * подешевели — меньше, вплоть до нуля. Вдвое выше обычной ставки она не поднимается, поэтому и
 * тот, кто всё время перекладывается в лучший фонд, упирается в предел.
 */
export function fundHourlyRate(fund: FundLike, stocks: readonly { id: string; dayChange: number }[]): number {
  const factor = 1 + (FUND_DAY_SENSITIVITY.get() * fundBasketDayChange(fund.composition, stocks)) / 100;
  return fund.hourlyIncome * Math.min(2, Math.max(0, factor));
}

export interface IncomeSource {
  id: string;
  /** Стоимость вложения сейчас. */
  value: Decimal;
  /** Ставка за час, доля. */
  hourlyRate: number;
}

/**
 * Вложения за вычетом долга — начиная с самых доходных.
 *
 * Деньги не помечены: «занял на стройку, а своё оставил на вкладе» и «занял и положил на вклад»
 * заканчиваются одним и тем же, поэтому долг вычитается всегда, на что бы он ни ушёл.
 *
 * Почему с самых доходных, а не поровну: поровну долг съедал бы и вклад под 0,6%, а занятое
 * работало бы в фонде под 2,2% — и заём снова окупался. Так он не окупается никогда: сколько ни
 * занял и куда ни вложил, вычтется столько же и по ставке не ниже.
 */
export function withoutDebt<T extends IncomeSource>(sources: readonly T[], debt: Decimal): T[] {
  let left = debt.max(0);
  return [...sources]
    .sort((a, b) => b.hourlyRate - a.hourlyRate)
    .map((source) => {
      const taken = left.min(source.value.max(0));
      left = left.sub(taken);
      return { ...source, value: source.value.sub(taken) };
    });
}

/**
 * Долг другим игрокам сверх залога. Залог — свои кредиты, запертые в сейфе биржи: ими этот долг
 * уже покрыт, и вложений он не уменьшает.
 */
export function unsecuredDebt(loans: readonly { remainingBalance: string; collateralCredits?: string }[]): Decimal {
  return loans.reduce((sum, loan) => sum.add(D(loan.remainingBalance).sub(D(loan.collateralCredits ?? '0')).max(0)), D(0));
}

/**
 * Доход за час по каждому вложению. Потолок срезает все пропорционально, а не «кто первый в
 * списке»; вложение без дохода места под потолком не занимает.
 */
export function incomePerHour(
  sources: readonly IncomeSource[],
  principalCap: Decimal,
): { total: Decimal; byId: Map<string, Decimal> } {
  const paying = sources.filter((s) => s.hourlyRate > 0 && s.value.gt(0));
  const principal = paying.reduce((sum, s) => sum.add(s.value), D(0));
  const share = principal.gt(principalCap) ? principalCap.div(principal) : D(1);

  const byId = new Map<string, Decimal>();
  let total = D(0);
  for (const s of paying) {
    const amount = s.value.mul(share).mul(s.hourlyRate);
    byId.set(s.id, amount);
    total = total.add(amount);
  }
  return { total, byId };
}

/** Сколько часов зачесть с прошлого начисления: не больше одного периода выплаты и не меньше нуля. */
export function creditedHours(lastAccrual: number, now: number, payoutMs: number): number {
  const elapsed = now - lastAccrual;
  return elapsed > 0 ? Math.min(elapsed, payoutMs) / HOUR_MS : 0;
}

/** Начисленное и ещё не выплаченное: id вложения → сумма. В сейве лежит как есть. */
export type PendingIncome = Record<string, string>;

export function addPending(pending: PendingIncome, perHour: ReadonlyMap<string, Decimal>, hours: number): PendingIncome {
  if (hours <= 0 || perHour.size === 0) return pending;
  const next = { ...pending };
  for (const [id, amount] of perHour) next[id] = D(next[id] ?? '0').add(amount.mul(hours)).toString();
  return next;
}

export function pendingTotal(pending: PendingIncome): Decimal {
  return Object.values(pending).reduce((sum, amount) => sum.add(D(amount)), D(0));
}
