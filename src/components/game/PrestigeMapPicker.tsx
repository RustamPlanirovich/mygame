/**
 * ПЛАНЕТА СЛЕДУЮЩЕГО ЗАПУСКА (Scens/17, §4.7; Scens/16, §8).
 *
 * Смена карты стирала базу параллельно престижу: кнопка «Карты» в шапке была вторым сбросом
 * без сюжета и без QP. Теперь перелёт — часть перезапуска протокола: на экране престижа игрок
 * выбирает, где начнётся следующий забег. Отдельной кнопки больше нет.
 *
 * Выбор чужой планеты — возможность пятой главы («Границы карты — не границы»); до неё блока
 * нет вовсе, и протокол перезапускается там, где упал корабль. Какие карты открыты, решают их
 * требования по состоянию ЭТОГО забега — сброс технологий случится уже после выбора.
 */

import { Suspense, useMemo, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { getMapDefinition } from '../../core/constants/maps';
import type { MapId } from '../../core/gameTypes.maps';
import { GameIcon } from '../ui/icons';
import { WindowBoundary, lazyWithRetry } from '../ui';

const MapSelector = lazyWithRetry(() => import('./MapSelector').then((m) => ({ default: m.MapSelector })));

export function PrestigeMapPicker({
  value,
  onChange,
}: {
  value: MapId;
  onChange: (mapId: MapId) => void;
}) {
  const [open, setOpen] = useState(false);
  const technologies = useGameStore((s) => s.research.technologies);
  const ascensionCount = useGameStore((s) => s.ascension?.ascensionCount ?? 0);
  const stats = useGameStore((s) => s.stats);
  const currentMapId = useGameStore((s) => s.maps?.currentMapId ?? undefined);

  const unlockedTechnologies = useMemo(
    () =>
      new Set(
        Object.entries(technologies ?? {})
          .filter(([, isUnlocked]) => isUnlocked)
          .map(([id]) => id),
      ),
    [technologies],
  );

  const playtimeHours =
    ((stats?.totalPlayTime ?? 0) +
      (stats?.currentSessionStart ? Math.floor((Date.now() - stats.currentSessionStart) / 1000) : 0)) /
    3600;

  const target = getMapDefinition(value);

  return (
    <div className="mb-2 flex items-center gap-2 rounded border px-2 py-1.5" style={{ borderColor: 'var(--edge)' }}>
      <GameIcon icon="globe" size={14} className="shrink-0 text-info" />
      <div className="min-w-0 flex-1">
        <div className="text-[10px] text-content-faint">Планета следующего запуска</div>
        <div className="truncate text-[11px] text-content-primary">
          {target?.name ?? 'Место крушения'}
          {value === currentMapId && <span className="text-content-faint"> · та же, что сейчас</span>}
        </div>
      </div>
      <button type="button" className="btn btn-xs shrink-0" onClick={() => setOpen(true)}>
        Сменить
      </button>

      {open && (
        <WindowBoundary label="Выбор планеты" onClose={() => setOpen(false)}>
          <Suspense fallback={null}>
            <MapSelector
              title="Где перезапустить протокол"
              confirmLabel="Выбрать планету"
              unlockedTechnologies={unlockedTechnologies}
              ascensionLevel={ascensionCount}
              playtimeHours={playtimeHours}
              currentMapId={value}
              onSelectMap={(mapId) => {
                onChange(mapId as MapId);
                setOpen(false);
              }}
              onClose={() => setOpen(false)}
            />
          </Suspense>
        </WindowBoundary>
      )}
    </div>
  );
}
