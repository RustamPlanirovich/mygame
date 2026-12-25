/**
 * КНОПКИ КАРТЫ: здание в руке и «к базе» (аудит 12.2026, п. 100 и 159).
 *
 * К базе на компьютере возвращает мини-карта, а на телефоне её нет: карта уезжала пальцем без возврата.
 * Полоса «в руке» — на любом экране (bigplan 73): здание остаётся в руке после постройки, и видно это
 * должно быть там, куда игрок смотрит, — на карте, а не в каталоге.
 *
 * Отдельным компонентом, а не внутри FactoryGrid: подписка на раздел и на выбранное здание
 * перерисовывала бы вместе с двумя кнопками всю сцену.
 */

import { Home, LocateFixed } from 'lucide-react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { useDevice } from '../../hooks/useDevice';
import { usePanelFullscreen } from '../../hooks/usePanelFullscreen';
import { gameEvents, GAME_EVENTS } from '../../utils/gameEvents';
import { activeGridOf } from '../../core/systems/activeGrid';
import { HandBar } from './build/HandBar';

export function MapControls() {
  const { isDesktop } = useDevice();
  const panelOpen = useUiStore((s) => s.section !== null);
  const fullscreen = usePanelFullscreen();
  const selecting = useUiStore((s) => s.selectedTiles.length > 0);
  const onPlatform = useGameStore((s) => Boolean(s.galaxies.activePlatformId));
  const armedId = useGameStore((s) => activeGridOf(s).grid.selectedBuildId ?? null);
  const armed = useGameStore((s) => (armedId ? s.buildings.find((b) => b.id === armedId) : undefined));
  // На телефоне открытая панель закрывает карту — полосе под ней делать нечего.
  const showHand = armed && !selecting && !(panelOpen && fullscreen);

  // Место — в hud.css (.hud-dock): над строкой ИКАРа, какой бы высоты она ни была. Отступ в расчёте на одну строку
  // прятал под трёхстрочной репликой и полосу, и «К базе» (bigplan 77).
  return (
    <div className="hud-dock pointer-events-none z-20 flex flex-col items-end gap-2">
      {!isDesktop && !selecting && (
        <button
          type="button"
          aria-label={onPlatform ? 'К центру платформы' : 'К базе'}
          title={onPlatform ? 'К центру платформы' : 'К базе'}
          onClick={() => gameEvents.emit(GAME_EVENTS.GO_TO_BASE)}
          className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-edge bg-surface-2/95 text-info shadow-elev-3"
        >
          {/* Домик на платформе читался как «домой»: он — на «На базу» в её плашке (bigplan 77). */}
          {onPlatform ? <LocateFixed size={19} /> : <Home size={19} />}
        </button>
      )}
      {showHand && (
        <div className="flex w-full justify-center">
          <HandBar building={armed} />
        </div>
      )}
    </div>
  );
}
