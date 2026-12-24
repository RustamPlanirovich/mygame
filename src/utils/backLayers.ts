/**
 * Что сейчас закрывает «Назад»: открытые окна и панель в порядке открытия (bigplan 71).
 *
 * Отдельно от компонентов и без игрового стора: слои кладут сюда и общее окно (`ui/Modal`), которое
 * есть у формы входа, и панель игры, а читает их один слушатель — hooks/useBackButton.ts.
 */

const layers: { close: () => void }[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** Слой открыт. Возвращает функцию «слой закрылся». */
export function addBackLayer(close: () => void): () => void {
  const layer = { close };
  layers.push(layer);
  changed();
  return () => {
    const index = layers.indexOf(layer);
    if (index === -1) return;
    layers.splice(index, 1);
    changed();
  };
}

export const backLayerCount = (): number => layers.length;

/** Закрыть `count` верхних слоёв — так же, как это сделал бы их крестик. */
export function closeTopLayers(count: number): void {
  // Снимок: закрытие слоя меняет сам список.
  for (const layer of layers.slice(-count).reverse()) layer.close();
}

export function onBackLayersChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
