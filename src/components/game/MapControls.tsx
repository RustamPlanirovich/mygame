/**
 * КНОПКИ КАРТЫ ДЛЯ КАСАНИЯ (аудит 12.2026, п. 100 и 159).
 *
 * На компьютере к базе возвращает мини-карта, а здание «в руке» видно в открытом рядом каталоге.
 * На телефоне нет ни того, ни другого: карта уезжала пальцем без возврата, а после выбора здания
 * каталог закрывал всё поле. Теперь каталог сворачивается, и о здании в руке напоминает эта
 * плашка — она же единственное место, где выбор можно отменить, не открывая каталог.
 *
 * Отдельным компонентом, а не внутри FactoryGrid: подписка на раздел и на выбранное здание
 * перерисовывала бы вместе с двумя кнопками всю сцену.
 */

import { Home, X } from 'lucide-react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { useDevice } from '../../hooks/useDevice';
import { gameEvents, GAME_EVENTS } from '../../utils/gameEvents';

export function MapControls() {
  const { isDesktop } = useDevice();
  const panelOpen = useUiStore((s) => s.section !== null);
  const onPlatform = useGameStore((s) => Boolean(s.galaxies.activePlatformId));
  const armedName = useGameStore((s) => {
    const platformId = s.galaxies.activePlatformId;
    const grid = platformId ? s.galaxies.platforms.find((p) => p.id === platformId)?.grid : s.grid;
    const id = grid?.selectedBuildId;
    return id ? (s.buildings.find((b) => b.id === id)?.name ?? null) : null;
  });
  const selectBuild = useGameStore((s) => s.selectBuild);
  const setHighlightedBuilding = useGameStore((s) => s.setHighlightedBuilding);

  if (isDesktop) return null;

  // `bottom-28`: ниже на телефоне лежат нижняя панель и строка ИКАРа во всю ширину — под ней кнопок
  // не было бы видно, а касание доставалось бы ей.
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-28 z-20 flex items-end justify-end gap-2">
      {armedName && !panelOpen && (
        <div className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-md border border-accent/50 bg-surface-2/95 py-1 pl-3 pr-1 shadow-elev-3">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-content-primary">{armedName}</div>
            <div className="text-3xs text-content-muted">Коснитесь клетки, чтобы поставить</div>
          </div>
          <button
            type="button"
            aria-label="Не ставить"
            title="Не ставить"
            onClick={() => {
              selectBuild(null);
              setHighlightedBuilding(null);
            }}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded text-content-secondary hover:bg-white/[0.08]"
          >
            <X size={18} />
          </button>
        </div>
      )}
      <button
        type="button"
        aria-label={onPlatform ? 'К центру платформы' : 'К базе'}
        title={onPlatform ? 'К центру платформы' : 'К базе'}
        onClick={() => gameEvents.emit(GAME_EVENTS.GO_TO_BASE)}
        className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-edge bg-surface-2/95 text-info shadow-elev-3"
      >
        <Home size={19} />
      </button>
    </div>
  );
}
