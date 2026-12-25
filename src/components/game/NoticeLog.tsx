/**
 * «Журнал» → «Сообщения» (bigplan 77): всё, что игра говорила плашками, и то, что случилось без игрока.
 *
 * Плашка живёт секунды, на телефоне она одна, а рядовых там нет вовсе — прочитать пропущенное было негде.
 */
import type { Notification } from '../../core/gameTypes';
import { clockText } from '../../core/i18n/saveTexts';
import type { GoalTarget } from '../../core/systems/goalLinks';
import { useGameStore } from '../../features/gameStore';
import { IconText } from '../ui/icons';
import { PlaceLink } from './PlaceLink';

const TITLE_COLOR: Record<Notification['type'], string> = {
  attack: 'text-danger',
  warning: 'text-warning',
  success: 'text-accent',
  info: 'text-info',
};

/** Куда ведёт сообщение: точное место, клетка или раздел — в этом порядке. */
const placeOf = (n: Notification): GoalTarget | null =>
  n.link ?? (n.tile ? { to: 'tile', key: n.tile } : n.section ? { to: 'section', section: n.section } : null);

export function NoticeLog() {
  const notices = useGameStore((s) => s.galaxies.notifications);
  const now = Date.now();
  if (notices.length === 0) return <p className="px-1 text-xs text-content-muted">Сообщений пока не было.</p>;
  return (
    <ul className="flex flex-col gap-1">
      {notices.map((n) => {
        const place = placeOf(n);
        const title = <IconText>{n.title}</IconText>;
        return (
          <li key={n.id} className="rounded-md border border-edge bg-surface-3 px-2 py-1.5">
            <div className="flex items-baseline gap-2">
              <span className={`min-w-0 text-xs font-semibold ${TITLE_COLOR[n.type]}`}>
                {place ? <PlaceLink target={place}>{title}</PlaceLink> : title}
              </span>
              <span className="ml-auto shrink-0 text-xs tabular-nums text-content-muted">{clockText(n.timestamp, now)}</span>
            </div>
            {n.message && (
              <p className="mt-0.5 text-sm leading-snug text-content-primary">
                <IconText>{n.message}</IconText>
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
