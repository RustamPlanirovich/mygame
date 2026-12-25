/** «Займы» (bigplan 73): свои долги первыми, ниже — где занять и кому дать. */
import { memo } from 'react';
import type Decimal from 'break_eternity.js';
import { useUiStore, type LoansTabId } from '../../../features/uiStore';
import { usePlayerLoansRefresh } from '../../../hooks/usePlayerLoansRefresh';
import { Segmented, type TabItem } from '../../ui';
import { BankLoans } from './BankLoans';
import { MyDebts } from './MyDebts';
import { BorrowFromPlayers, LendToPlayers } from './PlayerLoans';
import type { TransferPreset } from './TransferModal';

const TABS: TabItem<LoansTabId>[] = [
  { id: 'bank', label: 'В банке' },
  { id: 'players', label: 'У игроков' },
  { id: 'lent', label: 'Я дал в долг' },
];

export const LoansTab = memo(LoansTabImpl, (prev, next) => prev.cash.eq(next.cash) && prev.onTransfer === next.onTransfer);

function LoansTabImpl({ cash, onTransfer }: { cash: Decimal; onTransfer: (preset: TransferPreset) => void }) {
  const tab = useUiStore((s) => s.loansTab);
  const setTab = useUiStore((s) => s.setLoansTab);
  usePlayerLoansRefresh();
  return (
    <div className="space-y-3">
      <MyDebts cash={cash} onTransfer={onTransfer} />
      <Segmented label="Чьи займы показать" className="flex w-full" items={TABS} value={tab} onChange={setTab} />
      {tab === 'bank' && <BankLoans />}
      {tab === 'players' && <BorrowFromPlayers onTransfer={onTransfer} />}
      {tab === 'lent' && <LendToPlayers onTransfer={onTransfer} />}
    </div>
  );
}
