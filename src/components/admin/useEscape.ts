import { useEffect, useRef } from 'react';
import { useConfirmStore } from '../../features/confirmStore';

/**
 * Escape достаётся тому, что открыто сверху: недописанному полю, форме, подтверждению. Слушаем на window в фазе
 * захвата: окно (`ui/Modal`) ловит Escape на document раньше любого обработчика React, и `stopPropagation` в поле
 * уже ничего не спасал — вместо отмены набранного закрывалась вся админка (bigplan 77).
 */
export function useEscape(active: boolean, onEscape: () => void): void {
  const handler = useRef(onEscape);
  useEffect(() => {
    handler.current = onEscape;
  });
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Вопрос «точно?» лежит выше всего: отвечает он сам.
      if (event.key !== 'Escape' || useConfirmStore.getState().request) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      handler.current();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active]);
}
