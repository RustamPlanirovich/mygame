import { CHART_COLOR, cssColor } from '../../../../core/tuning/colorParams';

/**
 * Общие константы оформления графиков.
 *
 * Раньше каждый график создавал `contentStyle`, `labelStyle` и `margin` заново на
 * каждый рендер. Recharts сравнивает такие пропсы по ссылке, поэтому новый объект
 * заставлял его пересобирать тултип и ось даже когда данные не менялись. Держим их
 * модульными константами — ссылка стабильна на всё время жизни приложения.
 */

/*
 * Поля были {right: 30, left: 20} — расчёт на широкий экран. Графики живут в боковой
 * панели шириной ~400px, и 50 пикселей пустых полей забирали там седьмую часть ширины:
 * подписи оси Y («1.26M») налезали на саму область графика.
 */
export const CHART_MARGIN = { top: 4, right: 8, left: 0, bottom: 0 } as const;

/** Размер подписей осей. 12px в узкой панели давали слипшиеся деления. */
export const AXIS_FONT_SIZE = 10;

/** Ширина колонки под подписи оси Y: хватает на «1.26M», но не съедает полграфика. */
export const Y_AXIS_WIDTH = 46;

/*
 * ЦВЕТА — ССЫЛКИ НА CSS-ПЕРЕМЕННЫЕ, А НЕ HEX. Их правит администратор (группа «Цвета графиков» и
 * шкалы интерфейса, core/tuning/colorParams.ts), и правка должна дойти до открытого графика без
 * перерисовки: `var(...)` в атрибуте stroke/fill и в style пересчитывает браузер сам, когда
 * features/themeTuning.ts меняет переменную. Заодно константы остаются константами — ссылка
 * стабильна, и memo у Recharts не сбивается (см. шапку файла).
 *
 * Тултип — это панель, поэтому он на токенах интерфейса (поверхность 2, граница, вторичный
 * текст), а не на своих параметрах: перекрасили панели — перекрасился и он.
 */
export const TOOLTIP_CONTENT_STYLE = {
  backgroundColor: 'var(--surface-2)',
  border: '1px solid var(--edge)',
  borderRadius: '5px',
  color: 'var(--text-secondary)',
} as const;

export const TOOLTIP_LABEL_STYLE = { color: 'var(--text-muted)' } as const;

/** Подписи легенды — вторичный текст интерфейса. */
export const LEGEND_TEXT_COLOR = 'var(--text-secondary)';

export const AXIS_STROKE = cssColor(CHART_COLOR.axis);
export const GRID_STROKE = cssColor(CHART_COLOR.grid);

export const DEFAULT_SERIES_COLOR = cssColor(CHART_COLOR.series[0]);

/**
 * Палитра по умолчанию для круговых диаграмм — набор Dracula, тот же, что и во
 * всём остальном тёмном оформлении. Оттенки идут через колесо, а не по яркости,
 * поэтому соседние сектора различимы даже когда их десять.
 */
export const DEFAULT_PIE_COLORS: readonly string[] = CHART_COLOR.series.map((param) => cssColor(param));

/**
 * `useId()` возвращает строку вида `:r3:`; двоеточия ломают `url(#...)` в некоторых
 * движках, поэтому чистим их перед использованием в качестве id градиента.
 */
export function svgSafeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '');
}
