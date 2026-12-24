/**
 * SignalOverlay Component
 * 
 * Отображает активные сигналы на карте (Golden Cookie style)
 * и активные бусты в углу экрана
 */

import { useEffect, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { 
  getSignalIcon, 
  getSignalColor,
  getBoostTypeName,
  getSignalRewardDescription,
} from '../../utils/signalHelpers';
import { useUiStore } from '../../features/uiStore';
import { useClearTop } from '../../hooks/useClearTop';
import { useDevice } from '../../hooks/useDevice';

/** Половина кружка: его место на карте задаёт центр. */
const SIGNAL_RADIUS_PX = 44;

export const SignalOverlay = () => {
  const signalInterception = useGameStore(state => state.signalInterception);
  const claimSignal = useGameStore(state => state.claimSignal);
  const { activeSignal } = signalInterception;

  const [timeRemaining, setTimeRemaining] = useState<number>(0);

  // Обновляем таймер каждую секунду
  useEffect(() => {
    if (!activeSignal || activeSignal.claimed) {
      setTimeRemaining(0);
      return;
    }

    const updateTimer = () => {
      const now = Date.now();
      const remaining = Math.max(0, activeSignal.expiresAt - now);
      setTimeRemaining(remaining);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 100); // Обновляем каждые 100мс для плавности

    return () => clearInterval(interval);
  }, [activeSignal]);

  const handleSignalClick = () => {
    if (activeSignal && !activeSignal.claimed) {
      claimSignal(activeSignal.id);
    }
  };

  /*
   * Бусты и кнопка сигнала с таймером живут в общей очереди сообщений (Toasts, Scens/17,
   * §3.6, §4.8). Здесь осталась только точка на карте — «золотое печенье» как было.
   */
  // Панель закрыла карту целиком (телефон) — кружку негде лежать: сигнал остаётся строкой под панелью.
  const mapHidden = useUiStore((s) => s.noticeSlot !== null);
  const shown = Boolean(activeSignal && !activeSignal.claimed) && !mapHidden;
  const { ref, top: clearTop } = useClearTop(shown);
  const { isDesktop } = useDevice();
  if (!activeSignal || !shown) return null;

  const progress = (timeRemaining / activeSignal.duration) * 100;
  const icon = getSignalIcon(activeSignal.type);
  const color = getSignalColor(activeSignal.type);
  const seconds = Math.ceil(timeRemaining / 1000);

  return (
    <>
      {/* Активный сигнал на карте */}
      <div
        // Доли — от свободной части карты (.hud-free), а не от окна: кружок ложился на панель. Поля
        // по краям — чтобы подпись под ним не обрезалась, верх — ниже плашек с кнопками.
        ref={ref}
        className="pointer-events-auto absolute z-30 cursor-pointer transform -translate-x-1/2 -translate-y-1/2 animate-pulse"
        style={{
          left: `clamp(5.5rem, ${activeSignal.position.x * 100}%, calc(100% - 5.5rem))`,
          top: `max(${clearTop + SIGNAL_RADIUS_PX}px, min(${activeSignal.position.y * 100}%, 100% - 9rem))`,
        }}
        onClick={handleSignalClick}
      >
        {/* Пульсирующий круг */}
        <div 
          className="pointer-events-none absolute inset-0 rounded-full animate-ping opacity-75"
          style={{ backgroundColor: color }}
        />
        
        {/* Основной сигнал */}
        <div
          className="relative w-20 h-20 rounded-full flex flex-col items-center justify-center shadow-elev-3 border-4 transition-transform hover:scale-110"
          style={{ 
            backgroundColor: color,
            borderColor: 'rgba(255,255,255,0.5)',
          }}
        >
          {/* Иконка */}
          <div className="text-4xl mb-1">{icon}</div>
          
          {/* Таймер */}
          <div className="text-xs font-bold text-white bg-black/40 px-2 py-0.5 rounded-full">
            {seconds}с
          </div>
        </div>

        {/* Прогресс-бар внизу */}
        <div className="absolute -bottom-6 left-1/2 transform -translate-x-1/2 w-24 h-2 bg-gray-700 rounded-full overflow-hidden">
          <div 
            className="h-full bg-white transition-all duration-100"
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Подпись — только на большом экране: на малом она ложилась на «К базе» и строку ИКАРа, а то
            же самое уже написано в общей очереди сообщений (bigplan 71). */}
        {isDesktop && (
          <div 
            className="absolute top-24 left-1/2 transform -translate-x-1/2 bg-black/90 text-white px-3 py-2 rounded-lg text-sm w-max max-w-[11rem] text-center shadow-elev-3 border border-gray-600 pointer-events-none"
          >
            <div className="font-bold mb-1">{getBoostTypeName(activeSignal.type)}</div>
            <div className="text-xs text-gray-300">
              {getSignalRewardDescription(activeSignal.reward)}
            </div>
          </div>
        )}
      </div>

    </>
  );
};
