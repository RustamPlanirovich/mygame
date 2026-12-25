/**
 * «Торговцы»: таблица игроков по торговле друг с другом. Вкладка звалась «Лидеры», и в «Гильдии» под этим именем
 * ждали рейтинг гильдий, а из чего складывается «объём», не говорилось (bigplan 77).
 */

import { useEffect, useState } from 'react';
import { useMarketStore } from '../../../features/marketStore';
import { formatVolume } from '../../../utils/marketApi';
import { plural } from '../../../core/i18n/plural';
import type { TraderBadge } from '../../../core/gameTypes.market';
import { getUserId } from '../../../utils/settingsApi';
import { Segmented } from '../../ui';
import { PlaceLink } from '../PlaceLink';

const BADGE_TITLE: Record<TraderBadge, string> = {
  newcomer: 'новичок',
  active_trader: 'активный трейдер',
  whale: 'кит',
  reliable: 'надёжный',
  guild_master: 'глава гильдии',
  market_maker: 'маркет-мейкер',
};

const SORT = [
  { id: 'volume' as const, label: 'По обороту' },
  { id: 'trades' as const, label: 'По числу сделок' },
];

export function TraderLeaderboard() {
  // Узкие селекторы вместо подписки на весь стор.
  const leaderboard = useMarketStore((s) => s.leaderboard);
  const leaderboardTotal = useMarketStore((s) => s.leaderboardTotal);
  const fetchLeaderboard = useMarketStore((s) => s.fetchLeaderboard);
  const isLoading = useMarketStore((s) => s.isLoading);

  const myId = getUserId();
  // Своего места в таблице не было видно: ни строки «вы», ни слова о том, почему вас в ней нет (bigplan 73).
  const place = leaderboard.findIndex((t) => t.playerId === myId);

  const [sortBy, setSortBy] = useState<'volume' | 'trades'>('volume');

  useEffect(() => {
    fetchLeaderboard(sortBy);
  }, [fetchLeaderboard, sortBy]);

  return (
    <div className="space-y-2">
      <p className="px-1 text-xs text-content-secondary">Кто больше наторговал с другими игроками на бирже.</p>
      <Segmented items={SORT} value={sortBy} onChange={setSortBy} label="Порядок" />

      {leaderboard.length === 0 && (
        <p className="px-1 text-xs text-content-muted">{isLoading ? 'Загрузка…' : 'Сделок пока не было.'}</p>
      )}

      {leaderboard.length > 0 && (
        <p className="px-1 text-xs text-content-secondary">
          {place >= 0 ? (
            <>
              Ваше место: <b className="text-content-primary">{place + 1}</b> из {leaderboardTotal}
            </>
          ) : leaderboardTotal > leaderboard.length ? (
            `Среди первых ${leaderboard.length} вас пока нет.`
          ) : (
            <>
              Вас здесь пока нет: место даёт первая сделка с другим игроком —{' '}
              <PlaceLink target={{ to: 'market', tab: 'global' }}>«Рынок», «Игроки»</PlaceLink>
            </>
          )}
        </p>
      )}

      <ol className="space-y-1.5">
        {leaderboard.map((trader, index) => (
          <li
            key={trader.playerId}
            className={`flex items-center gap-2 rounded-md border bg-surface-3 px-3 py-2 ${index === place ? 'border-accent/60' : 'border-edge'}`}
          >
            <span className={`w-6 shrink-0 text-sm font-semibold tabular-nums ${index < 3 ? 'text-warning' : 'text-content-muted'}`}>
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5 text-sm text-content-primary">
                <span className="truncate font-semibold">{trader.playerName}</span>
                {index === place && <span className="shrink-0 text-xs text-accent">вы</span>}
                {trader.guildId && <span className="shrink-0 text-xs text-content-muted">[{(trader as any).guildTag}]</span>}
              </div>
              {/* Словами: что значит кит или росток, знала только подсказка по наведению. */}
              {trader.badges.length > 0 && (
                <div className="text-xs text-content-muted">
                  {trader.badges.map((badge) => BADGE_TITLE[badge]).filter(Boolean).join(', ')}
                </div>
              )}
            </div>
            <div className="shrink-0 text-right tabular-nums">
              <div className="whitespace-nowrap text-sm font-semibold text-content-primary">{formatVolume(trader.totalVolume)} ₡</div>
              <div className="whitespace-nowrap text-xs text-content-muted">
                {trader.totalTrades} {plural(trader.totalTrades, 'сделка', 'сделки', 'сделок')}
              </div>
            </div>
          </li>
        ))}
      </ol>

      {leaderboardTotal > leaderboard.length && (
        <p className="px-1 text-xs text-content-muted">Показаны первые {leaderboard.length} из {leaderboardTotal}.</p>
      )}
    </div>
  );
}
