/**
 * Платёж по P2P-займу из сейфа биржи (аудит 12.2026, п. 33).
 *
 * Сервер сам списывает платёж с сейфа заёмщика. Карточка займа в «Кредитах» об этом не знала:
 * она сначала снимала ту же сумму с кредитов колонии, и один платёж стоил игроку дважды, а при
 * пустом сейфе отказывала, хотя проверяла вовсе не его. Поэтому здесь нет ни одного обращения
 * к кредитам колонии — только сейф: обновить остаток, проверить, заплатить, обновить снова.
 */

import type Decimal from 'break_eternity.js';
import { D, formatNumber } from '../../../core/math/format';

export interface P2PPaymentDeps {
  /** Перечитать сейф с сервера. */
  refreshVault: () => Promise<void>;
  /** Свободные кредиты сейфа после обновления; null — остаток узнать не удалось. */
  vaultAvailable: () => string | null;
  pay: (loanId: string, amount: string) => Promise<{ success: boolean; error?: string }>;
}

export type P2PPaymentResult = { ok: true; paid: Decimal } | { ok: false; error: string };

export async function payP2PLoanFromVault(
  loan: { id: string; remainingBalance: string },
  amount: string,
  deps: P2PPaymentDeps,
): Promise<P2PPaymentResult> {
  // Лишнее сервер не возьмёт: больше остатка долга не спишется, и показывать надо столько же.
  const due = D(amount || '0').min(D(loan.remainingBalance));
  if (!due.gt(0)) return { ok: false, error: 'Укажите сумму платежа.' };

  await deps.refreshVault();
  const available = deps.vaultAvailable();
  // Остаток неизвестен (сеть моргнула) — решает сервер: он проверяет сейф сам.
  if (available !== null && due.gt(D(available))) {
    return {
      ok: false,
      error: `В сейфе биржи ${formatNumber(D(available))} ₡, а нужно ${formatNumber(due)} ₡. Пополните сейф на вкладке P2P.`,
    };
  }

  const result = await deps.pay(loan.id, amount);
  await deps.refreshVault();
  return result.success
    ? { ok: true, paid: due }
    : { ok: false, error: result.error || 'Платёж не прошёл. Попробуйте ещё раз.' };
}
