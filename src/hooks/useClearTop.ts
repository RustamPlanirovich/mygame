import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clearTop, type ViewRect } from '../core/math/mapView';

/** Отступ от верха карты и от плашек, которые на ней уже стоят. */
const TOP_PX = 12;
const GAP_PX = 8;
const MEASURE_MS = 250;
/** Плашки, важнее которых на карте ничего нет: платформа с «← На базу» и тревога. */
const NOTICES = '[data-map-notice] > *';

/** Сами карточки цели и списка, а не их колонка: она нажатий не берёт, и сообщения ложились поверх цели. */
const GUIDE_CARDS = '.hud-guide > *';

/** Где на карте стоит то, на что нельзя ложиться. */
function obstaclesOn(map: Element, selector: string): ViewRect[] {
  const found = [...map.querySelectorAll(selector)]
    // Красная виньетка тревоги — во всё поле и нажатий не берёт: она не препятствие.
    .filter((el) => getComputedStyle(el).pointerEvents !== 'none');
  if (found.length === 0) return [];
  const origin = map.getBoundingClientRect().top;
  return found.map((el) => {
    const rect = el.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top - origin, bottom: rect.bottom - origin };
  });
}

/**
 * Верх для того, что всплывает на карте: ниже карточки цели, плашки платформы с «← На базу» и
 * тревоги (`data-map-notice`), если те стоят на его пути (bigplan 71). Меряем по экрану, а не
 * отступом: карточку цели разворачивают, а плашка платформы растёт вместе с боем.
 */
export function useClearTop(active: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [top, setTop] = useState(TOP_PX);
  useLayoutEffect(() => {
    if (!active) return;
    const measure = () => {
      const self = ref.current;
      const map = self?.closest('.hud-map');
      if (!self || !map) return;
      setTop(clearTop(self.getBoundingClientRect(), obstaclesOn(map, `${GUIDE_CARDS}, ${NOTICES}`), TOP_PX, GAP_PX));
    };
    measure();
    const id = setInterval(measure, MEASURE_MS);
    return () => clearInterval(id);
  }, [active]);
  return { ref, top };
}

/**
 * Карточка цели уступает место тем же плашкам: на узкой карте она ложилась ровно на «← На базу».
 * Отступ отдаём переменной, а не пропсом: место карточки задаёт hud.css (.hud-guide).
 */
export function useGuideBelowNotices(): void {
  useEffect(() => {
    const id = setInterval(() => {
      const map = document.querySelector<HTMLElement>('.hud-map');
      const guide = map?.querySelector('.hud-guide');
      if (!map || !guide) return;
      const top = clearTop(guide.getBoundingClientRect(), obstaclesOn(map, NOTICES), 0, GAP_PX);
      map.style.setProperty('--hud-guide-top', `${top}px`);
    }, MEASURE_MS);
    return () => clearInterval(id);
  }, []);
}
