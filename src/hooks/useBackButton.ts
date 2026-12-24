/**
 * История браузера под кнопку «Назад». Решения — в core/systems/backStack.ts, здесь только браузер.
 *
 * Включается в App, а не в игре: после выхода из аккаунта на экране форма входа, и записи закрытых
 * окон должны уйти и оттуда.
 */
import { useEffect } from 'react';
import { historyMoved, matchLayers, type BackStack, type BackStep } from '../core/systems/backStack';
import { backLayerCount, closeTopLayers, onBackLayersChange } from '../utils/backLayers';

const STATE_KEY = 'openLayers';
/** Профиль закрылся, «Сохранения» ещё качаются: столько ждём следующее окно, прежде чем убрать запись. */
const SETTLE_MS = 300;
/** Браузер обязан ответить на наш возврат; не ответил — сверяемся с ним сами. */
const RETURN_TIMEOUT_MS = 1000;

const depthInHistory = (): number => {
  const depth = (window.history.state as Record<string, unknown> | null)?.[STATE_KEY];
  return typeof depth === 'number' && depth > 0 ? depth : 0;
};

export function useBackButton(): void {
  useEffect(() => {
    let stack: BackStack = { depth: depthInHistory(), returning: false };
    let settling: number | undefined;
    let watchdog: number | undefined;

    const run = (step: BackStep) => {
      stack = step.stack;
      for (const command of step.commands) {
        if (command.kind === 'push') {
          window.history.pushState({ ...(window.history.state ?? {}), [STATE_KEY]: command.depth }, '');
        } else if (command.kind === 'go') {
          window.clearTimeout(watchdog);
          watchdog = window.setTimeout(() => {
            stack = { depth: depthInHistory(), returning: false };
            settle();
          }, RETURN_TIMEOUT_MS);
          window.history.go(command.delta);
        } else {
          closeTopLayers(command.count);
          // Окно могло не закрыться или спросить «точно?» — сверяемся, когда React дорисует.
          settle();
        }
      }
    };

    const match = () => {
      const layers = backLayerCount();
      /*
       * Запись, добавленную до первого нажатия игрока, браузер при «Назад» пропустит вместе с игрой.
       * На компьютере меню открыто с самого входа, поэтому ждём нажатия.
       */
      const activated = navigator.userActivation?.hasBeenActive ?? true;
      if (layers > stack.depth && !activated) return;
      run(matchLayers(stack, layers));
    };

    function settle() {
      window.clearTimeout(settling);
      // Открылось — сразу, но после текущей отрисовки: одно окно могло смениться другим.
      settling = window.setTimeout(match, backLayerCount() > stack.depth ? 0 : SETTLE_MS);
    }

    const onPopState = () => {
      window.clearTimeout(watchdog);
      run(historyMoved(stack, depthInHistory(), backLayerCount()));
    };
    // Нажатие, после которого уже можно добавлять записи.
    const onFirstPress = () => {
      window.removeEventListener('click', onFirstPress, true);
      window.removeEventListener('keydown', onFirstPress, true);
      settle();
    };

    const stopWatching = onBackLayersChange(settle);
    window.addEventListener('popstate', onPopState);
    window.addEventListener('click', onFirstPress, true);
    window.addEventListener('keydown', onFirstPress, true);
    settle();
    return () => {
      stopWatching();
      window.clearTimeout(settling);
      window.clearTimeout(watchdog);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('click', onFirstPress, true);
      window.removeEventListener('keydown', onFirstPress, true);
    };
  }, []);
}
