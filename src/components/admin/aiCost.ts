/** Сколько стоят персонажи — деньгами (bigplan 77): «токенов: 812 034 из 900 000» владельцу ничего не говорило. */
import type { AiUsage } from '../../utils/adminApi';
import { formatInt } from '../../utils/adminFormat';

/** Сколько суточного запаса осталось, 0–100. Предел 0 — персонажам отвечать нельзя, то есть запаса нет. */
export const budgetLeft = (tokens: number, dailyTokens: number): number =>
  dailyTokens > 0 ? Math.max(0, Math.min(100, Math.round((1 - tokens / dailyTokens) * 100))) : 0;

/** Ниже этого запаса пора смотреть: к вечеру отвечать придётся самому. */
export const LOW_BUDGET = 10;

/** «~0,04 $». Меньше цента — тоже деньги, а не ноль. */
export function moneyText(tokens: number, pricePerMillion: number): string {
  const cost = (tokens / 1e6) * pricePerMillion;
  if (cost > 0 && cost < 0.01) return 'меньше 0,01 $';
  return `~${cost.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
}

/** «Сегодня: ~0,04 $ · 30 дней: ~1,10 $ · запас на сегодня 4 %». Без цены — токенами. */
export function costLine(usage: { today: AiUsage; month: AiUsage; dailyTokens: number }, pricePerMillion: number | null): string {
  const spent = ({ tokens }: AiUsage) => (pricePerMillion === null ? `${formatInt(tokens)} токенов` : moneyText(tokens, pricePerMillion));
  return `Сегодня: ${spent(usage.today)} · 30 дней: ${spent(usage.month)} · запас на сегодня ${budgetLeft(usage.today.tokens, usage.dailyTokens)}\u00a0%`;
}
