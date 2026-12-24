/**
 * Portfolio - Портфель инвестиций
 * Обзор акций и фондов игрока
 */

import { memo, useState } from 'react';
import { incomeSummary, useFinanceStore } from '../../../features/financeStore';
import { formatNumber, D } from '../../../core/math/format';
import { getFundTypeName, getRiskLevelDescription, getRiskLevelColor } from '../../../core/gameTypes.finance';
import { FUND_DEFINITIONS } from '../../../core/constants/funds';
import { FUND_PRINCIPAL_CAP, INCOME_PAYOUT_MINUTES } from '../../../core/constants/financeParams';
import { fundHourlyRate } from '../../../core/systems/investmentIncome';
import { Alert, EmptyState, Panel, Stat, Tabs, type TabItem } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';
import { notify } from '../../../utils/notifications';

type PortfolioTab = 'stocks' | 'funds';

// memo: родительская FinancePanel рендерится на каждый тик, пропсов у компонента нет.
export const Portfolio = memo(PortfolioImpl);

function PortfolioImpl() {
  const [activeTab, setActiveTab] = useState<PortfolioTab>('stocks');
  const [investAmount, setInvestAmount] = useState<Record<string, string>>({});
  const [withdrawShares, setWithdrawShares] = useState<Record<string, string>>({});

  // Точечные подписки вместо `useFinanceStore()`: раньше портфель перерисовывался
  // на любой set() стора, включая начисление процентов по вкладу и платежи по кредитам.
  const positions = useFinanceStore((s) => s.positions);
  const fundInvestments = useFinanceStore((s) => s.fundInvestments);
  const stocks = useFinanceStore((s) => s.stocks);
  const investInFund = useFinanceStore((s) => s.investInFund);
  const withdrawFromFund = useFinanceStore((s) => s.withdrawFromFund);
  const getTotalPortfolioValue = useFinanceStore((s) => s.getTotalPortfolioValue);
  const pricesLive = useFinanceStore((s) => s.stockPricesLive);
  const bankBalance = useFinanceStore((s) => s.bank.balance);

  // Подписка ради свежести сводки: начисление и долги меняются без смены портфеля.
  useFinanceStore((s) => s.incomeAccrual);
  useFinanceStore((s) => s.netWorth);
  const income = incomeSummary();

  const totalValue = getTotalPortfolioValue();

  // Расчёт общих показателей акций
  const stocksStats = positions.reduce((acc, pos) => {
    return {
      totalInvested: acc.totalInvested.add(D(pos.totalInvested)),
      currentValue: acc.currentValue.add(D(pos.currentValue)),
      unrealizedPnL: acc.unrealizedPnL.add(D(pos.unrealizedPnL)),
    };
  }, {
    totalInvested: D(0),
    currentValue: D(0),
    unrealizedPnL: D(0),
  });

  // Расчёт общих показателей фондов
  const fundsStats = fundInvestments.reduce((acc, inv) => {
    return {
      totalInvested: acc.totalInvested.add(D(inv.investedAmount)),
      currentValue: acc.currentValue.add(D(inv.currentValue)),
      unrealizedPnL: acc.unrealizedPnL.add(D(inv.unrealizedPnL)),
    };
  }, {
    totalInvested: D(0),
    currentValue: D(0),
    unrealizedPnL: D(0),
  });

  const handleInvest = (fundId: string) => {
    const amount = D(investAmount[fundId] || '0');
    if (amount.lte(0)) return;

    const fund = FUND_DEFINITIONS.find(f => f.id === fundId);
    const result = investInFund(fundId, amount);
    if (result.success) {
      setInvestAmount(prev => ({ ...prev, [fundId]: '' }));
      notify.success(`Вложено ${formatNumber(amount)} ₡ в фонд «${fund?.name}» — с банковского счёта.`);
    } else {
      notify.error(result.error ?? 'Сделка не прошла');
    }
  };

  const handleWithdraw = (fundId: string) => {
    const shares = D(withdrawShares[fundId] || '0');
    if (shares.lte(0)) return;

    const fund = FUND_DEFINITIONS.find(f => f.id === fundId);
    const investment = fundInvestments.find(i => i.fundId === fundId);

    const result = withdrawFromFund(fundId, shares);
    if (result.success) {
      setWithdrawShares(prev => ({ ...prev, [fundId]: '' }));
      // Показываем уведомление о зачислении на расчётный счёт
      const withdrawAmount = shares.mul(D(investment?.currentValue ?? 0).div(D(investment?.shares ?? 1)));
      const profitText = result.profit.gt(0)
        ? ` (прибыль: +${formatNumber(result.profit)} ₡)`
        : result.profit.lt(0)
          ? ` (убыток: ${formatNumber(result.profit)} ₡)`
          : '';
      // Дольше обычного: в сообщении — что делать дальше.
      notify.success(
        `Паи фонда «${fund?.name}» проданы: ${formatNumber(withdrawAmount)} ₡ на расчётном счёте${profitText}. В кредиты колонии их переводит вкладка «Банк» → «Вывести всё».`,
        8000,
      );
    } else {
      notify.error(result.error ?? 'Сделка не прошла');
    }
  };

  const combinedPnL = stocksStats.unrealizedPnL.add(fundsStats.unrealizedPnL);

  const tabs: TabItem<PortfolioTab>[] = [
    { id: 'stocks', label: '📈 Акции', badge: positions.length },
    { id: 'funds', label: '💼 Фонды', badge: fundInvestments.length },
  ];

  return (
    <div className="space-y-3">
      {/* Общая статистика */}
      <Panel title="📊 Общий портфель">
        <div className="grid grid-cols-2 gap-2">
          <div className="card">
            <Stat
              label="Инвестиции"
              value={formatNumber(stocksStats.totalInvested.add(fundsStats.totalInvested))}
              hint="₡"
              align="center"
            />
          </div>
          <div className="card">
            <Stat label="Стоимость" value={formatNumber(totalValue)} hint="₡" tone="info" align="center" />
          </div>
          <div className="card">
            <Stat
              label="Прибыль/убыток"
              value={`${combinedPnL.gt(0) ? '+' : ''}${formatNumber(combinedPnL)}`}
              hint="₡"
              tone={combinedPnL.gt(0) ? 'accent' : combinedPnL.lt(0) ? 'danger' : 'neutral'}
              align="center"
            />
          </div>
          <div className="card">
            <Stat
              label="Доход в час"
              value={`+${formatNumber(income.investmentsPerHour)}`}
              hint="₡"
              tone="accent"
              align="center"
            />
          </div>
        </div>

        {(positions.length > 0 || fundInvestments.length > 0) && (
          <div className="mt-2 text-xs text-slate-400">
            Накоплено <span className="font-mono tabular-nums text-emerald-400">{formatNumber(income.pending)}</span> ₡,
            выплата на расчётный счёт через{' '}
            <span className="font-mono tabular-nums">{income.minutesToPayout}</span> мин.
            {income.debtCostPerHour.gt(0) && (
              <span className="text-orange-400">
                {' '}Долги отнимают{' '}
                <span className="font-mono tabular-nums">{formatNumber(income.debtCostPerHour)}</span> ₡ дохода
                в час: доход идёт только со своих денег.
              </span>
            )}
          </div>
        )}

        {/* Распределение */}
        <div className="mt-3">
          <div className="stat-label mb-1">Распределение портфеля</div>
          {/* Дорожка .meter, но заполнение из ДВУХ сегментов — <Meter> рисует один. */}
          <div className="meter flex h-3">
            {stocksStats.currentValue.gt(0) && (
              <div
                className="bg-blue-500"
                style={{
                  width: `${stocksStats.currentValue.div(totalValue.eq(0) ? D(1) : totalValue).mul(100).toNumber()}%`,
                }}
              />
            )}
            {fundsStats.currentValue.gt(0) && (
              <div
                className="bg-purple-500"
                style={{
                  width: `${fundsStats.currentValue.div(totalValue.eq(0) ? D(1) : totalValue).mul(100).toNumber()}%`,
                }}
              />
            )}
          </div>
          <div className="flex justify-between text-2xs mt-1 font-mono tabular-nums">
            <span className="text-blue-400">
              Акции: {totalValue.eq(0) ? 0 : stocksStats.currentValue.div(totalValue).mul(100).toNumber().toFixed(1)}%
            </span>
            <span className="text-purple-400">
              Фонды: {totalValue.eq(0) ? 0 : fundsStats.currentValue.div(totalValue).mul(100).toNumber().toFixed(1)}%
            </span>
          </div>
        </div>
      </Panel>

      {/* Табы */}
      <div className="overflow-x-auto">
        <Tabs items={tabs} value={activeTab} onChange={setActiveTab} size="sm" scroll />
      </div>

      {/* Контент */}
      {activeTab === 'stocks' && (
        <div className="space-y-2">
          {positions.length === 0 ? (
            <EmptyState title="У вас пока нет акций" />
          ) : (
            positions.map(position => {
              const stock = stocks.find(s => s.id === position.stockId);
              if (!stock) return null;

              return (
                <div key={position.stockId} className="card">
                  <div className="flex justify-between items-start">
                    <div className="flex items-center gap-2">
                      <span className="text-xl"><GameIcon icon={stock.emoji} /></span>
                      <div>
                        <div className="font-mono font-bold text-sm">{stock.symbol}</div>
                        <div className="text-xs text-slate-400">{stock.name}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono font-bold text-sm tabular-nums">{formatNumber(D(position.currentValue))} ₡</div>
                      <div className={`font-mono text-xs tabular-nums ${
                        D(position.unrealizedPnL).gt(0) ? 'text-green-400' :
                        D(position.unrealizedPnL).lt(0) ? 'text-red-400' : ''
                      }`}>
                        {D(position.unrealizedPnL).gt(0) ? '+' : ''}
                        {formatNumber(D(position.unrealizedPnL))} ₡
                        ({position.unrealizedPnLPercent.toFixed(1)}%)
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1">
                    <Stat label="Акций" value={formatNumber(D(position.shares))} />
                    <Stat label="Ср. цена" value={formatNumber(D(position.avgBuyPrice))} />
                    <Stat label="Сейчас" value={formatNumber(D(stock.currentPrice))} />
                    <Stat
                      label="Див."
                      value={`+${formatNumber(D(position.dividendsReceived))}`}
                      tone="accent"
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {activeTab === 'funds' && (
        <div className="space-y-2">
          {!pricesLive && (
            <Alert tone="warning">Ждём цены с сервера: вложить и вывести пока нельзя</Alert>
          )}
          <p className="text-xs text-slate-400">
            Фонд платит доход раз в <span className="font-mono tabular-nums">{INCOME_PAYOUT_MINUTES.get()}</span> мин
            с первых <span className="font-mono tabular-nums">{formatNumber(D(FUND_PRINCIPAL_CAP.get()))}</span> ₡
            (один предел на все фонды). Бумаги фонда за сутки выросли — выплата больше, упали — меньше.
            Вкладывают со счёта в банке, сейчас на нём{' '}
            <span className="font-mono tabular-nums">{formatNumber(D(bankBalance))}</span> ₡.
          </p>
          {/* Доступные фонды */}
          {FUND_DEFINITIONS.map(fundDef => {
            const investment = fundInvestments.find(i => i.fundId === fundDef.id);
            const rateNow = fundHourlyRate(fundDef, stocks);

            return (
              <div key={fundDef.id} className="card">
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <div className="font-bold text-sm flex items-center gap-1">
                      <GameIcon icon={fundDef.emoji} /> {fundDef.name}
                    </div>
                    <div className="text-2xs text-slate-400">
                      {getFundTypeName(fundDef.type)} •
                      <span style={{ color: getRiskLevelColor(fundDef.riskLevel) }}>
                        {' '}{getRiskLevelDescription(fundDef.riskLevel)}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-emerald-400 font-bold text-sm tabular-nums">
                      {(rateNow * 100).toFixed(2)}% в час
                    </div>
                    <div className="text-2xs text-slate-400">
                      обычно <span className="font-mono tabular-nums">{(fundDef.hourlyIncome * 100).toFixed(1)}%</span>
                    </div>
                  </div>
                </div>

                <div className="text-xs text-slate-300 mb-2 line-clamp-2">
                  <IconText>{fundDef.description}</IconText>
                </div>

                {/* Ваша инвестиция */}
                {investment && (
                  <div className="card mb-2 grid grid-cols-2 gap-2">
                    <Stat label="Паёв:" value={formatNumber(D(investment.shares))} />
                    <Stat label="Стоимость:" value={`${formatNumber(D(investment.currentValue))} ₡`} />
                    <Stat
                      label="Прибыль/убыток:"
                      value={`${D(investment.unrealizedPnL).gt(0) ? '+' : ''}${formatNumber(D(investment.unrealizedPnL))} ₡`}
                      tone={
                        D(investment.unrealizedPnL).gt(0)
                          ? 'accent'
                          : D(investment.unrealizedPnL).lt(0)
                            ? 'danger'
                            : 'neutral'
                      }
                    />
                    <Stat
                      label="Выплачено:"
                      value={`+${formatNumber(D(investment.incomeReceived ?? '0'))} ₡`}
                      tone="accent"
                    />
                  </div>
                )}

                {/* Действия - вертикально */}
                <div className="space-y-2">
                  <div className="flex gap-1">
                    <input
                      type="number"
                      value={investAmount[fundDef.id] || ''}
                      onChange={(e) => setInvestAmount(prev => ({ ...prev, [fundDef.id]: e.target.value }))}
                      placeholder={`Мин: ${fundDef.minInvestment} ₡`}
                      className="flex-1 px-2 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleInvest(fundDef.id)}
                      disabled={!pricesLive || !investAmount[fundDef.id] || D(investAmount[fundDef.id]).lt(fundDef.minInvestment)}
                      className="btn-primary btn-xs whitespace-nowrap"
                    >
                      Вложить
                    </button>
                  </div>

                  {investment && (
                    <div className="flex gap-1">
                      <input
                        type="number"
                        value={withdrawShares[fundDef.id] || ''}
                        onChange={(e) => setWithdrawShares(prev => ({ ...prev, [fundDef.id]: e.target.value }))}
                        placeholder="Паёв"
                        className="flex-1 px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleWithdraw(fundDef.id)}
                        disabled={!pricesLive || !withdrawShares[fundDef.id] || D(withdrawShares[fundDef.id]).lte(0)}
                        className="btn btn-xs whitespace-nowrap"
                      >
                        Вывести
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
