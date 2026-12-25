/**
 * «Вклад» (bigplan 73): внести и забрать — рядом и без прокрутки, остальное свёрнуто.
 *
 * Раньше форма взноса стояла четвёртым блоком, под двумя панелями перевода на «расчётный счёт», которые для вклада
 * не нужны. Сюда же переехал «Обзор»: из чего складывается «Всего» и как оно менялось.
 */
import { memo } from 'react';
import type Decimal from 'break_eternity.js';
import { bankMoneyFacts, extraIncomePerHour, incomeRoom, incomeSummary, useFinanceStore } from '../../../features/financeStore';
import { FINANCE_CONFIG } from '../../../core/gameTypes.finance';
import { D, formatNumber } from '../../../core/math/format';
import { idleMoneyText, upToCap, usedText } from '../../../core/systems/incomeCap';
import { transferLimit, transferRefusal } from '../../../core/systems/moneyTransfer';
import { OFFLINE_MAX_SECONDS } from '../../../core/systems/offlineProgress';
import { notify } from '../../../utils/notifications';
import { Alert, Fold } from '../../ui';
import { MoneyForm } from './MoneyForm';
import { NetWorthTracker } from './NetWorthTracker';

/** «0.050» → «0.05», «14.0» → «14». Нули режем только после точки: иначе «100» стало бы «1». */
const trimZeros = (value: number, decimals: number) => {
  const text = value.toFixed(decimals);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
};

const PERIODS_PER_HOUR = 3_600_000 / FINANCE_CONFIG.INTEREST_INTERVAL_MS;
const PERIOD_MINUTES = FINANCE_CONFIG.INTEREST_INTERVAL_MS / 60_000;

// memo по значению кассы: тик создаёт новый Decimal, даже когда сумма та же.
export const SavingsTab = memo(SavingsTabImpl, (prev, next) => prev.cash.eq(next.cash));

function SavingsTabImpl({ cash }: { cash: Decimal }) {
  const bank = useFinanceStore((s) => s.bank);
  const loans = useFinanceStore((s) => s.loans);
  const transferMoney = useFinanceStore((s) => s.transferMoney);

  const facts = { ...bankMoneyFacts({ bank, loans }), cash };
  const { vaultPerHour, debtCostPerHour } = incomeSummary();
  const room = incomeRoom('vault');
  const extra = (amount: Decimal) => extraIncomePerHour({ kind: 'vault' }, amount);
  const cashMax = transferLimit('cash', 'savings', facts).max;
  const cap = D(FINANCE_CONFIG.SAVINGS_INTEREST_PRINCIPAL_CAP);
  const overCap = facts.savings.gt(cap);

  const move = (from: 'cash' | 'savings', to: 'cash' | 'savings') => (amount: Decimal) => {
    const result = transferMoney(from, to, amount);
    if (!result.success) notify.error(result.error ?? 'Перевод не прошёл');
    else notify.success(to === 'savings' ? `На вклад внесено ${formatNumber(amount)} ₡` : `С вклада в кассу базы: ${formatNumber(amount)} ₡`);
    return result.success;
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-content-secondary">
        <span className="font-mono font-semibold tabular-nums text-accent">
          {trimZeros(bank.interestRate * PERIODS_PER_HOUR * 100, 2)} % в час
        </span>
{' '}с первых {formatNumber(cap)} ₡ · {usedText(room)}
        {vaultPerHour.gt(0) && (
          <>
            {' '}— сейчас <span className="font-mono tabular-nums">+{formatNumber(vaultPerHour)}</span> ₡/ч
          </>
        )}
      </p>

      <div className="grid grid-cols-2 gap-2">
        <MoneyForm
          title="Внести"
          have={<>в кассе <span className="font-mono tabular-nums">{formatNumber(cash)}</span> ₡</>}
          max={cashMax}
          upTo={upToCap(room, cashMax)}
          action="Внести"
          refusal={(amount) => transferRefusal('cash', 'savings', amount, facts)}
          idle={(amount) => extra(amount).lte(0)}
          note={(amount) => {
            const perHour = extra(amount);
            return (
              <>
                {perHour.gt(0) && `Принесёт ещё +${formatNumber(perHour)} ₡/ч. `}
                {idleMoneyText(amount, perHour, room)}
              </>
            );
          }}
          onSubmit={move('cash', 'savings')}
        />
        <MoneyForm
          title="Забрать"
          have={<>на вкладе <span className="font-mono tabular-nums">{formatNumber(facts.savings)}</span> ₡</>}
          max={transferLimit('savings', 'cash', facts).max}
          action="Забрать"
          tone="default"
          refusal={(amount) => transferRefusal('savings', 'cash', amount, facts)}
          note={() => 'придёт в кассу базы'}
          onSubmit={move('savings', 'cash')}
        />
      </div>

      {facts.pledged.gt(0) && (
        <p className="text-xs text-content-muted">
          В залоге по кредиту {formatNumber(facts.pledged)} ₡: снять их можно, когда погасите кредит.
        </p>
      )}
      {debtCostPerHour.gt(0) && (
        <Alert tone="warning">
          Долги вычитаются из вложенного и отнимают {formatNumber(debtCostPerHour)} ₡ в час. Вернёте долг — доход вернётся.
        </Alert>
      )}

      <p className="text-xs text-content-muted">
        Заработано за всё время{' '}
        <span className="font-mono tabular-nums text-accent">+{formatNumber(D(bank.stats.totalInterestEarned))}</span> ₡ · внесено{' '}
        <span className="font-mono tabular-nums">{formatNumber(D(bank.stats.totalDeposited))}</span> · снято{' '}
        <span className="font-mono tabular-nums">{formatNumber(D(bank.stats.totalWithdrawn))}</span>
      </p>

      <Fold title="Как считаются проценты">
        <ul className="list-inside list-disc space-y-1 text-xs text-content-muted">
          <li>Начисляются каждые {PERIOD_MINUTES} мин, новый взнос — со следующего начисления.</li>
          <li>
            Проценты идут с первых {formatNumber(cap)} ₡ вклада
            {overCap ? ': ваш уже выше, излишек просто хранится.' : ', сверх этого деньги просто хранятся.'}
          </li>
          <li>За время отсутствия — не больше чем за {Math.floor(OFFLINE_MAX_SECONDS / 3600)} ч, как у офлайн-добычи.</li>
          <li>Взятое в долг доход не приносит: долги банку и игрокам вычитаются из вклада, акций и фондов.</li>
          <li>Забрать можно в любой момент без штрафа — всё, кроме залога по кредиту.</li>
        </ul>
      </Fold>
      <Fold title="История и из чего складывается «Всего»">
        <NetWorthTracker />
      </Fold>
    </div>
  );
}
