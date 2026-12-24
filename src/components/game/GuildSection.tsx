/**
 * «ГИЛЬДИЯ» — СВОЙ РАЗДЕЛ (bigplan 73).
 *
 * Гильдия была восьмой вкладкой внутри «Рынок» → «Глобальная»: четыре нажатия, и четверо из десяти
 * искали её в «Чате» и «Профиле». Лидеры переехали вместе с ней: это место среди людей, а не торговля.
 */
import { useEffect } from 'react';
import { useMarketStore } from '../../features/marketStore';
import { useUiStore, type GuildTabId } from '../../features/uiStore';
import { Alert, Tabs } from '../ui';
import type { TabItem } from '../ui';
import { GuildPanel } from './market/GuildPanel';
import { TraderLeaderboard } from './market/TraderLeaderboard';

const TABS: TabItem<GuildTabId>[] = [
  { id: 'guild', label: 'Гильдия' },
  { id: 'leaders', label: 'Лидеры торговли' },
];

export function GuildSection() {
  const tab = useUiStore((s) => s.guildTab);
  const setTab = useUiStore((s) => s.setGuildTab);
  const error = useMarketStore((s) => s.error);
  const clearError = useMarketStore((s) => s.clearError);
  const fetchVault = useMarketStore((s) => s.fetchVault);

  // Взнос в казну идёт из сейфа биржи: без него форма не знала бы, хватает ли денег.
  useEffect(() => {
    void fetchVault();
  }, [fetchVault]);

  return (
    <div className="p-2">
      <Tabs items={TABS} value={tab} onChange={setTab} size="sm" className="mb-2" />
      {error && (
        <div className="mb-2">
          <Alert tone="danger" onDismiss={clearError}>
            {error}
          </Alert>
        </div>
      )}
      {tab === 'guild' ? <GuildPanel /> : <TraderLeaderboard />}
    </div>
  );
}
