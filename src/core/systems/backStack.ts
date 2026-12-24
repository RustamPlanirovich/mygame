/**
 * КНОПКА И ЖЕСТ «НАЗАД» ЗАКРЫВАЮТ ВЕРХНЕЕ ОКНО (bigplan 71).
 *
 * На телефоне нет Escape, и «Назад» — единственный привычный способ закрыть панель. В истории
 * браузера у игры была одна запись, поэтому «Назад» уводил со страницы.
 *
 * Правило: записей в истории над игрой ровно столько, сколько открыто слоёв (окна и панель). Открыли
 * слой — добавили запись; закрыли крестиком — запись убрали, чтобы «Назад» потом не нажимали вхолостую;
 * нажали «Назад» — закрыли столько верхних слоёв, на сколько записей вернулись.
 *
 * Одной записи на все слои мало: после «Назад» её пришлось бы добавлять заново без нажатия игрока,
 * а такие записи браузер при следующем «Назад» пропускает — и игра закрылась бы на втором нажатии.
 *
 * Здесь только решение, что делать; сама история браузера — в hooks/useBackButton.ts.
 */

export interface BackStack {
  /** Сколько наших записей под текущей: 0 — та, с которой игра началась. */
  depth: number;
  /** Мы сами попросили браузер вернуться и ждём: пока он не вернулся, глубине верить нельзя. */
  returning: boolean;
}

export type BackCommand =
  /** Добавить запись с этим номером. */
  | { kind: 'push'; depth: number }
  /** Вернуться на столько записей (delta отрицательна). */
  | { kind: 'go'; delta: number }
  /** Закрыть столько верхних слоёв. */
  | { kind: 'close'; count: number };

export interface BackStep {
  stack: BackStack;
  commands: BackCommand[];
}

/** Слои открылись или закрылись сами по себе — подогнать историю под них. */
export function matchLayers(stack: BackStack, layers: number): BackStep {
  if (stack.returning || layers === stack.depth) return { stack, commands: [] };
  if (layers < stack.depth) {
    return { stack: { ...stack, returning: true }, commands: [{ kind: 'go', delta: layers - stack.depth }] };
  }
  const commands: BackCommand[] = [];
  for (let depth = stack.depth + 1; depth <= layers; depth++) commands.push({ kind: 'push', depth });
  return { stack: { depth: layers, returning: false }, commands };
}

/** Браузер перешёл на запись `depth`: игрок нажал «Назад» или «Вперёд», либо вернулись мы сами. */
export function historyMoved(stack: BackStack, depth: number, layers: number): BackStep {
  const arrived: BackStack = { depth, returning: false };
  if (!stack.returning && layers > depth) {
    return { stack: arrived, commands: [{ kind: 'close', count: layers - depth }] };
  }
  // Вернулись сами — могли успеть что-то открыть. «Вперёд» на запись закрытого окна — уходим с неё.
  return matchLayers(arrived, layers);
}
