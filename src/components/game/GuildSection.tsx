/**
 * «ГИЛЬДИЯ» — СВОЙ РАЗДЕЛ (bigplan 73): «Моя · Найти · Лидеры».
 *
 * Гильдия была восьмой вкладкой внутри «Рынок» → «Глобальная»: четыре нажатия, и четверо из десяти
 * искали её в «Чате» и «Профиле». Лидеры переехали вместе с ней: это место среди людей, а не торговля.
 */
import { useEffect, useState } from 'react';
import { useMarketStore } from '../../features/marketStore';
import { useUiStore, type GuildTabId } from '../../features/uiStore';
import { Alert, SkeletonRows, Tabs } from '../ui';
import type { TabItem } from '../ui';
import { GuildFind } from './market/GuildFind';
import { GuildMine } from './market/GuildMine';
import { TraderLeaderboard } from './market/TraderLeaderboard';

const TABS: TabItem<GuildTabId>[] = [
  { id: 'mine', label: 'Моя' },
  { id: 'find', label: 'Найти' },
  { id: 'leaders', label: 'Лидеры' },
];

export function GuildSection() {
  const asked = useUiStore((s) => s.guildTab);
  const setTab = useUiStore((s) => s.setGuildTab);
  const myGuild = useMarketStore((s) => s.myGuild);
  const error = useMarketStore((s) => s.error);
  const clearError = useMarketStore((s) => s.clearError);
  const fetchVault = useMarketStore((s) => s.fetchVault);
  const fetchMyGuild = useMarketStore((s) => s.fetchMyGuild);
  /** Пока сервер не ответил, «гильдии нет» — ещё неправда: участник увидел бы чужие гильдии вместо своей. */
  const [known, setKnown] = useState(false);

  // Взнос в казну идёт из сейфа биржи: без него форма не знала бы, хватает ли денег.
  useEffect(() => {
    void fetchVault();
    void fetchMyGuild().then(() => setKnown(true));
  }, [fetchVault, fetchMyGuild]);

  // Без гильдии «Моя» пуста: сразу список, куда вступить.
  const tab: GuildTabId = asked === 'mine' && known && !myGuild ? 'find' : asked;

  return (
    <div className="p-3">
      <Tabs items={myGuild || !known ? TABS : TABS.slice(1)} value={tab} onChange={setTab} className="mb-3" />
      {error && (
        <div className="mb-3">
          <Alert tone="danger" onDismiss={clearError}>
            {error}
          </Alert>
        </div>
      )}
      {tab === 'leaders' ? (
        <TraderLeaderboard />
      ) : tab === 'find' ? (
        <GuildFind />
      ) : myGuild ? (
        <GuildMine guild={myGuild} />
      ) : (
        <SkeletonRows rows={4} />
      )}
    </div>
  );
}
