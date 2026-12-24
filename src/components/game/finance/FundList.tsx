/**
 * Фонды (bigplan 73). Строка фонда — ставка и сколько в нём ваших денег; у открытого — вложить и забрать рядом.
 * Забирают сумму в ₡, а не паи, и приходит она сразу в кассу базы.
 */
import { useState } from 'react';
import type Decimal from 'break_eternity.js';
import { extraIncomePerHour, useFinanceStore } from '../../../features/financeStore';
import { withdrawFundToCash } from '../../../features/moneyTransfer';
import { getFundTypeName, getRiskLevelColor, getRiskLevelDescription } from '../../../core/gameTypes.finance';
import { FUND_DEFINITIONS } from '../../../core/constants/funds';
import { FUND_PRINCIPAL_CAP, INCOME_PAYOUT_MINUTES } from '../../../core/constants/financeParams';
import { purchasePower, topUpPlan, topUpText } from '../../../core/systems/bankTopUp';
import { fundHourlyRate } from '../../../core/systems/investmentIncome';
import { D, formatNumber } from '../../../core/math/format';
import { notify } from '../../../utils/notifications';
import { GameIcon, IconText } from '../../ui/icons';
import { MoneyForm } from './MoneyForm';

export function FundList({ cash }: { cash: Decimal }) {
  const investments = useFinanceStore((s) => s.fundInvestments);
  const stocks = useFinanceStore((s) => s.stocks);
  const account = useFinanceStore((s) => s.bank.balance);
  const pricesLive = useFinanceStore((s) => s.stockPricesLive);
  const investInFund = useFinanceStore((s) => s.investInFund);
  // Открыт фонд, где уже есть деньги, иначе первый — самый спокойный.
  const [openId, setOpenId] = useState(() => investments[0]?.fundId ?? FUND_DEFINITIONS[0].id);

  const power = purchasePower(D(account), cash);
  const waiting = pricesLive ? null : 'Ждём цены с сервера.';
  const minutes = INCOME_PAYOUT_MINUTES.get();

  return (
    <div className="space-y-2">
      {FUND_DEFINITIONS.map((fund) => {
        const investment = investments.find((i) => i.fundId === fund.id);
        const value = D(investment?.currentValue ?? 0);
        const profit = D(investment?.unrealizedPnL ?? 0);
        const open = openId === fund.id;
        const rate = fundHourlyRate(fund, stocks);
        return (
          <section key={fund.id} className={`rounded-md border ${open ? 'border-edge-strong' : 'border-edge'}`}>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpenId(open ? '' : fund.id)}
              className="hud-touch flex w-full items-center gap-2 px-2 py-1.5 text-left"
            >
              <span className="shrink-0 text-base text-content-secondary"><GameIcon icon={fund.emoji} /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-content-primary">{fund.name}</span>
                <span className="block truncate text-xs text-content-muted">
                  {getFundTypeName(fund.type)} ·{' '}
                  <span style={{ color: getRiskLevelColor(fund.riskLevel) }}>{getRiskLevelDescription(fund.riskLevel)}</span>
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-mono text-sm font-semibold tabular-nums text-accent">{(rate * 100).toFixed(2)} %/ч</span>
                {value.gt(0) && <span className="block font-mono text-xs tabular-nums text-content-secondary">у вас {formatNumber(value)} ₡</span>}
              </span>
            </button>

            {open && (
              <div className="space-y-2 border-t border-edge p-2">
                <p className="text-xs text-content-muted">
                  <IconText>{fund.description}</IconText> Обычно {(fund.hourlyIncome * 100).toFixed(1)} % в час.
                </p>
                {investment && (
                  <p className="text-xs text-content-muted">
                    {profit.lt(0) ? 'Убыток' : 'Прибыль'} на цене{' '}
                    <span className={`font-mono tabular-nums ${profit.lt(0) ? 'text-danger' : 'text-accent'}`}>{formatNumber(profit.abs())}</span> ₡ ·
                    выплачено <span className="font-mono tabular-nums text-accent">+{formatNumber(D(investment.incomeReceived ?? '0'))}</span> ₡
                  </p>
                )}
                <div className={`grid gap-2 ${investment ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <MoneyForm
                    title="Вложить"
                    have={<>счёт и касса: <span className="font-mono tabular-nums">{formatNumber(power)}</span> ₡</>}
                    max={power}
                    action="Вложить"
                    placeholder={`от ${formatNumber(fund.minInvestment)} ₡`}
                    refusal={(amount) =>
                      waiting ??
                      (power.lt(fund.minInvestment)
                        ? `Взнос — от ${formatNumber(fund.minInvestment)} ₡: не хватает ${formatNumber(D(fund.minInvestment).sub(power))} ₡.`
                        : amount.gt(0) && amount.lt(fund.minInvestment)
                          ? `Взнос — от ${formatNumber(fund.minInvestment)} ₡.`
                          : amount.gt(power)
                            ? `Можно до ${formatNumber(power)} ₡.`
                            : null)
                    }
                    note={(amount) => (
                      <>
                        {topUpText(topUpPlan(amount, D(account), cash))} За {minutes} мин ≈ +
                        {formatNumber(extraIncomePerHour({ kind: 'fund', id: fund.id }, amount).mul(minutes / 60))} ₡.
                      </>
                    )}
                    onSubmit={(amount) => {
                      const result = investInFund(fund.id, amount);
                      if (result.success) notify.success(`Вложено ${formatNumber(amount)} ₡ в фонд «${fund.name}»`);
                      else notify.error(result.error ?? 'Сделка не прошла');
                      return result.success;
                    }}
                  />
                  {investment && (
                    <MoneyForm
                      title="Забрать"
                      have={<>в фонде <span className="font-mono tabular-nums">{formatNumber(value)}</span> ₡</>}
                      max={value}
                      action="Забрать"
                      tone="default"
                      refusal={(amount) => waiting ?? (amount.gt(value) ? `Можно до ${formatNumber(value)} ₡.` : null)}
                      note={() => 'придёт в кассу базы'}
                      onSubmit={(amount) => {
                        const result = withdrawFundToCash(fund.id, amount);
                        if (!result.ok) {
                          notify.error(result.error);
                          return false;
                        }
                        const { received, profit: earned } = result;
                        const tail = earned.abs().lt(0.01) ? '' : `, ${earned.gt(0) ? 'прибыль' : 'убыток'} ${formatNumber(earned.abs())} ₡`;
                        notify.success(`Из фонда «${fund.name}» в кассу базы: ${formatNumber(received)} ₡${tail}`);
                        return true;
                      }}
                    />
                  )}
                </div>
              </div>
            )}
          </section>
        );
      })}
      <p className="text-xs text-content-muted">
        Доход — раз в {minutes} мин с первых {formatNumber(D(FUND_PRINCIPAL_CAP.get()))} ₡, один предел на все фонды. Бумаги
        фонда за сутки выросли — выплата больше, упали — меньше.
      </p>
    </div>
  );
}
