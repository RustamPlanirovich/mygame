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

import { Suspense, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { getMapDefinition, type MapUnlockProgress } from '../../core/constants/maps';
import { mapUnlockProgressOf } from '../../core/systems/mapRun';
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
  // Прогресс — на момент открытия окна; `null` — окно закрыто. Своя сборка его из стора здесь не знала о
  // планетах, где игрок уже был, и писала «Карта заблокирована» там, куда стор пускал (bigplan 73).
  const [progress, setProgress] = useState<MapUnlockProgress | null>(null);
  const currentMapId = useGameStore((s) => s.maps?.currentMapId ?? undefined);
  const close = () => setProgress(null);

  const target = getMapDefinition(value);

  return (
    <div className="mb-2 flex items-center gap-2 rounded border border-edge px-3 py-2 text-[0.75rem]">
      <GameIcon icon="globe" size={16} className="shrink-0 text-info" />
      <div className="min-w-0 flex-1">
        <div className="text-content-muted">Планета следующего запуска</div>
        <div className="text-sm text-content-primary">
          {target?.name ?? 'Место крушения'}
          {value === currentMapId && <span className="text-[0.75rem] text-content-muted"> · та же, что сейчас</span>}
        </div>
      </div>
      <button
        type="button"
        className="btn hud-touch shrink-0 text-[0.75rem]"
        onClick={() => setProgress(mapUnlockProgressOf(useGameStore.getState()))}
      >
        Сменить
      </button>

      {progress && (
        <WindowBoundary label="Выбор планеты" onClose={close}>
          <Suspense fallback={null}>
            <MapSelector
              progress={progress}
              value={value}
              currentMapId={currentMapId}
              onSelectMap={(mapId) => {
                onChange(mapId as MapId);
                close();
              }}
              onClose={close}
            />
          </Suspense>
        </WindowBoundary>
      )}
    </div>
  );
}
