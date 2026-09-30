import { ICON_COLOR, cssColor } from '../../../core/tuning/colorParams';

/**
 * Icon colours.
 *
 * The set is monochrome by default — a Material glyph takes the `color` of
 * whatever it sits in, exactly like the icon font in Industry Idle. Only marks
 * whose *whole meaning* is the colour (the status dots, a red alert) carry a
 * fixed value, and those come from the flat-UI palette the reference game uses
 * for its own red/green/orange states.
 *
 * ЗНАЧЕНИЯ — ССЫЛКИ НА CSS-ПЕРЕМЕННЫЕ (`var(--c-icon-red, #e74c3c)`), а не hex. Цвета правит
 * администратор (группа «Цвета иконок», core/tuning/colorParams.ts), а карта эмодзи
 * (emojiMap.ts) копирует эти строки один раз при загрузке модуля: hex в ней так и остался бы
 * старым до перезагрузки. Переменную же перекрашивает features/themeTuning.ts на лету.
 * Потребитель у строк один — `style.color` в GameIcon; холст значки красит сам (tint), цвет
 * глифа ему не нужен.
 */
export const P = {
  green: cssColor(ICON_COLOR.green),
  red: cssColor(ICON_COLOR.red),
  orange: cssColor(ICON_COLOR.orange),
  yellow: cssColor(ICON_COLOR.yellow),
  blue: cssColor(ICON_COLOR.blue),
  white: cssColor(ICON_COLOR.white),
  grey: cssColor(ICON_COLOR.grey),
  dark: cssColor(ICON_COLOR.dark),
  /*
   * Эти три не использует ни один значок. Параметра у них нет, чтобы в редакторе не было
   * ручки, которая ничего не двигает; понадобятся — объявить в ICON_COLOR, как соседей.
   */
  cyan: '#3dc5de',
  violet: '#9b8cf0',
  magenta: '#e07bc4',
} as const;

export type IconColor = (typeof P)[keyof typeof P];
