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

/** `alone` — рядом нет числа, частью которого было бы усиление: «в том числе» повисло бы в воздухе. */
export function GuildBoostLine({ kind, alone = false, className = '' }: { kind: GuildBoostKind; alone?: boolean; className?: string }) {
  const now = useNowTicker(30_000);
  // Список усилений лежит вне стора и меняется вместе с гильдией — на неё и подписаны.
  useMarketStore((s) => s.myGuild);
  const boosts = guildBoostsOf(useGameStore.getState());
  const until = guildBoostUntil(boosts, kind, now);
  if (until === null) return null;
  const info = GUILD_BOOST_INFO[kind];
  const strength = guildBoostStrengthText(guildBoostStrength(boosts, kind, now));
  return (
    <span className={`block ${className}`}>
      <PlaceLink target={{ to: 'guild', tab: 'mine' }}>
        {alone ? `Гильдия: ${info.effect(strength)}` : `в том числе гильдия ${info.unit(strength)}`}, ещё {formatTimeLeft(until, now)}
      </PlaceLink>
    </span>
  );
}
