/**
 * Слова о деньгах гильдии (bigplan 73): вопрос перед взносом, чего не хватает и что пропадёт при роспуске.
 *
 * Взнос вернуть нельзя, а уходил он с одного нажатия и молча; роспуск называл казну, но не усиления, за которые
 * она уже потрачена. Отдельно от панели — чтобы проверять фразы, не поднимая экран.
 */

import type { GuildBoostsDTO, VaultBalanceDTO } from '../../../core/gameTypes.market';
import { D } from '../../../core/math/format';
import { GUILD_BOOST_INFO } from '../../../core/systems/guildBoosts';
import { amountInText, formatExactAmount, formatTimeLeft } from '../../../features/marketEscrow';
import { parseAmountInput } from '../../../features/vaultBridge';

export interface DepositCheck {
  /** Сумма для сервера; null — вносить нельзя. */
  amount: string | null;
  /** Почему нельзя; null — можно или поле ещё пустое. */
  problem: string | null;
}

/** Годится ли сумма взноса. `available` — свободные кредиты сейфа; null — сейф ещё не загружен, решит сервер. */
export function checkDeposit(input: string, available: string | null): DepositCheck {
  if (!input.trim()) return { amount: null, problem: null };
  const parsed = parseAmountInput(input);
  if ('error' in parsed) return { amount: null, problem: parsed.error };
  if (available !== null && D(available).lt(parsed.amount)) {
    return { amount: null, problem: `В сейфе биржи не хватает ${amountInText(D(parsed.amount).sub(available))} ₡.` };
  }
  return { amount: parsed.amount, problem: null };
}

/** Свободные кредиты сейфа для проверки взноса. */
export const freeVaultCredits = (credits: VaultBalanceDTO, loadedAt: number): string | null =>
  loadedAt === 0 ? null : credits.available;

/** «100 000»: в вопросе о невозвратных деньгах «100000» и «1000000» путаются. */
export const exactCredits = (amount: string): string =>
  D(amount).lt(1e15) ? Number(amount).toLocaleString('ru-RU', { maximumFractionDigits: 6 }) : formatExactAmount(amount);

export const depositQuestion = (amount: string, guildName: string) => ({
  title: `Внести ${exactCredits(amount)} ₡ в казну «${guildName}»?`,
  message: 'Вернуть взнос нельзя, даже если вы выйдете из гильдии.',
  confirmText: 'Внести',
});

/** «Общая смена» (ещё 5 ч 10 мин), «Торговая сеть» (ещё 2 ч 0 мин)»; null — ничего не действует. */
function runningBoosts(boosts: GuildBoostsDTO | null | undefined, now: number, onlyMine: boolean): string | null {
  const until = new Map<string, number>();
  for (const b of boosts?.active ?? []) {
    if (b.endsAt <= now || (onlyMine && !b.forMe) || !Object.hasOwn(GUILD_BOOST_INFO, b.kind)) continue;
    const title = GUILD_BOOST_INFO[b.kind].title;
    until.set(title, Math.max(until.get(title) ?? 0, b.endsAt));
  }
  if (until.size === 0) return null;
  return [...until].map(([title, at]) => `«${title}» (ещё ${formatTimeLeft(at, now)})`).join(', ');
}

/** Роспуск: что именно исчезнет. Сроки — по часам сервера, `serverNow` из того же ответа. */
export function disbandMessage(treasury: string, boosts: GuildBoostsDTO | null | undefined, now: number): string {
  const lost = runningBoosts(boosts, now, false);
  return (
    `Гильдия исчезнет для всех участников вместе с уровнем, чатом и казной (${amountInText(treasury)} ₡). ` +
    'Казна никому не возвращается. ' +
    (lost ? `Сразу кончатся оплаченные усиления: ${lost}. ` : '') +
    'Отменить это нельзя.'
  );
}

export function leaveMessage(boosts: GuildBoostsDTO | null | undefined, now: number): string {
  const lost = runningBoosts(boosts, now, true);
  return (
    'Вы потеряете бонусы гильдии и доступ к её чату. ' +
    (lost ? `Для вас сразу кончатся усиления: ${lost}. ` : '') +
    'Внесённое в казну не возвращается.'
  );
}

/** «В казне 50.0K из 100K — не хватает 50.0K ₡»; null — хватает. */
export function treasuryShortage(treasury: string, price: string): string | null {
  const missing = D(price).sub(treasury);
  if (missing.lte(0)) return null;
  return `В казне ${amountInText(treasury)} из ${amountInText(price)} ₡ — не хватает ${amountInText(missing)} ₡`;
}
