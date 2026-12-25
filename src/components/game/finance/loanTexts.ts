/** Общие подписи займов у игроков: одни и те же статусы и даты стояли в двух файлах, каждый со своими словами. */
import type Decimal from 'break_eternity.js';
import { LOAN_PRODUCTS } from '../../../core/constants/funds';
import type { P2PLoanStatus } from '../../../core/gameTypes.ai';
import { plural } from '../../../core/i18n/plural';
import { shortBy } from '../../../core/math/amountDraft';
import { formatNumber } from '../../../core/math/format';

const STATUS: Partial<Record<string, { text: string; tone: string }>> = {
  open: { text: 'ждёт заёмщика', tone: 'text-info' },
  active: { text: 'выдан', tone: 'text-warning' },
  paid: { text: 'возвращён', tone: 'text-accent' },
  defaulted: { text: 'не возвращён в срок', tone: 'text-danger' },
  cancelled: { text: 'отменено', tone: 'text-content-muted' },
};

// Сервер помечает просроченное предложение статусом, которого нет в типе, — отсюда запасной ответ.
export const loanStatus = (status: P2PLoanStatus) => STATUS[status] ?? { text: 'срок вышел', tone: 'text-content-muted' };

export const shortDate = (timestamp: number) =>
  new Date(timestamp).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' });

const DAY_MS = 86_400_000;
export const daysText = (count: number) => `${count} ${plural(count, 'день', 'дня', 'дней')}`;

/**
 * Сколько осталось или на сколько просрочено — по самому сроку (bigplan 77). Сервер считает полные сутки просрочки, и в
 * первые из них экран писал «ещё 0 дней», когда репутация уже упала.
 */
export function dueText(dueDate: number, now = Date.now()): { late: boolean; text: string } {
  const left = dueDate - now;
  if (left <= 0) {
    const over = Math.floor(-left / DAY_MS);
    return { late: true, text: over > 0 ? `просрочен на ${daysText(over)}` : 'просрочен' };
  }
  return { late: false, text: left < DAY_MS ? 'осталось меньше суток' : `ещё ${daysText(Math.ceil(left / DAY_MS))}` };
}

/** «переплата 384 ₡ (0.4 %) за 7 дней» — одними словами у банка и у игроков, чтобы их можно было сравнить (bigplan 77). */
export const overpayText = (sum: Decimal, percent: number, termDays: number) =>
  `переплата ${formatNumber(sum)} ₡ (${percent.toFixed(1)} %) за ${daysText(termDays)}`;

/** «Не хватает 1.92 ₡» вместо двух одинаковых округлённых сумм: «нужно 200.82K, там 200.82K» (bigplan 77). */
export const vaultShortText = (need: Decimal, vaultFree: Decimal, purpose = '') =>
  `Не хватает ${formatNumber(shortBy(need, vaultFree))} ₡ в сейфе биржи${purpose}.`;

/**
 * Имя банковского кредита. Сам кредит хранит только срок, а он у каждого предложения свой: вместо «Банк #xd963g»
 * игрок видит то же имя, что и на кнопке «Взять» (bigplan 73).
 */
export const bankLoanName = (termDays: number): string =>
  LOAN_PRODUCTS.find((product) => product.termDays === termDays)?.name ?? 'Кредит банка';
