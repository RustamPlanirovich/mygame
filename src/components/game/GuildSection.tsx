/**
 * «ГИЛЬДИЯ» — СВОЙ РАЗДЕЛ (bigplan 73): «Моя · Найти · Торговцы».
 *
 * Гильдия была восьмой вкладкой внутри «Рынок» → «Глобальная»: четыре нажатия, и четверо из десяти
 * искали её в «Чате» и «Профиле». «Торговцы» переехали вместе с ней: это место среди людей, а не торговля; названы они были
 * «Лидерами», и там искали рейтинг гильдий (bigplan 77).
 */
import { useEffect, useRef, useState } from 'react';
import { missedLinked } from '../../core/systems/noticeLog';
import { useGameStore } from '../../features/gameStore';
import { useMarketStore } from '../../features/marketStore';
import { markNoticesRead } from '../../features/noticeJournal';
import { useUiStore, type GuildTabId } from '../../features/uiStore';
import { Alert, SkeletonRows, Tabs } from '../ui';
import type { TabItem } from '../ui';
import { GuildFind } from './market/GuildFind';
import { GuildMine } from './market/GuildMine';
import { TraderLeaderboard } from './market/TraderLeaderboard';

const TABS: TabItem<GuildTabId>[] = [
  { id: 'mine', label: 'Моя' },
  { id: 'find', label: 'Найти' },
  { id: 'leaders', label: 'Торговцы' },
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

  // Пришли по значку на «Гильдии» — новости о ней прочитаны. Пришедшую при открытом разделе покажет плашка.
  useEffect(() => markNoticesRead(new Set(missedLinked(useGameStore.getState().galaxies.notifications, 'guild'))), []);

  // «Найти» не запоминаем: участник, заглянувший туда однажды, снова попадал бы к чужим гильдиям вместо своей.
  useEffect(
    () => () => {
      if (useUiStore.getState().guildTab === 'find') setTab('mine');
    },
    [setTab],
  );

  // Без гильдии «Моя» пуста: сразу список, куда вступить.
  const tab: GuildTabId = asked === 'mine' && known && !myGuild ? 'find' : asked;

  // Создали гильдию внизу «Найти» — «Моя» открывалась с середины: прокрутка оставалась от прежней вкладки.
  const topRef = useRef<HTMLDivElement>(null);
  const shownTab = useRef(tab);
  useEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    topRef.current?.scrollIntoView({ block: 'start' });
  }, [tab]);

  return (
    <div ref={topRef} className="p-3">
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
