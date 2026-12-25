/**
 * «В том числе гильдия +6%, ещё 23 ч ▸» — там, где стоит число, которое усиление подняло (bigplan 77). Включённое
 * усиление было видно только в самой «Гильдии»: выпуск вырос, а почему — не сказано нигде.
 */
import type { GuildBoostKind } from '../../core/gameTypes.market';
import { GUILD_BOOST_INFO, guildBoostStrength, guildBoostStrengthText, guildBoostUntil } from '../../core/systems/guildBoosts';
import { guildBoostsOf, useGameStore } from '../../features/gameStore';
import { formatTimeLeft } from '../../features/marketEscrow';
import { useMarketStore } from '../../features/marketStore';
import { useNowTicker } from '../../hooks/useNowTicker';
import { PlaceLink } from './PlaceLink';

export function GuildBoostLine({ kind, className = '' }: { kind: GuildBoostKind; className?: string }) {
  const now = useNowTicker(30_000);
  // Список усилений лежит вне стора и меняется вместе с гильдией — на неё и подписаны.
  useMarketStore((s) => s.myGuild);
  const boosts = guildBoostsOf(useGameStore.getState());
  const until = guildBoostUntil(boosts, kind, now);
  if (until === null) return null;
  const strength = GUILD_BOOST_INFO[kind].unit(guildBoostStrengthText(guildBoostStrength(boosts, kind, now)));
  return (
    <span className={`block ${className}`}>
      <PlaceLink target={{ to: 'guild', tab: 'mine' }}>
        в том числе гильдия {strength}, ещё {formatTimeLeft(until, now)}
      </PlaceLink>
    </span>
  );
}
