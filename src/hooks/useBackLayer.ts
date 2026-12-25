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

/**
 * Несколько одинаковых слоёв: по одному на каждый шаг дороги назад (bigplan 77). Один общий слой пришлось бы
 * открывать заново уже после «Назад», без нажатия игрока, а такую запись браузер пропускает вместе с игрой.
 */
export function useBackLayers(count: number, close: () => void): void {
  const closeRef = useRef(close);
  const layers = useRef<(() => void)[]>([]);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    const open = layers.current;
    while (open.length < count) open.push(addBackLayer(() => closeRef.current()));
    while (open.length > count) open.pop()!();
  }, [count]);
  useEffect(
    () => () => {
      for (const remove of layers.current.splice(0)) remove();
    },
    [],
  );
}
