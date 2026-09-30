/**
 * ПРИМЕНЕНИЕ ЦВЕТОВЫХ ПРАВОК К DOM.
 *
 * Правки администратора (tuning.ts) — это таблица «ключ → значение». Для цветов DOM и SVG она
 * превращается в CSS-переменные на <html>: `color.ui.ink.50 = #ffffff` → `--c-ink-50: 255 255 255`,
 * `color.chart.axis = #aabbcc` → `--c-chart-axis: #aabbcc`. Классы Tailwind и `cssColor()` уже
 * ссылаются на эти переменные (см. colorParams.ts), поэтому перекраска не требует ни пересборки
 * CSS, ни перерисовки React-дерева — браузер пересчитывает стили сам.
 *
 * ПОЧЕМУ ТОЛЬКО ОТЛИЧИЯ. Значения по умолчанию уже есть в CSS (интерфейс — в :root от плагина
 * tailwind.config.js, остальное — запасным значением в `var(--x, #def)`). Правка, вернувшаяся к
 * умолчанию, снимается `removeProperty`, а не записывается тем же значением: иначе после
 * «сбросить всё» на <html> висела бы сотня инлайновых переменных, и следующая версия палитры в
 * коде не дошла бы до этой вкладки.
 *
 * ПОЧЕМУ ПО ПРАВКАМ, А НЕ ПО РЕЕСТРУ. Переменная выставляется для любого `color.*` из таблицы, а
 * не только для объявленных в colorParams.ts: цвет, объявленный в модуле, который ещё не
 * загрузился (ленивая панель), должен перекраситься сразу, как только модуль появится.
 */

import {
  TUNING_COLOR_RE,
  describeTuningKey,
  getTuningOverrides,
  subscribeTuning,
} from '../core/tuning/tuning';
import { colorCssVar, hexToRgbTriple, isRgbTripleColorKey } from '../core/tuning/palette.defaults.js';
// Объявления палитры должны попасть в реестр с первой секунды — редактор листает реестр.
import '../core/tuning/colorParams';

/** Минимум от CSSStyleDeclaration, который нужен модулю: так его можно проверить без браузера. */
export interface CssVarTarget {
  setProperty(name: string, value: string): void;
  removeProperty(name: string): string;
}

/** Какие переменные должны стоять при данной таблице правок. Чистая функция — её и тестируем. */
export function colorOverridesToCssVars(
  overrides: Readonly<Record<string, unknown>>,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, raw] of Object.entries(overrides)) {
    if (!key.startsWith('color.')) continue;
    if (typeof raw !== 'string' || !TUNING_COLOR_RE.test(raw)) continue;
    const hex = raw.toLowerCase();
    const param = describeTuningKey(key);
    // Совпадает с умолчанием — переменная не нужна (см. шапку).
    if (param && typeof param.default === 'string' && param.default.toLowerCase() === hex) continue;
    out.set(colorCssVar(key), isRgbTripleColorKey(key) ? hexToRgbTriple(hex) : hex);
  }
  return out;
}

/**
 * Подписывает `target` на правки и сразу применяет текущие. Возвращает отписку (тестам и
 * горячей перезагрузке модуля — иначе после HMR подписчиков стало бы два).
 */
export function installThemeTuning(target: CssVarTarget): () => void {
  // Что уже выставлено: сравнение с ним экономит setProperty, а каждый вызов на <html> — это
  // пересчёт стилей страницы, пока администратор тянет ползунок.
  let applied = new Map<string, string>();

  const apply = () => {
    const next = colorOverridesToCssVars(getTuningOverrides());
    for (const name of applied.keys()) {
      if (!next.has(name)) target.removeProperty(name);
    }
    for (const [name, value] of next) {
      if (applied.get(name) !== value) target.setProperty(name, value);
    }
    applied = next;
  };

  apply();
  const unsubscribe = subscribeTuning(apply);
  return () => {
    unsubscribe();
    for (const name of applied.keys()) target.removeProperty(name);
    applied = new Map();
  };
}

/*
 * Подключение при импорте (main.tsx). В тестах vitest окружение node, `document` нет — там модуль
 * только отдаёт функции выше.
 */
if (typeof document !== 'undefined' && document.documentElement) {
  const dispose = installThemeTuning(document.documentElement.style);
  if (import.meta.hot) import.meta.hot.dispose(dispose);
}
