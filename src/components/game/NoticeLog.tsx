/**
 * «Журнал» → «Сообщения» (bigplan 77): всё, что игра говорила плашками, и то, что случилось без игрока.
 *
 * Плашка живёт секунды, на телефоне она одна, а рядовых там нет вовсе — прочитать пропущенное было негде. Случайные
 * события — здесь же: отдельной вкладкой они повторяли список и всё равно не отвечали, что случилось.
 */
import { useEffect, useMemo, useState } from 'react';
import { BASE_EVENT_INTERVAL_MAX, BASE_EVENT_INTERVAL_MIN } from '../../core/constants/randomEvents';
import type { Notification } from '../../core/gameTypes';
import { clockText } from '../../core/i18n/saveTexts';
import {
  foldNotices,
  isMissed,
  noticeMatches,
  noticePlace,
  olderEvents,
  type NoticeFilter,
  type NoticeRow,
} from '../../core/systems/noticeLog';
import { useGameStore } from '../../features/gameStore';
import { markNoticesRead } from '../../features/noticeJournal';
import { Segmented } from '../ui';
import { IconText } from '../ui/icons';
import { PlaceLink } from './PlaceLink';

const TITLE_COLOR: Record<Notification['type'], string> = {
  attack: 'text-danger',
  warning: 'text-warning',
  success: 'text-accent',
  info: 'text-info',
};

const FILTERS: readonly { id: NoticeFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'alarm', label: 'Тревоги' },
  { id: 'event', label: 'События' },
  { id: 'players', label: 'Игроки' },
];

const EMPTY: Record<NoticeFilter, string> = {
  all: 'Сообщений пока не было. Всё, что игра скажет плашкой, останется здесь.',
  alarm: 'Тревог пока не было: ни атак, ни нехваток.',
  event: 'Случайных событий пока не было.',
  players: 'Здесь будут сделки на бирже, займы и новости гильдии.',
};

const minutes = (ms: number) => Math.round(ms / 60_000);

export function NoticeLog() {
  const notices = useGameStore((s) => s.galaxies.notifications);
  const eventHistory = useGameStore((s) => s.randomEvents.eventHistory);
  const [filter, setFilter] = useState<NoticeFilter>('all');
  // Пропущенное: подсвечено, пока журнал открыт, хотя прочитанным становится сразу.
  const [missed, setMissed] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (!notices.some((n) => !n.read)) return;
    const fresh = notices.filter(isMissed).map((n) => n.id);
    if (fresh.length > 0) setMissed((prev) => new Set([...prev, ...fresh]));
    markNoticesRead(null);
  }, [notices]);

  const rows = useMemo(
    () => foldNotices([...notices, ...olderEvents(notices, eventHistory)].filter((n) => noticeMatches(n, filter))),
    [notices, eventHistory, filter],
  );
  const now = Date.now();

  return (
    <div className="flex flex-col gap-2">
      <Segmented items={FILTERS} value={filter} onChange={setFilter} label="Какие сообщения показать" />
      {rows.length === 0 && <p className="px-1 text-xs text-content-muted">{EMPTY[filter]}</p>}
      <ul className="flex flex-col gap-1">
        {rows.map((row) => (
          // Ключ — самая старая из свёрнутых: новая волна встаёт первой, и раскрытая строка иначе закрывалась бы.
          <NoticeItem key={(row.rest.at(-1) ?? row.head).id} row={row} now={now} missed={missed} />
        ))}
      </ul>
      {(filter === 'all' || filter === 'event') && <EventsNote />}
    </div>
  );
}

function NoticeItem({ row: { head, rest }, now, missed }: { row: NoticeRow; now: number; missed: ReadonlySet<string> }) {
  const [open, setOpen] = useState(false);
  const place = noticePlace(head);
  const fresh = missed.has(head.id) || rest.some((n) => missed.has(n.id));
  const title = <IconText>{head.title}</IconText>;
  return (
    <li className={`rounded-md border bg-surface-3 px-2 py-1.5 ${fresh ? 'border-accent' : 'border-edge'}`}>
      <div className="flex items-baseline gap-2">
        <span className={`min-w-0 text-xs font-semibold ${TITLE_COLOR[head.type]}`}>
          {place ? <PlaceLink target={place}>{title}</PlaceLink> : title}
        </span>
        {rest.length > 0 && (
          <button type="button" className="btn-xs hud-touch shrink-0 text-xs text-info" aria-expanded={open} onClick={() => setOpen(!open)}>
            ×{rest.length + 1} {open ? '▴' : '▾'}
          </button>
        )}
        <span className="ml-auto shrink-0 text-xs tabular-nums text-content-muted">
          {fresh && <span className="mr-1 text-accent">новое</span>}
          {clockText(head.timestamp, now)}
        </span>
      </div>
      {head.message && (
        <p className="mt-0.5 text-sm leading-snug text-content-primary">
          <IconText>{head.message}</IconText>
        </p>
      )}
      {open && (
        <ul className="mt-1 flex flex-col gap-1 border-t border-edge pt-1">
          {rest.map((n) => (
            <li key={n.id} className="flex items-baseline gap-2 text-xs text-content-secondary">
              <span className="min-w-0 flex-1">
                <IconText>{n.message || n.title}</IconText>
              </span>
              <span className="shrink-0 tabular-nums text-content-muted">{clockText(n.timestamp, now)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Как часто приходят события. Выключатель — в «Настройках»: его трогают раз за игру. */
function EventsNote() {
  const enabled = useGameStore((s) => s.randomEvents.eventsEnabled);
  return (
    <p className="px-1 text-xs text-content-muted">
      {enabled
        ? `Случайные события приходят раз в ${minutes(BASE_EVENT_INTERVAL_MIN)}–${minutes(BASE_EVENT_INTERVAL_MAX)} мин. `
        : 'Случайные события выключены. '}
      <PlaceLink target={{ to: 'section', section: 'settings' }}>Настроить</PlaceLink>
    </p>
  );
}
