/**
 * ЗАЁМНОЕ В СЕЙФ БИРЖИ НЕ ВНОСЯТ (bigplan 71).
 *
 * Сейф переживает престиж, а долг банку сгорает вместе с забегом. Поэтому круг «взял кредит — унёс в
 * сейф — начал заново» печатал кредиты и отдавал их другим игрокам: казна гильдии, займы и сделки берут
 * деньги как раз из сейфа. Своим считается то, что останется, если вернуть долг прямо сейчас.
 *
 * Товары — тот же круг в обход: на заёмное покупали руду и сталь на «Торговле» и уносили в сейф их. Пока долг
 * больше кредитов на руках, товары не вносятся вовсе (bigplan 73); хватает вернуть долг — вносите что угодно.
 *
 * Без долга правило не вмешивается: у обычного игрока ничего не меняется. То же самое проверяет сервер
 * (`refuseBorrowedDeposit` в server/vault-ops.js) — вкладка прежней сборки о запрете не знает.
 */
import type Decimal from 'break_eternity.js';
import { formatNumber } from '../math/format';

/** Сколько кредитов колонии можно внести: за вычетом долга банку. */
export function ownCredits(credits: Decimal, bankDebt: Decimal): Decimal {
  return credits.sub(bankDebt.max(0)).max(0);
}

/** Почему столько кредитов внести нельзя; null — можно (или дело не в долге). */
export function borrowedDepositRefusal(credits: Decimal, bankDebt: Decimal, amount: Decimal): string | null {
  if (!bankDebt.gt(0)) return null;
  const own = ownCredits(credits, bankDebt);
  if (amount.lte(own)) return null;
  const debt = formatNumber(bankDebt);
  return own.gt(0)
    ? `Внести можно до ${formatNumber(own)} ₡: остальное нужно, чтобы вернуть ${debt} ₡ банку. Заёмные кредиты в сейф не вносятся.`
    : `Внести кредиты пока нельзя: вы должны банку ${debt} ₡, а заёмное в сейф не вносится. Погасите кредит — и вносите своё.`;
}

/** Почему нельзя вносить товары; null — можно. От их количества не зависит: решает, чем вернуть долг. */
export function borrowedGoodsRefusal(credits: Decimal, bankDebt: Decimal): string | null {
  if (!bankDebt.gt(0) || credits.gte(bankDebt)) return null;
  return `Товары в сейф пока не вносятся: вы должны банку ${formatNumber(bankDebt)} ₡, а на руках ${formatNumber(credits)} ₡. Погасите кредит или накопите столько же — и вносите.`;
}
