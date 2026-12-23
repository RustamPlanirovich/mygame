import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
// Гарнитура стилей HUD (Exo 2 с кириллицей) — своими файлами, без запросов к чужим серверам.
import '@fontsource-variable/exo-2';
// После index.css: правила стилей интерфейса должны идти позже утилит Tailwind того же веса.
import './styles/hud.css';
import './features/themeTuning'; // Цветовые правки администратора → CSS-переменные на <html>
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';

/*
 * The global error/unhandledrejection surface lives in index.html so it is armed before
 * this bundle evaluates. It used to be duplicated here, appending an unbounded stack of
 * red <div>s to <body> — one per error, forever — which meant a per-tick error grew
 * thousands of DOM nodes and pushed the game off screen. That handler is gone; errors are
 * reported once, deduped, dev-only.
 */

function hideBootSplash() {
  const splash = document.getElementById('boot-splash');
  if (!splash) return;
  splash.style.opacity = '0';
  window.setTimeout(() => splash.remove(), 320);
}

const rootElement = document.getElementById('root');

if (!rootElement) {
  // Nothing to mount into: report without touching document.body.innerHTML, which would
  // destroy anything already rendered.
  const msg = document.createElement('pre');
  msg.style.cssText = 'color:#ff5555;padding:20px;font:12px ui-monospace,monospace';
  msg.textContent = 'Root element #root not found — не удалось запустить приложение.';
  document.body.appendChild(msg);
  hideBootSplash();
} else {
  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary label="Приложение">
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );

  /*
   * Заставка уходит, как только под ней есть что показать. Экраны «проверяем вход» и «качаем
   * игру» помечены `data-under-splash` (App.tsx): за ними заставка остаётся. Смотрим на саму
   * страницу, а не ждём вызова из App: что бы ни встало на место экрана ожидания — форма входа,
   * игра или сообщение об ошибке, — заставка его не закроет.
   */
  const releaseSplash = (): boolean => {
    if (rootElement.querySelector('[data-under-splash]')) return false;
    hideBootSplash();
    return true;
  };
  // Two frames after mount the first paint has landed, so removing the splash cannot
  // expose an unpainted root.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (releaseSplash()) return;
      const waiting = new MutationObserver(() => {
        if (releaseSplash()) waiting.disconnect();
      });
      waiting.observe(rootElement, { childList: true, subtree: true });
    }),
  );
}
