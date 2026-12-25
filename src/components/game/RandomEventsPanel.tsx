import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { BASE_EVENT_INTERVAL_MAX, BASE_EVENT_INTERVAL_MIN } from '../../core/constants/randomEvents';
import { clockText } from '../../core/i18n/saveTexts';
import { IconText } from '../ui/icons';

const minutes = (ms: number) => Math.round(ms / 60_000);

/** Вкладка «События» в «Журнале»: что случилось с базой само. Выключатель — в «Настройках», его трогают раз за игру. */
export function RandomEventsPanel() {
  const history = useGameStore((s) => s.randomEvents.eventHistory);
  const enabled = useGameStore((s) => s.randomEvents.eventsEnabled);
  const open = useUiStore((s) => s.open);
  const now = Date.now();

  return (
    <div className="flex flex-col gap-1.5">
      {history.length === 0 && <p className="px-1 text-xs text-content-muted">Пока ничего не случилось.</p>}
      {/* Значок у события один — он уже стоит в самом названии. */}
      {history.map((event, index) => (
        <div key={`${event.timestamp}-${index}`} className="rounded-md border border-edge bg-surface-3 px-2 py-1.5">
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 text-sm text-content-primary">
              <IconText>{event.title}</IconText>
            </span>
            <span className="shrink-0 text-xs tabular-nums text-content-muted">{clockText(event.timestamp, now)}</span>
          </div>
          {event.details && <p className="mt-0.5 text-xs text-content-secondary">{event.details}</p>}
        </div>
      ))}
      <p className="px-1 text-xs text-content-muted">
        {enabled
          ? `Случайные события приходят раз в ${minutes(BASE_EVENT_INTERVAL_MIN)}–${minutes(BASE_EVENT_INTERVAL_MAX)} мин. `
          : 'Случайные события выключены. '}
        <button type="button" className="place-link" onClick={() => open('settings')}>
          Настроить ▸
        </button>
      </p>
    </div>
  );
}
