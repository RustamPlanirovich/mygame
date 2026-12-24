/**
 * ВЗНОСЫ: оплата по частям того, что целиком на склад не помещается.
 *
 * Появились у мегаструктур (аудит 12.2026, п. 44), понадобились бесконечным исследованиям (bigplan 72) —
 * правила одни, поэтому и живут они один раз. Модуль не знает, за что платят: ему дают цену, внесённое и
 * запас, а кто списывает и что наступает после последнего взноса, решают `megastructureFunding.ts` и
 * `repeatableFunding.ts`.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';

export type Funds<K extends string> = Partial<Record<K, Decimal>>;

const ZERO = D(0);

export interface FundingLine<K extends string = string> {
  key: K;
  price: Decimal;
  paid: Decimal;
  /** Сколько ещё внести; 0 — позиция закрыта. */
  left: Decimal;
  /** Доля внесённого, 0..1. */
  share: number;
}

const entriesOf = <K extends string>(funds: Funds<K>) => Object.entries(funds) as Array<[K, Decimal]>;

/** Цена и внесённое по позициям — в том порядке, в каком их перечисляет цена. */
export function linesOf<K extends string>(price: Funds<K>, funds: Funds<K> = {}): FundingLine<K>[] {
  return entriesOf(price).map(([key, price]) => {
    const paid = funds[key] ?? ZERO;
    const rest = price.sub(paid);
    // Хвост двоичного округления (внесли 0,1 десять раз) не должен держать оплату вечно.
    const left = rest.lte(price.mul(1e-9)) ? ZERO : rest;
    return { key, price, paid, left, share: left.lte(0) ? 1 : paid.div(price).toNumber() };
  });
}

export const isPaidUp = (lines: readonly FundingLine[]): boolean => lines.every((line) => line.left.lte(0));

/** Общая готовность: среднее по позициям — цены у них разного масштаба, складывать их нельзя. */
export const paidShare = (lines: readonly FundingLine[]): number =>
  lines.reduce((sum, line) => sum + line.share, 0) / lines.length;

/** Позиция, которая держит всё остальное; при равенстве — первая по цене. */
export const laggingLine = <K extends string>(lines: readonly FundingLine<K>[]): FundingLine<K> =>
  lines.reduce((worst, line) => (line.share < worst.share ? line : worst));

export const hasFunds = <K extends string>(funds?: Funds<K>): boolean =>
  entriesOf(funds ?? {}).some(([, amount]) => !!amount && amount.gt(0));

/**
 * Что спишется, если игрок хочет внести `want`: не больше имеющегося и не больше недостающего.
 * Пустой результат — вносить нечего.
 */
export function planPayment<K extends string>(
  lines: readonly FundingLine<K>[],
  stockOf: (key: K) => Decimal,
  want: Funds<K>,
): Funds<K> {
  const payment: Funds<K> = {};
  for (const { key, left } of lines) {
    const wanted = want[key];
    if (!wanted) continue;
    const amount = wanted.min(left).min(stockOf(key));
    if (amount.gt(0)) payment[key] = amount;
  }
  return payment;
}

export function addFunds<K extends string>(funds: Funds<K> | undefined, payment: Funds<K>): Funds<K> {
  const next: Funds<K> = { ...funds };
  for (const [key, amount] of entriesOf(payment)) next[key] = (next[key] ?? ZERO).add(amount);
  return next;
}
