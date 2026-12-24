/**
 * «Финансы» (bigplan 73): одна полоса счетов, одно окно перевода и четыре вкладки.
 *
 * Было семь вкладок в два ряда под вторым заголовком и четырьмя плитками; «Банк» показывал деньги, которых не было в
 * плитках, а сейф биржи не упоминался вовсе. Главное действие вкладки теперь стоит первым под полосой.
 */
import { memo, useCallback, useEffect, useState } from 'react';
import type Decimal from 'break_eternity.js';
import { useAdvisorStore } from '../../../features/advisorStore';
import { useFinanceStore } from '../../../features/financeStore';
import { useMarketStore } from '../../../features/marketStore';
import { useUiStore, type FinanceTabId } from '../../../features/uiStore';
import type { MoneyPlace } from '../../../core/systems/moneyTransfer';
import { isOwedDefault } from '../../../utils/loanCalculator';
import { PanelBoundary, Tabs, type TabItem } from '../../ui';
import { AIAdvisor } from './AIAdvisor';
import { InvestTab } from './InvestTab';
import { LoansTab } from './LoansTab';
import { MoneyStrip } from './MoneyStrip';
import { SavingsTab } from './SavingsTab';
import { TransferModal, type TransferPreset } from './TransferModal';

interface FinancePanelProps {
  creditsBalance: Decimal;
  /** Больше не нужен: деньги двигает окно «Перевести». Остался, пока его передаёт SidePanel. */
  onTransfer?: unknown;
}

/*
 * memo по ЗНАЧЕНИЮ кассы: tick() создаёт новый Decimal каждый шаг, и по ссылке она «меняется» всегда. Вкладки
 * обёрнуты так же: пересчёт чистой стоимости будит панель, но не их.
 */
export const FinancePanel = memo(FinancePanelImpl, (prev, next) => prev.creditsBalance.eq(next.creditsBalance));

function FinancePanelImpl({ creditsBalance }: FinancePanelProps) {
  const tab = useUiStore((s) => s.financeTab);
  const setTab = useUiStore((s) => s.setFinanceTab);
  const [transfer, setTransfer] = useState<TransferPreset | null>(null);

  const stocksCount = useFinanceStore((s) => s.stocks.length);
  const initializeFinance = useFinanceStore((s) => s.initializeFinance);
  const recalculateNetWorth = useFinanceStore((s) => s.recalculateNetWorth);
  const bank = useFinanceStore((s) => s.bank);
  const loans = useFinanceStore((s) => s.loans);
  const positions = useFinanceStore((s) => s.positions);
  const fundInvestments = useFinanceStore((s) => s.fundInvestments);
  // Деньги вне партии — сейф биржи и займы между игроками — тоже часть «Всего».
  const vaultCredits = useMarketStore((s) => s.vaultCredits);
  const fetchVault = useMarketStore((s) => s.fetchVault);
  const borrowed = useAdvisorStore((s) => s.myLoansAsBorrower);
  const lent = useAdvisorStore((s) => s.myLoansAsLender);
  const fetchMyLoans = useAdvisorStore((s) => s.fetchMyP2PData);

  useEffect(() => {
    if (stocksCount === 0) initializeFinance();
  }, [stocksCount, initializeFinance]);

  useEffect(() => {
    void fetchMyLoans();
    void fetchVault();
  }, [fetchMyLoans, fetchVault]);

  useEffect(() => {
    recalculateNetWorth(creditsBalance);
  }, [creditsBalance, bank, positions, fundInvestments, loans, vaultCredits, borrowed, lent, recalculateNetWorth]);

  const openTransfer = useCallback((from: MoneyPlace, to: MoneyPlace) => setTransfer({ from, to }), []);

  const debts =
    loans.filter((l) => l.status === 'active' || isOwedDefault(l)).length +
    borrowed.filter((l) => l.status === 'active' || l.status === 'defaulted').length;
  const tabs: TabItem<FinanceTabId>[] = [
    { id: 'savings', label: 'Вклад' },
    { id: 'invest', label: 'Вложения' },
    { id: 'loans', label: 'Займы', badge: debts || undefined },
    { id: 'advisor', label: 'Советник' },
  ];

  return (
    <div className="flex min-h-full min-w-0 flex-col">
      <MoneyStrip cash={creditsBalance} onTransfer={openTransfer} />
      <div className="px-3 pt-1">
        <Tabs items={tabs} value={tab} onChange={setTab} />
      </div>
      <div className="min-w-0 p-3">
        {tab === 'savings' && <SavingsTab cash={creditsBalance} />}
        {tab === 'invest' && <InvestTab cash={creditsBalance} />}
        {tab === 'loans' && <LoansTab cash={creditsBalance} onTransfer={setTransfer} />}
        {/* Ответ модели непредсказуем: если проверка в advisorPayload.ts что-то пропустит, упадёт
            одна вкладка, а не вся игра (аудит 12.2026, п. 113). */}
        {tab === 'advisor' && (
          <PanelBoundary label="Советник">
            <AIAdvisor />
          </PanelBoundary>
        )}
      </div>
      {transfer && <TransferModal preset={transfer} onClose={() => setTransfer(null)} />}
    </div>
  );
}
