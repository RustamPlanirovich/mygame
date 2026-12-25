/**
 * Когда игрок последний раз что-то сделал В ЭТОЙ ВКЛАДКЕ (bigplan 77).
 *
 * Нужно спору двух вкладок: «здесь последнее действие 2 ч назад» решает его за секунду. И ещё одному: партию этой вкладки
 * откладывают копией, только если после последней записи в ней что-то делали, — иначе лишняя копия появлялась бы при
 * каждом переходе с телефона на компьютер.
 */
let lastAt: number | null = null;

export const lastActionAt = (): number | null => lastAt;

/** Слушать нажатия; возвращает «перестать». Движение мыши и прокрутка не считаются: терять за ними нечего. */
export function watchPlayerActivity(target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): () => void {
  const note = (event: Event) => {
    // Ответ на сам вопрос о сохранении — не игра.
    if (event.target instanceof Element && event.target.closest('[data-save-guard]')) return;
    lastAt = Date.now();
  };
  const events = ['pointerdown', 'keydown'] as const;
  for (const name of events) target.addEventListener(name, note, { capture: true, passive: true });
  return () => {
    for (const name of events) target.removeEventListener(name, note, { capture: true });
  };
}
