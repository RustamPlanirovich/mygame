/**
 * «Мои долги» — первыми на вкладке «Займы» (bigplan 73): банковские и у игроков одним списком, «Погасить» на виду.
 *
 * Долг стоял под формой нового кредита и рейтингом, а занятое у игрока — на другой вкладке вовсе. Платят из разных
 * мест, и это сказано у каждого: банку — из кассы базы, игроку — из сейфа биржи (его списывает сервер). Первым — долг
 * с ближайшим сроком (bigplan 77).
 */
import { Fragment, useState } from 'react';
import type Decimal from 'break_eternity.js';
import { useAdvisorStore } from '../../../features/advisorStore';
import { useFinanceStore } from '../../../features/financeStore';
import { useMarketStore } from '../../../features/marketStore';
import type { Loan } from '../../../core/gameTypes.finance';
import type { P2PLoan } from '../../../core/gameTypes.ai';
import { LOAN_MISSED_PENALTY_PERCENT } from '../../../core/constants/financeParams';
import { amountFromText, amountProblem, shortBy, snapToAll } from '../../../core/math/amountDraft';
import { D, formatNumber, formatPrice } from '../../../core/math/format';
import { p2pBorrowTerms } from '../../../core/systems/p2pTerms';
import { calculateEarlyPayoff, formatLoanSummary, generatePaymentSchedule, installmentLeft, isOwedDefault, loanOverpaymentPercent } from '../../../utils/loanCalculator';
import { notify } from '../../../utils/notifications';
import { ActionButton, Fold, Meter } from '../../ui';
import { AmountRow } from './MoneyForm';
import { payP2PLoanFromVault } from './p2pPayment';
import { bankLoanName, daysText, dueText, overpayText, shortDate, vaultShortText } from './loanTexts';
import { ToVaultButton } from './ToVaultButton';
import type { TransferPreset } from './TransferModal';

