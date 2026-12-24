/**
 * ЧИСТАЯ СТОИМОСТЬ: из чего складывается и как менялась за сутки (bigplan 73).
 *
 * Раньше считалось только то, что лежит в партии: внёс кредиты в сейф биржи — «обеднел» на всю сумму, занял у
 * игрока — долг показан, а не вычтен. Слагаемые теперь одни и для суммы, и для списка под ней: разойтись они
 * не могут.
 */

import type Decimal from 'break_eternity.js';
import type { NetWorthPoint } from '../gameTypes.finance';
import { D } from '../math/format';

/** Деньги игрока вне партии. О них знает только сервер. */
export interface OutsideMoney {
  /** Кредиты сейфа биржи — и свободные, и занятые заявками или залогом. */
  vault: Decimal;
  /** Что вам должны другие игроки. */
  lent: Decimal;
  /** Что вы должны другим игрокам. Залог под этот долг лежит в `vault`. */
  borrowed: Decimal;
}

export interface OwnMoney {
  credits: Decimal;
  account: Decimal;
  savings: Decimal;
  stocks: Decimal;
  funds: Decimal;
  bankDebt: Decimal;
}

export interface NetWorthRow {
  id: string;
  label: string;
  /** Долг — со знаком минус: строки складываются как есть. */
  amount: Decimal;
}

/** Все слагаемые, пустые не показываем. `outside: null` — сервер ещё не ответил. */
export function netWorthRows(own: OwnMoney, outside: OutsideMoney | null): NetWorthRow[] {
  const rows: NetWorthRow[] = [
    { id: 'credits', label: 'Кредиты колонии', amount: own.credits },
    { id: 'account', label: 'Счёт в банке', amount: own.account },
    { id: 'savings', label: 'Вклад', amount: own.savings },
    { id: 'stocks', label: 'Акции', amount: own.stocks },
    { id: 'funds', label: 'Фонды', amount: own.funds },
    { id: 'vault', label: 'Сейф биржи: свободные, в заявках и в залоге', amount: outside?.vault ?? D(0) },
    { id: 'lent', label: 'Вам должны игроки', amount: outside?.lent ?? D(0) },
    { id: 'bankDebt', label: 'Долг банку', amount: own.bankDebt.neg() },
    { id: 'borrowed', label: 'Долг игрокам', amount: outside?.borrowed.neg() ?? D(0) },
  ];
  return rows.filter((row) => !row.amount.eq(0));
}

export const netWorthTotal = (rows: readonly NetWorthRow[]): Decimal => rows.reduce((sum, row) => sum.add(row.amount), D(0));

const DAY_MS = 24 * 60 * 60 * 1000;

/** Дописать точку. Точки, посчитанные без сейфа и займов, выбрасываем: рядом с новыми они выглядят скачком. */
export function addNetWorthPoint(history: readonly NetWorthPoint[], point: { timestamp: number; value: string }, limit: number): NetWorthPoint[] {
  return [...history.filter((p) => p.whole), { ...point, whole: true as const }].slice(-limit);
}

export interface NetWorthDay {
  change: Decimal;
  /** Доля от начального значения, в процентах. */
  changePercent: number;
  high: Decimal;
  low: Decimal;
  /** Сколько времени на самом деле покрывают точки; 0 — сравнивать ещё не с чем. */
  spanMs: number;
}

/**
 * Последние сутки. Нынешнее значение — тоже точка: история пишется раз в пять минут, и без него «Максимум»
 * стоял ниже самой «Чистой стоимости».
 */
export function netWorthDay(history: readonly NetWorthPoint[], current: Decimal, now: number): NetWorthDay {
  const points = history.filter((p) => p.timestamp >= now - DAY_MS);
  if (points.length === 0) return { change: D(0), changePercent: 0, high: current, low: current, spanMs: 0 };
  const start = D(points[0].value);
  const change = current.sub(start);
  let high = current;
  let low = current;
  for (const point of points) {
    const value = D(point.value);
    if (value.gt(high)) high = value;
    if (value.lt(low)) low = value;
  }
  return {
    change,
    changePercent: start.eq(0) ? 0 : change.div(start.abs()).mul(100).toNumber(),
    high,
    low,
    spanMs: Math.max(0, now - points[0].timestamp),
  };
}
