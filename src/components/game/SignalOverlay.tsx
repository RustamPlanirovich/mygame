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
  SIGNAL_CONFIG,
} from '../../utils/signalHelpers';
import { formatRemaining } from '../../core/systems/jobs';
import { Sparkles } from 'lucide-react';
import { GameIcon } from '../ui/icons';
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

// Индикатор статистики сигналов (опционально, для настроек)
export const SignalStats = () => {
  const signalInterception = useGameStore(state => state.signalInterception);
  const toggleSignals = useGameStore(state => state.toggleSignals);
  const { totalSignalsCaught, totalSignalsMissed, signalsEnabled } = signalInterception;

  const totalSignals = totalSignalsCaught + totalSignalsMissed;
  const catchRate = totalSignals > 0 
    ? Math.round((totalSignalsCaught / totalSignals) * 100) 
    : 0;

  return (
    <div className="p-4 bg-cyber-bg-dark rounded-lg border border-cyber-border">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-bold text-cyber-text flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-cyber-accent" />
          Статистика Сигналов
        </h3>
        <button
          onClick={() => toggleSignals(!signalsEnabled)}
          className={`px-3 py-1 rounded text-sm font-medium transition-colors ${
            signalsEnabled
              ? 'bg-cyber-green/20 text-cyber-green hover:bg-cyber-green/30'
              : 'bg-gray-600/20 text-gray-400 hover:bg-gray-600/30'
          }`}
        >
          {signalsEnabled ? 'Включено' : 'Выключено'}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="bg-cyber-bg-darker p-3 rounded">
          <div className="text-2xl font-bold text-cyber-green">{totalSignalsCaught}</div>
          <div className="text-xs text-cyber-text-dim">Перехвачено</div>
        </div>

        <div className="bg-cyber-bg-darker p-3 rounded">
          <div className="text-2xl font-bold text-red-400">{totalSignalsMissed}</div>
          <div className="text-xs text-cyber-text-dim">Пропущено</div>
        </div>

        <div className="col-span-2 bg-cyber-bg-darker p-3 rounded">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-cyber-text-dim">Процент перехвата</span>
            <span className="text-lg font-bold text-cyber-accent">{catchRate}%</span>
          </div>
          <div className="w-full h-2 bg-cyber-bg rounded-full overflow-hidden">
            <div 
              className="h-full bg-gradient-to-r from-cyber-green to-cyber-accent transition-all"
              style={{ width: `${catchRate}%` }}
            />
          </div>
        </div>
      </div>

      <div className="mt-4 p-3 bg-cyber-accent/10 rounded border border-cyber-accent/30">
        <p className="text-xs text-cyber-text-dim leading-relaxed">
          <GameIcon icon="💡" /> <span className="text-cyber-text font-medium">Подсказка:</span> Сигнал приходит раз
          в {formatRemaining(SIGNAL_CONFIG.BASE_FREQUENCY_MIN)} – {formatRemaining(SIGNAL_CONFIG.BASE_FREQUENCY_MAX)} и ждёт клика{' '}
          {formatRemaining(SIGNAL_CONFIG.SIGNAL_DURATION)}. Бусты действуют на производство базы.
        </p>
      </div>
    </div>
  );
};
