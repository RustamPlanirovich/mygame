import { useLayoutEffect, useRef, useState } from 'react';
import { signalSpot, type Footprint } from '../core/math/signalSpot';

const GAP_PX = 8;
const MEASURE_MS = 250;
/** Всё, что на карте нажимают и читают: цель, плашки, строка ИКАРа с мини-картой, «К базе», полоса кнопок, сообщения. */
const OBSTACLES = '.hud-guide > *, [data-map-notice] > *, .hud-corner > *, .hud-dock > *, [data-map-dock], .hud-rail, [data-map-toasts] > *';

/**
 * Место кружка сигнала. Меряем по экрану: карточку цели разворачивают, а ИКАР говорит то строкой, то абзацем. Кружок,
 * который никому не мешает, не двигаем — он уходил бы из-под пальца.
 */
export function useSignalSpot(id: string | undefined, share: { x: number; y: number } | undefined, footOf: (self: HTMLElement) => Footprint) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const foot = useRef(footOf);
  foot.current = footOf;
  const shareX = share?.x;
  const shareY = share?.y;
  useLayoutEffect(() => {
    if (id === undefined || shareX === undefined || shareY === undefined) return;
    let at: { x: number; y: number } | null = null;
    const measure = () => {
      const self = ref.current;
      const layer = self?.offsetParent;
      const map = self?.closest('.hud-map');
      if (!self || !layer || !map) return;
      const box = layer.getBoundingClientRect();
      const obstacles = [...map.querySelectorAll(OBSTACLES)]
        // Красная виньетка тревоги — во всё поле и нажатий не берёт: она не препятствие.
        .filter((el) => !el.contains(self) && getComputedStyle(el).pointerEvents !== 'none')
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left - box.left, right: r.right - box.left, top: r.top - box.top, bottom: r.bottom - box.top };
        });
      const want = at ?? { x: box.width * shareX, y: box.height * shareY };
      const next = signalSpot(want, { w: box.width, h: box.height }, foot.current(self), obstacles, GAP_PX);
      if (at && next.x === at.x && next.y === at.y) return;
      at = next;
      setSpot(next);
    };
    measure();
    const timer = setInterval(measure, MEASURE_MS);
    return () => clearInterval(timer);
  }, [id, shareX, shareY]);
  return { ref, spot };
}
