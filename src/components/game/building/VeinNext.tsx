/**
 * КУДА ПЕРЕСТАВИТЬ ДОБЫТЧИК С ВЫРАБОТАННОЙ ЖИЛЫ (bigplan 77): к ближайшей свободной, а если таких больше нет —
 * на рынок за тем же ресурсом. Разобрать игра предлагала, а есть ли куда ставить следующий, молчала.
 */
import type { DepositType } from '../../../core/gameTypes';
import { resourceLabel } from '../../../core/i18n/label';
import { findDepositSpot } from '../../../core/systems/depositSpot';
import { isTradeable } from '../../../core/systems/spotMarket';
import { useGameStore } from '../../../features/gameStore';
import { PlaceLink } from '../PlaceLink';

export function VeinNext({ deposit, buildingId }: { deposit: DepositType; buildingId: string }) {
  const found = useGameStore((s) => findDepositSpot(s.grid, deposit, s.buildings) !== null);
  if (found) return <PlaceLink target={{ to: 'deposit', deposit, buildingId }}>Ближайшая свободная жила</PlaceLink>;
  return (
    <>
      Свободных жил этого вида нет
      {isTradeable(deposit) && (
        <>
          {' · '}
          <PlaceLink target={{ to: 'market', tab: 'spot', good: deposit }}>купить: {resourceLabel(deposit)}</PlaceLink>
        </>
      )}
    </>
  );
}
