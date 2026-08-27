/**
 * ПЕРЕОПРЕДЕЛЕНИЯ ИКОНОК ИНТЕРФЕЙСА: МАЛЕНЬКИЙ РЕЕСТР ВМЕСТО ЗАВИСИМОСТИ ОТ СТОРА.
 *
 * ЗАЧЕМ ОТДЕЛЬНЫЙ МОДУЛЬ. Иконки рисует `components/ui/icons/GameIcon` — примитив, который
 * не должен знать ни про zustand, ни про features/: он лежит ниже них по слоям и используется
 * в 90 файлах. Поэтому стор ПУБЛИКУЕТ сюда готовую таблицу, а GameIcon только подписывается.
 *
 * ПОЧЕМУ ВЕРСИЯ, А НЕ ССЫЛКА НА ТАБЛИЦУ. GameIcon обёрнут в memo и вызывается сотни раз на
 * экран: подписка через useSyncExternalStore на ЧИСЛО даёт стабильный снимок (число не
 * пересоздаётся между кадрами) и не заставляет React сравнивать объекты на каждом рендере.
 */

import type { TileVisual } from './tileVisual';

let overrides: Readonly<Record<string, TileVisual>> = {};
let version = 0;

const listeners = new Set<() => void>();

/** Публикует новую таблицу. Зовёт стор конфигурации (features/tileVisualStore.ts). */
export function setIconOverrides(next: Readonly<Record<string, TileVisual>>): void {
  overrides = next;
  version += 1;
  for (const listener of listeners) listener();
}

/** Настройка иконки по ключу, который компонент передал в GameIcon, или null. */
export function getIconOverride(key: string): TileVisual | null {
  return overrides[`icon:${key}`] ?? null;
}

export function subscribeIconOverrides(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getIconOverridesVersion(): number {
  return version;
}
