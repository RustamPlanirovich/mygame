/** Общие подписи займов у игроков: одни и те же статусы и даты стояли в двух файлах, каждый со своими словами. */
import { LOAN_PRODUCTS } from '../../../core/constants/funds';
import type { P2PLoanStatus } from '../../../core/gameTypes.ai';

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

export const daysLeft = (dueDate: number, now = Date.now()) => Math.max(0, Math.ceil((dueDate - now) / 86_400_000));

/**
 * Имя банковского кредита. Сам кредит хранит только срок, а он у каждого предложения свой: вместо «Банк #xd963g»
 * игрок видит то же имя, что и на кнопке «Взять» (bigplan 73).
 */
export const bankLoanName = (termDays: number): string =>
  LOAN_PRODUCTS.find((product) => product.termDays === termDays)?.name ?? 'Кредит банка';
