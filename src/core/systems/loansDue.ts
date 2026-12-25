/**
 * ЗАЙМЫ, КОТОРЫЕ ЖДУТ ИГРОКА — для метки у «Финансов» в «Меню» (bigplan 77).
 *
 * Метка обещает «зайди, там есть дело». Банк в срок списывает платёж сам, поэтому его кредит считается, только когда
 * в кассе не хватает; заём у игрока возвращают руками — он считается за сутки до срока и всё время просрочки.
 */
import type Decimal from 'break_eternity.js';
import type { P2PLoan } from '../gameTypes.ai';
import type { Loan } from '../gameTypes.finance';
import { D } from '../math/format';
import { installmentLeft, isOwedDefault } from '../../utils/loanCalculator';

const DAY_MS = 86_400_000;

export function loansWaiting(
  bank: readonly Loan[],
  players: readonly Pick<P2PLoan, 'status' | 'remainingBalance' | 'dueDate'>[],
  cash: Decimal,
  now: number,
): number {
  const soon = (due: number) => due - now < DAY_MS;
  const fromBank = bank.filter(
    (loan) => isOwedDefault(loan) || (loan.status === 'active' && soon(loan.nextPaymentDate) && installmentLeft(loan).gt(cash)),
  );
  const fromPlayers = players.filter(
    (loan) => (loan.status === 'active' || loan.status === 'defaulted') && soon(loan.dueDate) && D(loan.remainingBalance).gt(0),
  );
  return fromBank.length + fromPlayers.length;
}
