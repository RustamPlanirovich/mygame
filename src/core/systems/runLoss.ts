/**
 * ЧТО СГОРИТ ПРИ ПЕРЕЗАПУСКЕ, КРОМЕ САМОЙ СТАНЦИИ (аудит 12.2026, п. 135, 44).
 *
 * Банк, долги и культура переживали престиж, а экран престижа об этом молчал. Теперь банк и долги
 * сгорают (решение владельца), и узнать об этом игрок обязан до нажатия — с суммами. Список один
 * на панель и на окно подтверждения; окно вознесения берёт его же.
 */

import type Decimal from 'break_eternity.js';
import type { MegastructureFundKey, MegastructureFunds, MegastructureId, MegastructuresState } from '../gameTypes';
import { MEGASTRUCTURES } from '../constants/megastructures';
import { formatNumber } from '../math/format';
import { resourceLabel } from '../i18n/label';
import { hasFunds } from './megastructureFunding';

/** Банк игрока: то, что лежит вне кредитов базы. */
export interface BankFacts {
  /** Расчётный счёт. */
  account: Decimal;
  /** Вклад. */
  savings: Decimal;
  /** Акции и паи по последним ценам. */
  investments: Decimal;
  /** Непогашенные кредиты банка. */
  debt: Decimal;
}

const CURRENCY_LABEL: Partial<Record<MegastructureFundKey, string>> = {
  credits: 'Кредиты',
  researchPoints: 'Очки исследований',
  influence: 'Влияние',
};

/** Подпись позиции взноса: ресурс склада или валюта. */
export const fundLabel = (key: MegastructureFundKey): string => CURRENCY_LABEL[key] ?? resourceLabel(key);

export function formatFunds(funds: MegastructureFunds): string {
  return (Object.entries(funds) as Array<[MegastructureFundKey, Decimal]>)
    .filter(([, amount]) => amount?.gt(0))
    .map(([key, amount]) => `${fundLabel(key)} ${formatNumber(amount)}`)
    .join(', ');
}

/** Строки «сгорит»: банк, мегаструктуры, взносы. Пустые пропущены — читать нечего. */
export function runLossLines(facts: { bank: BankFacts; megastructures: MegastructuresState }): string[] {
  const { bank, megastructures } = facts;
  const lines: string[] = [];
  const money = [
    bank.account.gt(0) ? `счёт ${formatNumber(bank.account)} ₡` : '',
    bank.savings.gt(0) ? `вклад ${formatNumber(bank.savings)} ₡` : '',
    bank.investments.gt(0) ? `акции и паи ${formatNumber(bank.investments)} ₡` : '',
  ].filter(Boolean);
  if (money.length > 0) lines.push(`банк: ${money.join(', ')}`);
  if (bank.debt.gt(0)) lines.push(`кредиты банка: долг ${formatNumber(bank.debt)} ₡ спишется`);

  const built = Object.keys(megastructures.built) as MegastructureId[];
  const building = megastructures.constructionQueue.map((job) => job.megastructureId);
  const names = [
    ...built.map((id) => MEGASTRUCTURES[id]?.name),
    ...building.map((id) => (MEGASTRUCTURES[id] ? `${MEGASTRUCTURES[id].name} (строится)` : undefined)),
  ].filter(Boolean);
  if (names.length > 0) lines.push(`мегаструктуры: ${names.join(', ')}`);

  for (const [id, funds] of Object.entries(megastructures.funds) as Array<[MegastructureId, MegastructureFunds]>) {
    if (!hasFunds(funds) || building.includes(id)) continue;
    lines.push(`взносы, ${MEGASTRUCTURES[id].name}: ${formatFunds(funds)}`);
  }
  return lines;
}
