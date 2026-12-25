/**
 * Слова о деньгах гильдии (bigplan 73): вопрос перед взносом, чего не хватает и что пропадёт при роспуске.
 *
 * Взнос вернуть нельзя, а уходил он с одного нажатия и молча; роспуск называл казну, но не усиления, за которые
 * она уже потрачена. Отдельно от панели — чтобы проверять фразы, не поднимая экран.
 */

import type { GuildBoostsDTO, TradeGuildDTO, VaultBalanceDTO } from '../../../core/gameTypes.market';
import { shortBy } from '../../../core/math/amountDraft';
import { D } from '../../../core/math/format';
import { GUILD_BOOST_INFO, guildBoostStrengthText } from '../../../core/systems/guildBoosts';
import { amountInText, formatExactAmount, formatTimeLeft } from '../../../features/marketEscrow';
import { parseAmountInput } from '../../../features/vaultBridge';

export interface DepositCheck {
  /** Сумма для сервера; null — вносить нельзя. */
  amount: string | null;
  /** Почему нельзя; null — можно или поле ещё пустое. */
  problem: string | null;
  /** Сколько игрок хотел, если в сейфе столько нет: рядом встанет «Перевести в сейф». */
  wanted?: string;
}

/** Годится ли сумма взноса. `available` — свободные кредиты сейфа; null — сейф ещё не загружен, решит сервер. */
export function checkDeposit(input: string, available: string | null): DepositCheck {
  if (!input.trim()) return { amount: null, problem: null };
  const parsed = parseAmountInput(input);
  if ('error' in parsed) return { amount: null, problem: parsed.error };
  if (available !== null && D(available).lt(parsed.amount)) {
    const missing = amountInText(shortBy(D(parsed.amount), D(available)));
    return { amount: null, problem: `В сейфе биржи не хватает ${missing} ₡.`, wanted: parsed.amount };
  }
  return { amount: parsed.amount, problem: null };
}

/** Свободные кредиты сейфа для проверки взноса. */
export const freeVaultCredits = (credits: VaultBalanceDTO, loadedAt: number): string | null =>
  loadedAt === 0 ? null : credits.available;

/** «100 000»: в вопросе о невозвратных деньгах «100000» и «1000000» путаются. */
export const exactCredits = (amount: string): string =>
  D(amount).lt(1e15) ? Number(amount).toLocaleString('ru-RU', { maximumFractionDigits: 6 }) : formatExactAmount(amount);

/** «+0» читалось поломкой: за взнос в уже богатую казну опыта и правда нет. */
const depositXpText = (xp: number | null) =>
  xp === null ? '' : xp > 0 ? ` Опыт гильдии: +${xp}.` : ' Опыта гильдии он не прибавит: его дают в основном сделки.';

/** `xp` — сколько опыта прибавит взнос; null — правила ещё не пришли. Ждали «втрое больше денег — втрое больше опыта». */
export const depositQuestion = (amount: string, guildName: string, xp: number | null) => ({
  title: `Внести ${exactCredits(amount)} ₡ в казну «${guildName}»?`,
  message: `Вернуть взнос нельзя, даже если вы выйдете из гильдии.${depositXpText(xp)}`,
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
    (lost ? `Для вас сразу кончатся усиления: ${lost}. Вернётесь — эти уже не подействуют. ` : '') +
    'Внесённое в казну не возвращается.'
  );
}

/** «В казне 50.0K из 100K — не хватает 50.0K ₡»; null — хватает. */
export function treasuryShortage(treasury: string, price: string): string | null {
  const missing = D(price).sub(treasury);
  if (missing.lte(0)) return null;
  return `В казне ${amountInText(treasury)} из ${amountInText(price)} ₡ — не хватает ${amountInText(missing)} ₡`;
}

/** Строка гильдии в «Найти»: во что вступаешь, раньше узнавали только вступив (bigplan 77). `now` — часы игрока. */
export function guildNowText({ liveBoosts = [], activeMembers = 0 }: Pick<TradeGuildDTO, 'liveBoosts' | 'activeMembers'>, now: number): string {
  const live = liveBoosts
    .filter((b) => b.endsAt > now && Object.hasOwn(GUILD_BOOST_INFO, b.kind))
    .map((b) => {
      const { title, unit } = GUILD_BOOST_INFO[b.kind];
      return `«${title}» ${unit(guildBoostStrengthText(b.strength))}, ещё ${formatTimeLeft(b.endsAt, now)}`;
    });
  return `${live.length > 0 ? `Сейчас: ${live.join('; ')}` : 'Усилений сейчас нет'} · активных ${activeMembers}`;
}

/** Текст, которым зовут друга: где искать и что набрать. */
export const inviteText = ({ name, tag }: Pick<TradeGuildDTO, 'name' | 'tag'>): string =>
  `Вступайте в гильдию «${name}» в «PROTOCOL: YGGDRASIL»: «Меню» → «Гильдия» → «Найти», в поиске наберите ${tag}.`;
