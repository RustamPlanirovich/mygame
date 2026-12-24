/**
 * Выход из «Творческого режима» на экране престижа (аудит 12.2026, п. 68).
 *
 * Песочница не приносит Quantum Points, а кнопка престижа при нуле закрыта: без своего выхода
 * оттуда нельзя было бы улететь. Прогноз QP и шаги главы здесь не показываются — им неоткуда взяться.
 */
import { useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { askConfirm } from '../../features/confirmStore';
import { bankFacts } from '../../features/financeStore';
import { SANDBOX_RULES, isSandboxMap } from '../../core/constants/maps';
import { sandboxExitMessage } from '../../core/systems/confirmTexts';
import { runLossLines } from '../../core/systems/runLoss';
import type { MapId } from '../../core/gameTypes.maps';
import { PrestigeMapPicker } from './PrestigeMapPicker';

export function SandboxExit({ onExit }: { onExit: (mapId: MapId) => void }) {
  const performPrestige = useGameStore((s) => s.performPrestige);
  // По умолчанию — обычная планета: сюда приходят, чтобы уйти, а не чтобы начать песочницу заново.
  const [target, setTarget] = useState<MapId>('map_crash_site');
  const label = isSandboxMap(target) ? 'Начать песочницу заново' : 'Выйти из песочницы';

  const confirmExit = async () => {
    const losses = runLossLines({ bank: bankFacts(), megastructures: useGameStore.getState().megastructures });
    const agreed = await askConfirm({ title: `${label}?`, message: sandboxExitMessage(losses), confirmText: label, type: 'alert' });
    if (!agreed) return;
    performPrestige(target);
    // Панель помнит планету прошлого выбора: без этого следующий престиж предложил бы песочницу снова.
    onExit(target);
  };

  return (
    <div className="mt-2 p-2 rounded-lg border border-yellow-500/30 bg-yellow-900/20">
      <p className="text-[11px] text-yellow-300 mb-2">{SANDBOX_RULES}</p>
      <p className="text-[10px] text-gray-400 mb-2">
        Начать новый забег можно в любой момент: шаги главы и Quantum Points для этого не нужны.
      </p>
      <PrestigeMapPicker value={target} onChange={setTarget} />
      <button
        type="button"
        onClick={() => void confirmExit()}
        className="w-full px-4 py-2 rounded-lg font-bold text-sm bg-blue-600 hover:bg-blue-700 text-white"
      >
        {label}
      </button>
    </div>
  );
}
