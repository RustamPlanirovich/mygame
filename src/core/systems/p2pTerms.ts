/**
 * ЧТО ОЗНАЧАЕТ «ВЗЯТЬ» ЗАЁМ У ИГРОКА (bigplan 71).
 *
 * Кнопка брала деньги с одного касания: комиссию, день возврата, заморозку залога и то, что проценты
 * платятся за весь срок даже при досрочном возврате, игрок узнавал потом. Расчёт — тот же, что у сервера
 * (`loanTerms`, `borrowLoan` в server/p2p-service.js); совпадение сторожит server/p2p-terms.test.js.
 */
import type Decimal from 'break_eternity.js';
import type { P2PLoanOffer } from '../gameTypes.ai';
import { D, formatNumber } from '../math/format';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Доля суммы, которую сервер удерживает при выдаче. */
const BORROW_FEE = 0.01;
/** Сколько очков репутации даёт возвращённый заём (`creditProfile` на сервере). */
const REPUTATION_FOR_RETURN = 10;

type Offer = Pick<P2PLoanOffer, 'amount' | 'interestRate' | 'termDays' | 'requiresCollateral'>;

export interface P2PBorrowTerms {
  /** Придёт в сейф: сумма за вычетом комиссии. */
  received: Decimal;
  fee: Decimal;
  /** Проценты за весь срок. */
  interest: Decimal;
  /** Вернуть всего. */
  total: Decimal;
  dueAt: number;
  /** Сколько заморозят в сейфе до погашения; 0 — без залога. */
  collateral: Decimal;
}

export function p2pBorrowTerms(offer: Offer, now: number): P2PBorrowTerms {
  const principal = D(offer.amount);
  const fee = principal.mul(BORROW_FEE);
  // Сервер округляет проценты вверх до миллионной кредита.
  const interest = principal.mul(offer.interestRate).mul(offer.termDays).div(365).mul(1e6).ceil().div(1e6);
  const total = principal.add(interest);
  return {
    received: principal.sub(fee),
    fee,
    interest,
    total,
    dueAt: now + offer.termDays * DAY_MS,
    collateral: offer.requiresCollateral ? total : D(0),
  };
}

/** Текст вопроса перед займом: сколько придёт, сколько и когда вернуть, чем рискуешь и зачем это. */
export function p2pBorrowMessage(offer: Offer, now: number): string {
  const terms = p2pBorrowTerms(offer, now);
  const due = new Date(terms.dueAt).toLocaleDateString('ru-RU');
  const total = formatNumber(terms.total);
  return [
    `В сейф биржи придёт ${formatNumber(terms.received)} ₡: комиссия выдачи — ${formatNumber(terms.fee)} ₡.`,
    `Вернуть нужно ${total} ₡ до ${due}. Проценты — ${formatNumber(terms.interest)} ₡ за весь срок: досрочный возврат их не уменьшит.`,
    terms.collateral.gt(0)
      ? `В залог заморозится ${total} ₡ из вашего сейфа — весь долг с процентами. Вернёте заём — залог освободится, не вернёте в срок — долг спишут из него.`
      : 'Не вернёте в срок — репутация заёмщика упадёт, а новые займы закроются до погашения.',
    `За возвращённый заём репутация вырастет на ${REPUTATION_FOR_RETURN}: откроются предложения с порогом выше.`,
  ].join('\n');
}
