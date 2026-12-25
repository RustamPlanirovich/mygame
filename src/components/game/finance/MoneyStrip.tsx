/**
 * Полоса счетов — одна на все вкладки «Финансов» (bigplan 73): где лежат деньги и сколько всего.
 *
 * Раньше над вкладками стояли «Ликвидные активы» и «Сбережения», сейфа не было вовсе, а чтобы сложить свои деньги,
 * нужно было обойти четыре вкладки. Названное здесь нажимается: вклад, вложения и долг ведут на свои вкладки,
 * касса, счёт и сейф открывают перевод. Нажали на счёт или сейф — кладём В НЕГО из кассы: туда деньги и нужны, а
 * перевод ИЗ пустого сейфа приходилось переставлять руками (bigplan 77).
 */
import { memo } from 'react';
import type Decimal from 'break_eternity.js';
import { useAdvisorStore } from '../../../features/advisorStore';
import { useAnalyticsStore } from '../../../features/analyticsStore';
import { incomeSummary, useFinanceStore } from '../../../features/financeStore';
import { useMarketStore } from '../../../features/marketStore';
import { useUiStore } from '../../../features/uiStore';
import { D, formatNumber } from '../../../core/math/format';
import { MONEY_PLACE_LABEL, type MoneyPlace } from '../../../core/systems/moneyTransfer';
import { useSectionOpen } from '../../../hooks/useSectionOpen';
import { cashChange } from '../../../utils/analyticsHelpers';
import { outstandingDebt } from '../../../utils/loanCalculator';

function Cell({
  label,
  value,
  note,
  tone = 'text-content-primary',
  onClick,
  title,
}: {
  label: string;
  value: string;
  note?: string;
  tone?: string;
  onClick: () => void;
  title: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="hud-touch min-w-0 rounded border border-transparent px-1.5 py-1 text-left hover:border-edge-strong"
    >
      <span className="block truncate text-xs text-content-muted">{label} ▸</span>
      <span className={`block truncate font-mono text-sm font-semibold tabular-nums ${tone}`}>
        {value}
        {/* На телефоне — своей строкой: «+3.64…» не говорило ничего. */}
        {note && <span className="block text-xs font-normal text-accent sm:ml-1 sm:inline">{note}</span>}
      </span>
    </button>
  );
}

export const MoneyStrip = memo(MoneyStripImpl, (prev, next) => prev.cash.eq(next.cash) && prev.onTransfer === next.onTransfer);

function MoneyStripImpl({ cash, onTransfer }: { cash: Decimal; onTransfer: (from: MoneyPlace, to: MoneyPlace) => void }) {
  const account = useFinanceStore((s) => s.bank.balance);
  const savings = useFinanceStore((s) => s.bank.savingsBalance);
  const netWorth = useFinanceStore((s) => s.netWorth);
  const invested = useFinanceStore((s) => s.getTotalPortfolioValue().toString());
  const bankDebt = useFinanceStore((s) => outstandingDebt(s.loans).toString());
  const vaultKnown = useMarketStore((s) => s.vaultLoadedAt !== 0);
  const vaultFree = useMarketStore((s) => s.vaultCredits.available);
  const vaultLocked = useMarketStore((s) => s.vaultCredits.locked);
  const playerLoans = useAdvisorStore((s) => s.myLoansAsBorrower);
  const setFinanceTab = useUiStore((s) => s.setFinanceTab);
  const creditsHistory = useAnalyticsStore((s) => s.creditsHistory);
  const openAnalytics = useUiStore((s) => s.openAnalytics);
  const analyticsOpen = useSectionOpen('analytics');
  const change = analyticsOpen ? cashChange(creditsHistory, cash) : null;

  // Просроченный и не погашенный заём — тоже долг: в «Всего» он вычтен.
  const debt = playerLoans
    .filter((l) => l.status === 'active' || l.status === 'defaulted')
    .reduce((sum, l) => sum.add(l.remainingBalance), D(bankDebt));
  const perHour = incomeSummary().investmentsPerHour;
  const money = (value: Decimal | string) => formatNumber(D(value));
  const locked = D(vaultLocked);

  return (
    <div className="border-b border-edge px-1.5 py-1.5">
      {/* Пустых счетов не показываем: пять нулей из шести стояли на каждой вкладке (bigplan 77). Открыть их — «Перевести» и вкладки. */}
      {/* По верхнему краю: у «Вложено» на телефоне третья строка, и соседи сползали вниз. */}
      <div className="grid grid-cols-3 items-start gap-x-1">
        <Cell label={MONEY_PLACE_LABEL.cash} value={money(cash)} title="Перевести из кассы базы" onClick={() => onTransfer('cash', 'account')} />
        {D(account).gt(0) && (
          <Cell label={MONEY_PLACE_LABEL.account} value={money(account)} title="Положить на счёт в банке" onClick={() => onTransfer('cash', 'account')} />
        )}
        {D(savings).gt(0) && (
          <Cell label={MONEY_PLACE_LABEL.savings} value={money(savings)} title="Открыть вклад" onClick={() => setFinanceTab('savings')} />
        )}
        {vaultKnown && D(vaultFree).add(locked).gt(0) && (
          <Cell
            label={MONEY_PLACE_LABEL.vault}
            value={money(vaultFree)}
            title={locked.gt(0) ? `Свободно. Ещё ${money(locked)} ₡ держат ваши заявки и залоги` : 'Положить в сейф биржи'}
            onClick={() => onTransfer('cash', 'vault')}
          />
        )}
        {D(invested).gt(0) && (
          <Cell
            label="Вложено"
            value={money(invested)}
            note={perHour.gt(0) ? `+${money(perHour)}/ч` : undefined}
            title="Открыть вложения"
            onClick={() => setFinanceTab('invest')}
          />
        )}
        {debt.gt(0) && (
          <Cell label="Долг" value={money(debt)} tone="text-warning" title="Открыть займы" onClick={() => setFinanceTab('loans')} />
        )}
      </div>
      <div className="mt-1 flex items-center justify-between gap-2 px-1.5">
        <span className="min-w-0 truncate text-xs text-content-muted">
          Всего{' '}
          <span className={`font-mono text-sm font-semibold tabular-nums ${D(netWorth).lt(0) ? 'text-danger' : 'text-accent'}`}>
            {money(netWorth)} ₡
          </span>
        </span>
        {change && (
          <button
            type="button"
            className="hud-touch min-w-0 truncate text-xs text-content-muted hover:text-content-primary"
            title="Кредиты по времени — в «Аналитике»"
            onClick={() => openAnalytics('credits')}
          >
            касса за {change.period}{' '}
            <span className={`font-mono tabular-nums ${change.delta.lt(0) ? 'text-danger' : 'text-accent'}`}>
              {change.delta.gt(0) ? '+' : ''}
              {money(change.delta)} ₡
            </span>{' '}
            ▸
          </button>
        )}
        <button type="button" className="btn hud-touch shrink-0 text-xs" onClick={() => onTransfer('cash', 'account')}>
          Перевести
        </button>
      </div>
    </div>
  );
}
