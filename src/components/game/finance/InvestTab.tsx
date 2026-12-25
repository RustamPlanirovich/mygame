/**
 * «Вложения» (bigplan 73): фонды и акции на одной вкладке, открыты фонды.
 *
 * Фонды и акции были двумя вкладками, а «Общий портфель» стоял внутри «Фондов» и открывался на акциях, которых ещё
 * нет: до первого вложения было девять нажатий. Общее здесь — одна строка о накопленном, дальше сразу дело.
 */
import { memo } from 'react';
import type Decimal from 'break_eternity.js';
import { incomeRoom, incomeSummary, useFinanceStore } from '../../../features/financeStore';
import { useUiStore, type InvestTabId } from '../../../features/uiStore';
import { INCOME_PAYOUT_MINUTES } from '../../../core/constants/financeParams';
import { D, formatNumber } from '../../../core/math/format';
import { usedText } from '../../../core/systems/incomeCap';
import { OFFLINE_MAX_SECONDS } from '../../../core/systems/offlineProgress';
import { Alert, Segmented, type TabItem } from '../../ui';
import { FundList } from './FundList';
import { StockMarket } from './StockMarket';

export const InvestTab = memo(InvestTabImpl, (prev, next) => prev.cash.eq(next.cash));

const sumOf = (values: readonly string[]) => values.reduce((sum, value) => sum.add(value), D(0));

function InvestTabImpl({ cash }: { cash: Decimal }) {
  const tab = useUiStore((s) => s.investTab);
  const setTab = useUiStore((s) => s.setInvestTab);
  const positions = useFinanceStore((s) => s.positions);
  const funds = useFinanceStore((s) => s.fundInvestments);
  const pricesLive = useFinanceStore((s) => s.stockPricesLive);
  // Подписки ради свежести сводки: начисление и долги меняются без смены портфеля.
  useFinanceStore((s) => s.incomeAccrual);
  useFinanceStore((s) => s.netWorth);
  const income = incomeSummary();
  const room = incomeRoom(tab === 'stocks' ? 'stock' : 'fund');
  const hasAny = positions.length > 0 || funds.length > 0;
  const profit = sumOf([...positions, ...funds].map((item) => item.unrealizedPnL));

  const tabs: TabItem<InvestTabId>[] = [
    { id: 'funds', label: 'Фонды', badge: funds.length || undefined },
    { id: 'stocks', label: 'Акции', badge: positions.length || undefined },
  ];

  return (
    <div className="space-y-3">
      {hasAny ? (
        <p className="text-xs text-content-muted">
          Накоплено <span className="font-mono tabular-nums text-accent">{formatNumber(income.pending)}</span> ₡ · выплата
          через <span className="font-mono tabular-nums">{income.minutesToPayout}</span> мин ·{' '}
          {profit.lt(0) ? 'убыток' : 'прибыль'}{' '}
          <span className={`font-mono tabular-nums ${profit.lt(0) ? 'text-danger' : 'text-accent'}`}>{formatNumber(profit.abs())}</span> ₡
        </p>
      ) : (
        <p className="text-xs text-content-muted">
          Фонд — самое простое: вложили, и доход сам приходит на счёт. Акции дают больше выбора, но цена скачет.
        </p>
      )}
      {income.debtCostPerHour.gt(0) && (
        <Alert tone="warning">Долги отнимают {formatNumber(income.debtCostPerHour)} ₡ дохода в час: он идёт только со своих денег.</Alert>
      )}
      {!pricesLive && <Alert tone="warning">Ждём цены с сервера: купить и продать пока нельзя.</Alert>}
      <Segmented label="Во что вложить" className="flex w-full" items={tabs} value={tab} onChange={setTab} />
      {/* Предел стоял последней строкой под пятью фондами, а о ночи не говорилось вовсе (bigplan 77). */}
      <p className="text-xs text-content-secondary">
        Доход — с первых {formatNumber(room.cap)} ₡{tab === 'stocks' ? ' акций' : ' на все фонды'} · {usedText(room)}. Пока игра
        закрыта — не больше чем за {INCOME_PAYOUT_MINUTES.get()} мин, у вклада — за {Math.floor(OFFLINE_MAX_SECONDS / 3600)} ч.
      </p>
      {tab === 'stocks' ? <StockMarket cash={cash} /> : <FundList cash={cash} />}
    </div>
  );
}
