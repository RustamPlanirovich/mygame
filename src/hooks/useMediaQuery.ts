import { useCallback, useSyncExternalStore } from 'react';

/** Подходит ли экран под медиа-запрос — и следим, пока он меняется (поворот, размер окна). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

/** Окно невысокое: развёрнутые цель и лог ИКАРа вместе не помещаются (bigplan 77). */
export const ONE_CARD_SCREEN = '(max-height: 800px)';
