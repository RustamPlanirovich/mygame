/**
 * ВОЗНЕСЕНИЕ С КОПИЕЙ (bigplan 73).
 *
 * Самый дорогой сброс в игре: сгорают улучшения, чертежи и концовки. Вернуться назад можно было, только если
 * игрок сам заранее сохранил партию, — а вспоминают об этом после. Теперь копию делает сама кнопка, тем же
 * запросом, что и «Сохранить» в «Сохранениях». Копии престижа не заводим: он бывает по нескольку раз за вечер,
 * и список сохранений состоял бы из них — прежнюю станцию хранит история версий (restartRun, bigplan 77).
 *
 * Сервер не ответил — не отказываем и не сбрасываем молча: вопрос задаётся ещё раз, уже без обещанной копии.
 */
import { askConfirm } from './confirmStore';
import { useGameStore } from './gameStore';
import { restartRun } from './saveActions';
import { saveProblemText } from './savePolicy';

const two = (n: number): string => String(n).padStart(2, '0');

/** Имя с датой: сохранения с одинаковыми именами сервер не принимает, а вознестись вторым можно и дважды — из копии. */
export function ascensionCopyName(ascension: number, now: Date): string {
  const day = `${two(now.getDate())}.${two(now.getMonth() + 1)}`;
  return `Перед вознесением ${ascension} · ${day} ${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`;
}

/** Сохранить копию и вознестись. `false` — копии нет, и игрок передумал. */
export async function ascendWithCopy(): Promise<boolean> {
  const game = useGameStore.getState();
  const name = ascensionCopyName(game.ascension.ascensionCount + 1, new Date());
  const copy = await game.saveGameManual(name);
  if (!copy.ok) {
    const anyway = await askConfirm({
      title: 'Копия не сохранилась',
      message: `${saveProblemText(copy.error ?? '')} Вознестись без копии? Вернуться будет некуда.`,
      confirmText: 'Вознестись без копии',
      cancelText: 'Подождать',
      type: 'alert',
    });
    if (!anyway) return false;
  }
  // Пока сохраняли, игра шла: требования проверит само действие.
  await restartRun(() => useGameStore.getState().performAscension());
  return true;
}
