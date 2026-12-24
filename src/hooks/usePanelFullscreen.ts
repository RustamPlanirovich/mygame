import { useSyncExternalStore } from 'react';

/** Ширина, на которой правая панель занимает весь экран: ниже `sm` в её className. */
const FULLSCREEN_PANEL = '(max-width: 639px)';

/** Открытая панель закрывает карту целиком (телефон)? */
export const isPanelFullscreen = (): boolean => window.matchMedia(FULLSCREEN_PANEL).matches;

const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(FULLSCREEN_PANEL);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

export const usePanelFullscreen = (): boolean => useSyncExternalStore(subscribe, isPanelFullscreen);
