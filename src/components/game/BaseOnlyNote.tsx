/**
 * «ЭТО ПРО БАЗУ» (bigplan 77): разделы, которые считают только базу, открытые с платформы.
 *
 * Игрок смотрел в «Энергии», хватит ли платформе на турель, и видел +1.23K ⚡/с — а в шапке в ту же секунду +4.00:
 * числа были про разные места, и нигде об этом не говорилось.
 */
import { useGameStore } from '../../features/gameStore';
import { PlaceLink } from './PlaceLink';

export function BaseOnlyNote({ what }: { what: string }) {
  const name = useGameStore((s) => s.galaxies.platforms.find((p) => p.id === s.galaxies.activePlatformId)?.name);
  if (!name) return null;
  return (
    <p className="rounded border border-warning/40 bg-surface-1 px-3 py-2 text-xs leading-relaxed text-content-primary">
      Это про базу. {what} «{name}» — в <PlaceLink target={{ to: 'section', section: 'platforms' }}>её карточке</PlaceLink>
    </p>
  );
}
