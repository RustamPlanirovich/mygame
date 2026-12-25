/**
 * Выход из «Творческого режима» на экране престижа (аудит 12.2026, п. 68).
 *
 * Песочница не приносит Quantum Points, а кнопка престижа при нуле закрыта: без своего выхода
 * оттуда нельзя было бы улететь. Прогноз QP и шаги главы здесь не показываются — им неоткуда взяться.
 */
import { useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { askConfirm } from '../../features/confirmStore';
import { sandboxExitSummaryNow } from '../../features/restartFacts';
import { restartRun } from '../../features/saveActions';
import { SANDBOX_RULES, isSandboxMap } from '../../core/constants/maps';
import { restartQuestion } from '../../core/systems/restartSummary';
import type { MapId } from '../../core/gameTypes.maps';
import { isSandboxGame } from '../../core/systems/runStart';
import { PlaceLink } from './PlaceLink';
import { PrestigeMapPicker } from './PrestigeMapPicker';

export function SandboxExit({ onExit }: { onExit: (mapId: MapId) => void }) {
  const performPrestige = useGameStore((s) => s.performPrestige);
  const ownGame = useGameStore(isSandboxGame);
  // По умолчанию — обычная планета: сюда приходят, чтобы уйти, а не чтобы начать песочницу заново.
  const [target, setTarget] = useState<MapId>('map_crash_site');
  const label = isSandboxMap(target) ? 'Начать песочницу заново' : 'Выйти из песочницы';

  const confirmExit = async () => {
    const agreed = await askConfirm({
      title: `${label}?`,
      ...restartQuestion(sandboxExitSummaryNow(target)),
      confirmText: label,
      type: 'alert',
    });
    if (!agreed) return;
    await restartRun(() => performPrestige(target));
    // Панель помнит планету прошлого выбора: без этого следующий престиж предложил бы песочницу снова.
    onExit(target);
  };

  return (
    <div className="mt-2 space-y-2 rounded border border-warning/40 p-3 text-[0.75rem]">
      <p className="text-warning">{SANDBOX_RULES}</p>
      {ownGame && (
        <p className="text-content-primary">
          Это отдельная игра. Прежняя партия ждёт вас:{' '}
          <PlaceLink target={{ to: 'window', window: 'saves' }}>«Сохранения»</PlaceLink>
        </p>
      )}
      <p className="text-content-secondary">
        Уйти можно в любой момент: шаги главы и Quantum Points для этого не нужны. Выберите, где начнётся новый забег.
      </p>
      <PrestigeMapPicker value={target} onChange={setTarget} />
      <button type="button" onClick={() => void confirmExit()} className="btn-danger btn-block hud-touch">
        {label}
      </button>
    </div>
  );
}