function BankDebt({ loan, cash }: { loan: Loan; cash: Decimal }) {
  const makePayment = useFinanceStore((s) => s.makePayment);
  const payOffLoan = useFinanceStore((s) => s.payOffLoan);
  const [text, setText] = useState('');

  const defaulted = loan.status === 'defaulted';
  const { totalRemaining, progressPercent, daysRemaining } = formatLoanSummary(loan);
  const { earlyPayoffAmount, savings } = calculateEarlyPayoff(loan);
  const next = installmentLeft(loan);
  // Последний платёж дороже полного погашения: две кнопки рядом закрывали один кредит, и вторая брала больше.
  const partial = !defaulted && next.lt(earlyPayoffAmount);
  const custom = snapToAll(amountFromText(text), D(totalRemaining).min(cash));
  const overpay = loanOverpaymentPercent(loan.interestRate, loan.termDays);
  const short = (sum: Decimal) => (sum.gt(cash) ? `Не хватает ${formatPrice(shortBy(sum, cash))} ₡ в кассе базы.` : null);

  const pay = (sum: Decimal) => {
    const result = makePayment(loan.id, sum);
    if (!result.success) return notify.error(result.error ?? 'Платёж не прошёл');
    setText('');
    notify.success(result.isFullyPaid ? 'Кредит закрыт' : `Платёж ${formatNumber(sum)} ₡ внесён`);
  };
  const payOff = () => {
    const result = payOffLoan(loan.id);
    if (result.success) notify.success(`Кредит закрыт: списано ${formatNumber(earlyPayoffAmount)} ₡`);
    else notify.error(result.error ?? 'Погасить не удалось');
  };

  return (
    <section className={`space-y-2 rounded-md border p-2 ${defaulted ? 'border-danger/50' : 'border-edge'}`}>
      <header className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-semibold text-content-primary">
          {bankLoanName(loan.termDays)} <span className="text-xs font-normal text-content-muted">от {shortDate(loan.startDate)}</span>
        </span>
        <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-warning">{formatNumber(D(totalRemaining))} ₡</span>
      </header>
      <p className="text-xs text-content-muted">
        {defaulted ? (
          <span className="text-danger">Просрочен: пока долг не возвращён, новых кредитов нет.</span>
        ) : (
          <>
            {shortDate(loan.nextPaymentDate)} банк сам спишет {formatNumber(next)} ₡ из кассы базы · весь срок ещё {daysText(daysRemaining)}
            {loan.missedPayments > 0 && <span className="text-danger"> · пропущено: {loan.missedPayments}</span>}
          </>
        )}
        {savings.gt(0) && <> · досрочно дешевле на {formatNumber(savings)} ₡</>}
      </p>
      <div className={`grid gap-2 ${partial ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <ActionButton block tone="primary" reason={short(earlyPayoffAmount)} onClick={payOff}>
          Погасить {formatNumber(earlyPayoffAmount)} ₡
        </ActionButton>
        {partial && (
          <ActionButton block reason={short(next)} onClick={() => pay(next)}>
            Платёж {formatNumber(next)} ₡
          </ActionButton>
        )}
      </div>
      {!defaulted && (
        <Fold title="Своя сумма и график платежей">
          <div className="space-y-2">
            <AmountRow value={text} onChange={setText} max={D(totalRemaining).min(cash)} label="Сумма платежа" />
            <ActionButton block reason={custom.lte(0) ? amountProblem(text) : short(custom)} onClick={() => pay(custom)}>
              {custom.gt(0) ? `Внести ${formatNumber(custom)} ₡` : 'Внести'}
            </ActionButton>
            <Meter value={progressPercent} max={100} tone="accent" />
            <p className="text-xs text-content-muted">
              Выплачено {progressPercent.toFixed(1)}%, {overpayText(D(loan.principal).mul(overpay / 100), overpay, loan.termDays)}. Не хватит
              в кассе на платёж — штраф {LOAN_MISSED_PENALTY_PERCENT.get()}% от остатка, третий пропуск — банк взыщет долг сам.
            </p>
            <div className="max-h-48 overflow-auto rounded-md border border-edge">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th className="text-right">Платёж</th>
                    <th className="text-right">Проценты</th>
                    <th className="text-right">Останется</th>
                  </tr>
                </thead>
                <tbody>
                  {generatePaymentSchedule(loan).slice(0, 12).map((payment) => (
                    <tr key={payment.date} className="font-mono tabular-nums">
                      <td>{shortDate(payment.date)}</td>
                      <td className="text-right" title={`Основной долг: ${formatNumber(D(payment.principalPart))} ₡`}>{formatNumber(D(payment.amount))}</td>
                      <td className="text-right text-warning">{formatNumber(D(payment.interestPart))}</td>
                      <td className="text-right">{formatNumber(D(payment.remainingAfter))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Fold>
      )}
    </section>
  );
}

function PlayerDebt({ loan, onTransfer }: { loan: P2PLoan; onTransfer: (preset: TransferPreset) => void }) {
  const vaultFree = D(useMarketStore((s) => s.vaultCredits.available));
  const vaultKnown = useMarketStore((s) => s.vaultLoadedAt !== 0);
  const fetchVault = useMarketStore((s) => s.fetchVault);
  const payP2PLoan = useAdvisorStore((s) => s.payP2PLoan);
  const payFromCollateral = useAdvisorStore((s) => s.payP2PFromCollateral);
  const [text, setText] = useState('');
  const [paying, setPaying] = useState(false);

  const due = D(loan.remainingBalance);
  const custom = snapToAll(amountFromText(text), due.min(vaultFree));
  const term = dueText(loan.dueDate);
  const late = term.late || loan.status === 'defaulted';
  const collateral = D(loan.collateralCredits ?? '0');
  const { interest } = p2pBorrowTerms({ amount: loan.principal, interestRate: loan.interestRate, termDays: loan.termDays, requiresCollateral: false }, 0);

  const pay = async (amount: string) => {
    // Второе нажатие до ответа — это второй платёж с новым ключом запроса.
    if (paying) return;
    setPaying(true);
    try {
      const result = await payP2PLoanFromVault(loan, amount, {
        refreshVault: fetchVault,
        vaultAvailable: () => {
          const { vaultError, vaultCredits } = useMarketStore.getState();
          return vaultError ? null : vaultCredits.available;
        },
        pay: payP2PLoan,
      });
      if (!result.ok) return notify.error(result.error);
      setText('');
      notify.success(result.message);
    } finally {
      setPaying(false);
    }
  };
  const closeFromCollateral = async () => {
    if (paying) return;
    setPaying(true);
    try {
      const result = await payFromCollateral(loan.id);
      await fetchVault();
      if (!result.success) return notify.error(result.error ?? 'Не удалось закрыть заём из залога');
      const freed = collateral.sub(due);
      notify.success(`Заём закрыт из залога: ${formatNumber(due)} ₡.${freed.gte(0.01) ? ` Остаток залога ${formatNumber(freed)} ₡ снова свободен.` : ''}`);
    } finally {
      setPaying(false);
    }
  };
  const reason = (sum: Decimal) => (paying ? 'Платим…' : vaultKnown && sum.gt(vaultFree) ? vaultShortText(sum, vaultFree) : null);

  return (
    <section className={`space-y-2 rounded-md border p-2 ${late ? 'border-danger/50' : 'border-edge'}`}>
      <header className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-semibold text-content-primary">{loan.lenderName || 'Игрок'}</span>
        <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-warning">{formatNumber(due)} ₡</span>
      </header>
      <p className="text-xs text-content-muted">
        Взято {formatNumber(D(loan.principal))} ₡, проценты {formatNumber(interest)} ₡ за {daysText(loan.termDays)} · вернуть до{' '}
        {shortDate(loan.dueDate)}, <span className={term.late ? 'text-danger' : undefined}>{term.text}</span>
        {collateral.gt(0) && <> · в залоге {formatNumber(collateral)} ₡</>}
      </p>
      <div className="flex flex-wrap items-start gap-2">
        <ActionButton tone="primary" reason={reason(due)} onClick={() => void pay(loan.remainingBalance)}>
          Погасить {formatNumber(due)} ₡
        </ActionButton>
        {vaultKnown && <ToVaultButton need={due} have={vaultFree} onTransfer={onTransfer} />}
        {/* Долг, целиком покрытый залогом, отвечал «денег не хватает»: свои же деньги лежали рядом запертыми (bigplan 77). */}
        {collateral.gte(due) && due.gt(0) && (
          <button type="button" className="btn hud-touch text-xs" disabled={paying} onClick={() => void closeFromCollateral()}>
            Закрыть из залога
          </button>
        )}
      </div>
      <Fold title="Вернуть частью">
        <div className="space-y-2">
          <AmountRow value={text} onChange={setText} max={due.min(vaultFree)} label="Сумма платежа" />
          <ActionButton block reason={custom.lte(0) ? amountProblem(text) : reason(custom)} onClick={() => void pay(custom.toString())}>
            {custom.gt(0) ? `Внести ${formatNumber(custom)} ₡` : 'Внести'}
          </ActionButton>
          <p className="text-xs text-content-muted">
            Процентов уже выплачено {formatNumber(D(loan.interestPaid))} ₡. Они начислены за весь срок: досрочный возврат их не уменьшит.
          </p>
        </div>
      </Fold>
    </section>
  );
}

export function MyDebts({ cash, onTransfer }: { cash: Decimal; onTransfer: (preset: TransferPreset) => void }) {
  const loans = useFinanceStore((s) => s.loans);
  const playerLoans = useAdvisorStore((s) => s.myLoansAsBorrower);
  const bank = loans.filter((l) => l.status === 'active' || isOwedDefault(l));
  const players = playerLoans.filter((l) => l.status === 'active' || (l.status === 'defaulted' && D(l.remainingBalance).gt(0)));
  if (bank.length + players.length === 0) return null;
  const debts = [
    // Просроченный банком долг — раньше всех: он запрещает новые кредиты.
    ...bank.map((loan) => ({ id: loan.id, due: loan.status === 'defaulted' ? 0 : loan.nextPaymentDate, card: <BankDebt loan={loan} cash={cash} /> })),
    ...players.map((loan) => ({ id: loan.id, due: loan.dueDate, card: <PlayerDebt loan={loan} onTransfer={onTransfer} /> })),
  ].sort((a, b) => a.due - b.due);
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-content-secondary">
        Мои долги <span className="font-normal text-content-muted">— банку платят из кассы базы, игрокам из сейфа биржи</span>
      </h3>
      {debts.map(({ id, card }) => <Fragment key={id}>{card}</Fragment>)}
    </div>
  );
}
