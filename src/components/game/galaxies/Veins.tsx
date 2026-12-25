/** Жилы галактики: сначала те, которых нет на планете игрока (bigplan 77). */
import { getMapDefinition } from '../../../core/constants/maps';
import type { Galaxy } from '../../../core/gameTypes';
import { veinLines } from '../../../core/systems/galaxyTexts';
import { useGameStore } from '../../../features/gameStore';

export function Veins({ galaxy }: { galaxy: Galaxy }) {
  const planet = useGameStore((s) => getMapDefinition(s.maps.currentMapId ?? '')?.availableDeposits);
  return (
    <>
      {veinLines(galaxy, planet).map(({ text, fresh }) => (
        <p key={text} className={fresh ? 'text-accent' : 'text-content-muted'}>
          {text}
        </p>
      ))}
    </>
  );
}
