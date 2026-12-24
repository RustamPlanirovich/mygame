/**
 * Кредит в банке (bigplan 73): сначала сумма, под ней — какие кредиты её дают и на каких условиях, «Взять» у каждого.
 *
 * Раньше выбирали карточку, потом под карточками открывалось поле, и только там выяснялось, что сумма не подходит.
 * Предел, причина отказа и строка сверху считаются вместе — `utils/loanOffers.ts`.
 */
import { useState } from 'react';
import { incomeSummary, useFinanceStore } from '../../../features/financeStore';
import { getCreditScoreCategory, getCreditScoreCategoryName, getCreditScoreColor } from '../../../core/gameTypes.finance';
import { LOAN_COLLATERAL_PERCENT } from '../../../core/constants/financeParams';
import { LOAN_PRODUCTS, calculateInterestRate, interestRateModifier } from '../../../core/constants/funds';
import { plural } from '../../../core/i18n/plural';
import { amountFromText, snapToAll } from '../../../core/math/amountDraft';
import { D, formatNumber } from '../../../core/math/format';
import { defaultLockReason, loanOverpaymentPercent, outstandingDebt, pledgedSavings, requiredCollateral } from '../../../utils/loanCalculator';
import { bankOfferText, loanAmountProblem, loanOffer } from '../../../utils/loanOffers';
import { notify } from '../../../utils/notifications';
import { ActionButton, Alert, Fold } from '../../ui';
import { AmountRow } from './MoneyForm';
import { shortDate } from './loanTexts';

const MAX_ACTIVE = 3;

export function BankLoans() {
  const [text, setText] = useState('');
  const loans = useFinanceStore((s) => s.loans);
  const creditScore = useFinanceStore((s) => s.creditScore);
  const maxLoanCapacity = useFinanceStore((s) => s.maxLoanCapacity);
  const savingsBalance = useFinanceStore((s) => s.bank.savingsBalance);
  const takeLoan = useFinanceStore((s) => s.takeLoan);

  const refusal =
    defaultLockReason(loans) ??
    (loans.filter((l) => l.status === 'active').length >= MAX_ACTIVE ? 'У вас уже три кредита — больше одновременно нельзя.' : null);
  const freeSavings = D(savingsBalance).sub(pledgedSavings(loans)).max(0);
  const conditions = { creditScore, capacity: D(maxLoanCapacity), debt: outstandingDebt(loans), freeSavings, refusal };
  const offers = LOAN_PRODUCTS.map((product) => loanOffer(product, conditions));
  const best = offers.reduce((top, o) => (o.blocked ? top : top.max(o.max)), D(0));

  const amount = snapToAll(amountFromText(text), best);
  const incomeLoss = amount.gt(0) ? incomeSummary(amount).debtCostPerHour.sub(incomeSummary().debtCostPerHour) : D(0);
  const closed = loans.filter((l) => l.status === 'paid' || l.status === 'defaulted');
  const category = getCreditScoreCategory(creditScore);
  const ratePercent = Math.round((interestRateModifier(creditScore) - 1) * 100);

  const take = (productId: string) => {
    const result = takeLoan(productId, amount);
    if (!result.success) return notify.error(result.error ?? 'Банк отказал в кредите');
    setText('');
    notify.success(`Кредит оформлен: ${formatNumber(amount)} ₡ — в кассе базы`);
  };

  return (
    <div className="space-y-3">
      {refusal ? (
        <Alert tone="warning">{bankOfferText(offers, conditions)}</Alert>
      ) : (
        <>
          <p className="text-sm text-content-secondary">{bankOfferText(offers, conditions)}</p>
          <AmountRow value={text} onChange={setText} max={best} placeholder="Сколько взять, ₡" label="Сумма кредита" />
          <ul className="space-y-2">
            {offers.map((offer) => {
              const { product, min, max, blocked } = offer;
              const overpay = loanOverpaymentPercent(calculateInterestRate(product.baseInterestRate, creditScore), product.termDays);
              const reason = blocked
                ? `${blocked}.`
                : amount.lte(0) ? `Сумма — от ${formatNumber(min)} до ${formatNumber(max)} ₡.`
                : loanAmountProblem(amount.toString(), offer);
              return (
                <li key={product.id} className="space-y-1.5 rounded-md border border-edge p-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-content-primary">{product.name}</span>
                    <span className="shrink-0 font-mono text-xs tabular-nums text-content-secondary">
                      {product.termDays} {plural(product.termDays, 'день', 'дня', 'дней')} · переплата {overpay.toFixed(1)} %
                    </span>
                  </div>
                  {!reason && (
                    <p className="text-xs text-content-muted">
                      Вернуть {formatNumber(amount.mul(1 + overpay / 100))} ₡.
                      {product.requiresCollateral && (
                        <span className="text-warning">
                          {' '}В залог уйдёт {formatNumber(requiredCollateral(product, amount))} ₡ вклада ({LOAN_COLLATERAL_PERCENT.get()} %): не вернёте
                          кредит — банк заберёт его.
                        </span>
                      )}
                    </p>
                  )}
                  <ActionButton block tone={reason ? 'default' : 'primary'} reason={reason} onClick={() => take(product.id)}>
                    {reason ? 'Взять' : `Взять ${formatNumber(amount)} ₡`}
                  </ActionButton>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-content-muted">
            Деньги придут в кассу базы, платежи списываются оттуда же. Дни — настоящие, а не игровые. Пока долг не погашен, он
            вычитается из вклада, акций и фондов: вкладывать заёмное невыгодно.
            {incomeLoss.gt(0) && <span className="text-warning"> С этим кредитом дохода будет меньше на {formatNumber(incomeLoss)} ₡ в час.</span>}
          </p>
        </>
      )}

      <p className="text-xs text-content-muted">
        Рейтинг в банке{' '}
        <span className="font-mono font-semibold tabular-nums" style={{ color: getCreditScoreColor(category) }}>
          {creditScore}
        </span>{' '}
        из 850, {getCreditScoreCategoryName(category).toLowerCase()}
        {ratePercent !== 0 && <> · ставка {ratePercent > 0 ? 'выше' : 'ниже'} обычной на {Math.abs(ratePercent)} %</>}. Растёт с платежами
        вовремя.
      </p>

      {closed.length > 0 && (
        <Fold title="Закрытые кредиты" note={closed.length}>
          <ul className="space-y-1 text-xs">
            {closed.slice().reverse().map((loan) => (
              <li key={loan.id} className="flex items-baseline justify-between gap-2 text-content-muted">
                <span>
                  <span className="font-mono">#{loan.id.slice(-6)}</span> от {shortDate(loan.startDate)}
                </span>
                <span>
                  <span className="font-mono tabular-nums">{formatNumber(D(loan.principal))}</span> ₡ ·{' '}
                  {loan.status === 'paid' ? <span className="text-accent">выплачен</span> : <span className="text-danger">просрочен</span>}
                </span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}
