import { useEffect, useRef } from 'react';
import { addBackLayer } from '../utils/backLayers';

/** Пока `active`, кнопка и жест «Назад» закрывают это, а не уводят из игры (bigplan 71). */
export function useBackLayer(active: boolean, close: () => void): void {
  // Обработчик почти всегда новая стрелка на каждый рендер, а место в стопке менять из-за неё нельзя.
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => (active ? addBackLayer(() => closeRef.current()) : undefined), [active]);
}
