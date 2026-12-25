/**
 * СИГНАЛ НА КАРТЕ — «золотое печенье» с отсчётом (Scens/17, §4.8).
 *
 * Бусты живут в общей очереди сообщений (Toasts), на телефоне — чипом в шапке (BoostChip). Карточка сигнала с тем же
 * отсчётом стоит в очереди, пока она не занимает единственного места: на телефоне сигнал — только этот кружок.
 */

import { useEffect, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { getBoostTypeName, getSignalColor, getSignalIcon } from '../../utils/signalHelpers';
import { useUiStore } from '../../features/uiStore';
import { useClearTop } from '../../hooks/useClearTop';
import { useDevice } from '../../hooks/useDevice';
import { useSignalText } from '../../hooks/useSignalText';

/** Половина кружка: его место на карте задаёт центр. */
const RADIUS_PX = { big: 44, small: 24 };

export const SignalOverlay = () => {
  const signal = useGameStore((s) => s.signalInterception.activeSignal);
  const claimSignal = useGameStore((s) => s.claimSignal);
  const text = useSignalText(signal);

  const [timeRemaining, setTimeRemaining] = useState(0);
  useEffect(() => {
    if (!signal || signal.claimed) {
      setTimeRemaining(0);
      return;
    }
    const update = () => setTimeRemaining(Math.max(0, signal.expiresAt - Date.now()));
    update();
    const interval = setInterval(update, 100); // полоска убывает плавно
    return () => clearInterval(interval);
  }, [signal]);

  // Панель закрыла карту целиком (телефон) — кружку негде лежать: сигнал остаётся строкой под панелью.
  const mapHidden = useUiStore((s) => s.noticeSlot !== null);
  const shown = Boolean(signal && !signal.claimed) && !mapHidden;
  const { ref, top: clearTop } = useClearTop(shown);
  const { isDesktop } = useDevice();
  if (!signal || !shown) return null;

  const name = getBoostTypeName(signal.type);
  const color = getSignalColor(signal.type);
  const seconds = Math.ceil(timeRemaining / 1000);
  const radius = isDesktop ? RADIUS_PX.big : RADIUS_PX.small;

  return (
    /*
     * Доли — от свободной части карты (.hud-free), а не от окна: кружок ложился на панель. Поля по краям — чтобы
     * подпись под ним не обрезалась, верх — ниже плашек с кнопками. Нажимается только сам кружок: полоска и подпись
     * под ним отбирали нажатия у карты (bigplan 77).
     */
    <div
      ref={ref}
      className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2"
      style={{
        left: `clamp(${isDesktop ? '5.5rem' : '2.5rem'}, ${signal.position.x * 100}%, calc(100% - ${isDesktop ? '5.5rem' : '2.5rem'}))`,
        top: `max(${clearTop + radius}px, min(${signal.position.y * 100}%, 100% - 9rem))`,
      }}
    >
      <div className="absolute inset-0 animate-ping rounded-full opacity-75" style={{ backgroundColor: color }} />
      <button
        type="button"
        onClick={() => claimSignal(signal.id)}
        aria-label={`Перехватить сигнал: ${name}. ${text}`}
        className={`icon-btn pointer-events-auto relative flex flex-col items-center justify-center rounded-full border-4 shadow-elev-3 transition-transform hover:scale-110 ${
          isDesktop ? 'h-20 w-20' : 'h-12 w-12 border-2'
        }`}
        style={{ backgroundColor: color, borderColor: 'rgba(255,255,255,0.5)' }}
      >
        <span className={isDesktop ? 'mb-1 text-4xl' : 'text-base leading-tight'} aria-hidden="true">
          {getSignalIcon(signal.type)}
        </span>
        <span className="rounded-full bg-black/40 px-1.5 text-xs font-bold tabular-nums text-white">{seconds}с</span>
      </button>

      {/* Полоска и подпись — только на большом экране: на малом они ложились на «К базе» и строку ИКАРа (bigplan 71). */}
      {isDesktop && (
        <>
          <div className="absolute -bottom-6 left-1/2 h-2 w-24 -translate-x-1/2 overflow-hidden rounded-full bg-gray-700">
            <div
              className="h-full bg-white transition-all duration-100"
              style={{ width: `${(timeRemaining / signal.duration) * 100}%` }}
            />
          </div>
          <div className="absolute left-1/2 top-28 w-max max-w-[11rem] -translate-x-1/2 rounded-lg border border-gray-600 bg-black/90 px-3 py-2 text-center text-sm text-white shadow-elev-3">
            <div className="mb-1 font-bold">{name}</div>
            <div className="text-xs text-gray-300">{text}</div>
          </div>
        </>
      )}
    </div>
  );
};
