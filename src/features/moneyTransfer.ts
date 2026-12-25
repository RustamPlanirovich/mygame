/**
 * Переводы и продажа вложений — связка банка, сейфа биржи и кассы базы (bigplan 73).
 *
 * Правила и порядок шагов — в `core/systems/moneyTransfer.ts`, здесь только настоящие кошельки. Сейф трогают
 * лишь `depositToVault`/`withdrawFromVault`: они меняют его одной транзакцией с сейвом и сами отказывают
 * заёмному и «Творческому режиму», поэтому обойти запрет через это окно нельзя.
 */
import type Decimal from 'break_eternity.js';
import { isSandboxMap } from '../core/constants/maps';
import { VAULT_CREDITS } from '../core/gameTypes.market';
import { D } from '../core/math/format';
import { runTransfer, type MoneyFacts, type MoneyPlace, type TransferOutcome } from '../core/systems/moneyTransfer';
import { sharesForAmount } from '../core/systems/fundShares';
import { bankMoneyFacts, useFinanceStore } from './financeStore';
import { useGameStore } from './gameStore';
import { useMarketStore } from './marketStore';
import { getSaveSession } from './saveRevision';
import { floorToDepositable } from './vaultBridge';

/** Деньги игрока на сейчас: по ним окно «Перевести» считает предел и причину отказа. */
export function moneyFacts(): MoneyFacts {
  const { vaultLoadedAt, vaultCredits, vaultBusy } = useMarketStore.getState();
  return {
    ...bankMoneyFacts(),
    vault: vaultLoadedAt === 0 ? null : D(vaultCredits.available),
    sandbox: isSandboxMap(useGameStore.getState().maps.currentMapId),
    fromFile: getSaveSession().fileRun !== null,
    vaultWaiting: vaultBusy || Boolean(getSaveSession().vaultOp?.lost),
  };
}

export function transferMoney(from: MoneyPlace, to: MoneyPlace, amount: Decimal): Promise<TransferOutcome> {
  const { depositToVault, withdrawFromVault } = useMarketStore.getState();
  return runTransfer(from, to, amount, {
    move: useFinanceStore.getState().transferMoney,
    deposit: (text) => depositToVault(VAULT_CREDITS, text),
    withdraw: (text) => withdrawFromVault(VAULT_CREDITS, text),
    vaultAmount: floorToDepositable,
  });
}

type SaleResult = { ok: true; received: Decimal; profit: Decimal } | { ok: false; error: string };

/** Продать и сразу забрать в кассу: покупка берёт деньги из кассы сама, и обратная дорога такая же короткая. */
function sellToCash(sell: () => { success: boolean; profit: Decimal; error?: string }): SaleResult {
  const store = useFinanceStore.getState;
  const before = D(store().bank.balance);
  const sold = sell();
  if (!sold.success) return { ok: false, error: sold.error ?? 'Сделка не прошла' };
  const received = D(store().bank.balance).sub(before);
  // Выручка уже на счёте. Не прошёл бы перевод — она там и осталась, видна в полосе счетов.
  store().transferMoney('account', 'cash', received);
  return { ok: true, received, profit: sold.profit };
}

/** Забрать из фонда СУММУ: игрок думает в ₡, а не в паях. */
export function withdrawFundToCash(fundId: string, amount: Decimal): SaleResult {
  const { fundInvestments, withdrawFromFund } = useFinanceStore.getState();
  const investment = fundInvestments.find((i) => i.fundId === fundId);
  if (!investment) return { ok: false, error: 'В этом фонде у вас ничего нет.' };
  const shares = sharesForAmount(amount, D(investment.shares), D(investment.currentValue));
  return sellToCash(() => withdrawFromFund(fundId, shares));
}

export function sellStockToCash(stockId: string, shares: Decimal): SaleResult {
  return sellToCash(() => useFinanceStore.getState().sellStock(stockId, shares));
}
