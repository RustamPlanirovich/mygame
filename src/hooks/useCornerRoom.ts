import { useCallback, useRef } from 'react';
import { cornerRoom } from '../core/math/cornerRoom';

/**
 * Ставится на левый нижний угол карты и отдаёт его размеры переменными `--hud-corner-*`: места полос и карточки цели
 * задаёт hud.css. Размер меняют реплика ИКАРа, мини-карта и легенда — за ними и следим.
 */
export function useCornerRoom(): (corner: HTMLElement | null) => void {
  const stop = useRef<(() => void) | null>(null);
  return useCallback((corner: HTMLElement | null) => {
    stop.current?.();
    stop.current = null;
    const map = corner?.closest<HTMLElement>('.hud-map');
    if (!corner || !map) return;
    const measure = () => {
      const room = cornerRoom(map.getBoundingClientRect(), [...corner.children].map((el) => el.getBoundingClientRect()));
      for (const [name, value] of Object.entries(room)) map.style.setProperty(`--hud-corner-${name}`, `${Math.ceil(value)}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(map);
    observer.observe(corner);
    stop.current = () => observer.disconnect();
  }, []);
}
