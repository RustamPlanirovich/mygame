/**
 * ЦВЕТА ИГРЫ КАК ПАРАМЕТРЫ РЕДАКТОРА.
 *
 * ЗАЧЕМ. Администратор перекрашивает игру из редактора (админ-панель → редактор тайлов), и
 * правка доезжает до всех открытых вкладок по SSE. Для этого каждый цвет, который раньше был
 * литералом в tailwind.config.js, index.css, палитре карты, значков и графиков, объявлен здесь
 * через `defineColor`: объявление само попадает в реестр (tuning.ts), и редактор показывает его
 * без отдельного списка.
 *
 * КАК ЦВЕТ ДОХОДИТ ДО ЭКРАНА. Два пути, и выбор между ними не вкусовой:
 *  - DOM и SVG — через CSS-переменные. features/themeTuning.ts выставляет `--c-<ключ>` на <html>
 *    для каждой изменённой правки, и всё, что ссылается на переменную, перекрашивается само, без
 *    перерисовки React. Строку для style/fill даёт `cssColor(param)`. Этим же путём идут все ~4000
 *    классов Tailwind: шкалы в tailwind.config.js — это `rgb(var(--c-ink-50) / <alpha-value>)`.
 *  - Канвас pixi CSS не читает — там `param.num()` в момент отрисовки (THEME_COLORS — геттеры),
 *    а перерисовку карты на смену правок даёт ревизия стора конфигурации.
 * `param.get()` (hex) нужен только там, где с цветом делают арифметику строк (`${color}20`).
 *
 * СКОЛЬКО ПАРАМЕТРОВ. Собственный параметр получает цвет, у которого есть своё назначение на
 * своей поверхности: ступень шкалы интерфейса, краска карты, цвет значка-статуса, серия графика.
 * Литерал, который просто повторял цвет шкалы («зелёный = #3ee07f»), параметра не получает — он
 * ссылается на ступень шкалы. Иначе редактор распух бы до сотен одинаковых ручек, и перекраска
 * «зелёного» требовала бы найти их все.
 *
 * ЗНАЧЕНИЯ ПО УМОЛЧАНИЮ совпадают с тем, что было в коде до переезда (это проверяет
 * colorParams.test.ts по снимку): никто ничего не настраивал — вид игры меняться не должен.
 */

import { defineColor, type ColorParam } from './tuning';
import {
  UI_EXTRAS,
  UI_SCALES,
  UI_SETS,
  colorCssVar,
  isRgbTripleColorKey,
  uiExtraKey,
  uiScaleKey,
  uiSetKey,
  type UiExtraName,
  type UiScaleName,
  type UiSetName,
  type UiSets,
  type UiStep,
} from './palette.defaults.js';

export const UI_COLOR_GROUP = 'Цвета интерфейса';
export const MAP_COLOR_GROUP = 'Цвета карты';
export const ICON_COLOR_GROUP = 'Цвета иконок';
export const CHART_COLOR_GROUP = 'Цвета графиков';

// ============================================================================
// Доставка в DOM
// ============================================================================

/**
 * Строка цвета для `style`, `fill`, `stroke`: ссылка на CSS-переменную параметра.
 *
 * Интерфейсные цвета хранятся в переменной тройкой (их значения по умолчанию выписывает в :root
 * tailwind.config.js), остальные — hex, а значение по умолчанию стоит запасным прямо в `var()`:
 * пока правки нет, переменная не задана и берётся он. Так у цвета карты или графика нет второй
 * копии значения по умолчанию где-то в CSS.
 *
 * `alpha` — фиксированная прозрачность: то, что раньше писали как `${hex}20`.
 */
export function cssColor(param: ColorParam, alpha?: number): string {
  const name = colorCssVar(param.key);
  if (isRgbTripleColorKey(param.key)) {
    return alpha === undefined ? `rgb(var(${name}))` : `rgb(var(${name}) / ${alpha})`;
  }
  const ref = `var(${name}, ${param.default})`;
  return alpha === undefined ? ref : `color-mix(in srgb, ${ref} ${alpha * 100}%, transparent)`;
}

/** Прозрачность, которую давал hex-суффикс: `20` → 32/255. Держит вид байт в байт. */
export const HEX_ALPHA_20 = 0x20 / 255;
export const HEX_ALPHA_10 = 0x10 / 255;
export const HEX_ALPHA_15 = 0x15 / 255;

// ============================================================================
// Интерфейс: шесть шкал Tailwind и дополнительные оттенки
// ============================================================================

interface ScaleMeta {
  section: string;
  hint: string;
  /** Роль ступени — для подписи в редакторе. Ступени без роли подписаны по светлоте. */
  roles: Partial<Record<number, string>>;
}

const SCALE_META: Record<UiScaleName, ScaleMeta> = {
  ink: {
    section: 'Нейтральная (ink)',
    hint:
      'Ею же стали gray, slate, zinc, neutral, stone Tailwind и все cyber-gray/surface/edge/content: ' +
      'правка перекрашивает текст, панели и границы всего интерфейса.',
    roles: {
      50: 'основной текст',
      100: 'яркий текст',
      200: 'вторичный текст',
      300: 'приглушённый текст',
      400: 'бледный текст',
      500: 'комментарий Dracula',
      600: 'сильная граница',
      700: 'граница, приподнятое',
      750: 'поверхность 4 — наведение',
      800: 'поверхность 3 — карточка',
      850: 'поверхность 2 — панель',
      900: 'фон под картой',
      925: 'поверхность 1',
      950: 'подложка страницы',
    },
  },
  mint: {
    section: 'Акцент (mint)',
    hint: 'Ею же стали green, emerald, lime, teal Tailwind, cyber-green, accent и success.',
    roles: { 300: 'акцент при наведении', 400: 'акцент, успех', 500: 'акцент при нажатии' },
  },
  azure: {
    section: 'Информация (azure)',
    hint: 'Ею же стали cyan, blue, sky Tailwind, cyber-blue и info.',
    roles: { 300: 'голубой Dracula', 400: 'информация', 500: 'голубой Industry Idle, кольцо фокуса' },
  },
  rose: {
    section: 'Опасность (rose)',
    hint: 'Ею же стали red, rose, pink Tailwind, cyber-red и danger.',
    roles: { 400: 'опасность', 500: 'красный Industry Idle' },
  },
  amber: {
    section: 'Предупреждение (amber)',
    hint: 'Ею же стали yellow, amber, orange Tailwind, cyber-yellow и warning.',
    roles: { 300: 'предупреждение', 500: 'оранжевый Industry Idle' },
  },
  violet: {
    section: 'Особое (violet)',
    hint: 'Ею же стали indigo, purple, violet, fuchsia Tailwind и cyber-purple.',
    roles: { 400: 'особое, престиж', 500: 'фиолетовый темнее' },
  },
};

function stepLabel(step: number, role: string | undefined): string {
  const tone = role ?? (step < 300 ? 'светлый оттенок' : step > 500 ? 'тёмный оттенок' : 'оттенок');
  return `${step} — ${tone}`;
}

type ScaleParams<S extends UiScaleName> = { readonly [K in UiStep<S>]: ColorParam };

function defineScale<S extends UiScaleName>(scale: S): ScaleParams<S> {
  const meta = SCALE_META[scale];
  const out: Record<number, ColorParam> = {};
  // Object.entries отдаёт числовые ключи по возрастанию — редактор покажет шкалу от светлого.
  for (const [stepKey, hex] of Object.entries(UI_SCALES[scale] as Readonly<Record<number, string>>)) {
    const step = Number(stepKey);
    out[step] = defineColor({
      key: uiScaleKey(scale, step),
      group: UI_COLOR_GROUP,
      section: meta.section,
      label: stepLabel(step, meta.roles[step]),
      hint: meta.hint,
      default: hex,
    });
  }
  return out as ScaleParams<S>;
}

/** Ступени шкал интерфейса: `UI_COLOR.mint[400]`. */
export const UI_COLOR = {
  ink: defineScale('ink'),
  mint: defineScale('mint'),
  azure: defineScale('azure'),
  rose: defineScale('rose'),
  amber: defineScale('amber'),
  violet: defineScale('violet'),
} as const;

const EXTRA_META: Record<UiExtraName, { label: string; hint: string }> = {
  accent_light: {
    label: 'Основная кнопка: наведение',
    hint: 'Верх градиента основной кнопки под курсором.',
  },
  info_light: {
    label: 'Информационная кнопка: наведение',
    hint: 'Верх градиента информационной кнопки под курсором.',
  },
  danger_light: {
    label: 'Светло-красный',
    hint: 'Верх градиента кнопки опасности, «плохо» в анализе цепочек, очень высокая опасность галактики.',
  },
  danger_lighter: {
    label: 'Кнопка опасности: наведение',
    hint: 'Верх градиента кнопки опасности под курсором.',
  },
  yellow: {
    label: 'Жёлтый',
    hint: '«Средне» в оценке эффективности и опасности галактики, энергия в графиках.',
  },
  lime: {
    label: 'Лайм',
    hint: '«Хорошо» в оценке эффективности, низкая опасность галактики.',
  },
  pink: {
    label: 'Розовый',
    hint: 'Пластик в графике производства.',
  },
};

/** Оттенки вне шкал (см. UI_EXTRAS в palette.defaults.js). */
export const UI_EXTRA = Object.fromEntries(
  (Object.entries(UI_EXTRAS) as Array<[UiExtraName, string]>).map(([name, hex]) => [
    name,
    defineColor({
      key: uiExtraKey(name),
      group: UI_COLOR_GROUP,
      section: 'Дополнительные оттенки',
      label: EXTRA_META[name].label,
      hint: EXTRA_META[name].hint,
      default: hex,
    }),
  ]),
) as Readonly<Record<UiExtraName, ColorParam>>;

// ----------------------------------------------------------------------------
// Наборы цветов вне шкал (см. UI_SETS в palette.defaults.js)
// ----------------------------------------------------------------------------

type SetMeta<S extends UiSetName> = { section: string; labels: Record<keyof UiSets[S] & string, string> };

const SET_META: { [S in UiSetName]: SetMeta<S> } = {
  placement: {
    section: 'Окно размещения здания',
    labels: {
      good: 'Хорошее место: заголовок и кнопка',
      bonus: 'Подложка бонуса',
      penalty: 'Подложка штрафа и запрета',
      caution: 'Подложка предупреждения',
      note: 'Подложка подсказки',
      disabled_bg: 'Кнопка «нельзя»: фон',
      disabled_text: 'Кнопка «нельзя»: текст',
    },
  },
  signal: {
    section: 'Сигналы',
    labels: { lucky_find: 'Счастливая находка', time_warp: 'Искривление времени' },
  },
  galaxy_feature: {
    section: 'Особенности галактик',
    labels: {
      black_hole: 'Чёрная дыра',
      nebula: 'Туманность',
      quasar: 'Квазар',
      ruins: 'Руины',
      none: 'Без особенностей',
    },
  },
  rarity: {
    section: 'Редкость артефактов',
    labels: {
      common: 'Обычный',
      rare: 'Редкий',
      epic: 'Эпический',
      legendary: 'Легендарный',
      mythic: 'Мифический',
    },
  },
  pnl: {
    section: 'Прибыль и убытки',
    labels: { profit: 'Плитка баланса: прибыль', loss: 'Плитка баланса: убыток' },
  },
};

function defineSet<S extends UiSetName>(set: S): { readonly [K in keyof UiSets[S]]: ColorParam } {
  const meta = SET_META[set] as SetMeta<UiSetName> & { labels: Record<string, string> };
  const out: Record<string, ColorParam> = {};
  for (const [name, hex] of Object.entries(UI_SETS[set] as Readonly<Record<string, string>>)) {
    out[name] = defineColor({
      key: uiSetKey(set, name),
      group: UI_COLOR_GROUP,
      section: meta.section,
      label: meta.labels[name] ?? name,
      default: hex,
    });
  }
  return out as { readonly [K in keyof UiSets[S]]: ColorParam };
}

/** Цвета вне шкал по разделам: `UI_SET.rarity.epic`. */
export const UI_SET = {
  placement: defineSet('placement'),
  signal: defineSet('signal'),
  galaxy_feature: defineSet('galaxy_feature'),
  rarity: defineSet('rarity'),
  pnl: defineSet('pnl'),
} as const;

// ============================================================================
// Карта (pixi)
// ============================================================================

/*
 * Канвас карты не читает CSS, поэтому его палитра — отдельные параметры, а не ступени шкал:
 * раньше это были литералы в themeColors.ts, «зеркало» index.css, которое держали в
 * согласии руками. Своя ручка ещё и честнее: сетка карты (#4f515c) ни с одной ступенью не
 * совпадала никогда.
 */
const mapColor = (name: string, label: string, hint: string, def: string) =>
  defineColor({ key: `color.map.${name}`, group: MAP_COLOR_GROUP, label, hint, default: def });

export const MAP_COLOR = {
  backdrop: mapColor(
    'backdrop',
    'Фон вокруг поля',
    'Космос за краем поля и подложка под канвасом. В стилях HUD за полем — подложка стиля (вкладка «Интерфейс»).',
    '#1e1f28',
  ),
  surface: mapColor(
    'surface',
    'Поверхность поля',
    'Фон под клетками и заливка пустой клетки, пока нет текстуры грунта.',
    '#282a36',
  ),
  grid: mapColor('grid', 'Линии сетки', 'Контуры клеток и неактивные обводки.', '#4f515c'),
  green: mapColor(
    'green',
    'Зелёный — база, норма',
    'База и её маркер, зона энергосети, полоса эффективности «норма», поток между зданиями, улучшенное здание.',
    '#3ee07f',
  ),
  blue: mapColor(
    'blue',
    'Голубой — здания, стройка',
    'Заливка и обводка зданий, дуга стройки, поток со склада, щит, зона логистики, часть звёзд фона.',
    '#8be9fd',
  ),
  red: mapColor(
    'red',
    'Красный — тревога, нехватка',
    'Урон по базе, выключенное здание, заводу не хватает входа, сломанный щит.',
    '#ff5555',
  ),
  yellow: mapColor(
    'yellow',
    'Жёлтый — подсветка, энергия',
    'Подсветка здания, поток энергии, штраф логистики, ремонт, заголовки витрины.',
    '#ffb86c',
  ),
  text: mapColor(
    'text',
    'Подписи и значки',
    'Значки зданий, числа на клетках, уровень здания, звёзды фона.',
    '#f8f8f2',
  ),
  purple: mapColor('purple', 'Фиолетовый — на склад', 'Поток продукции на склад.', '#bd93f9'),
} as const;

// ============================================================================
// Значки
// ============================================================================

/*
 * Цвета значков, у которых цвет и есть смысл (точки статуса, ✅/❌, ▲/▼). Своя плоская палитра
 * Industry Idle, а не ступени шкал, — с ними почти ничего не совпадает. В DOM идут через
 * `var(--c-icon-*)`: карта эмодзи (emojiMap.ts) собирается один раз при загрузке модуля, и
 * иначе правка не дошла бы до неё без перезагрузки.
 */
const iconColor = (name: string, label: string, def: string) =>
  defineColor({ key: `color.icon.${name}`, group: ICON_COLOR_GROUP, label, default: def });

export const ICON_COLOR = {
  green: iconColor('green', 'Зелёный: галочки, рост, точки', '#2ecc71'),
  red: iconColor('red', 'Красный: крестики, тревога, падение', '#e74c3c'),
  orange: iconColor('orange', 'Оранжевый: предупреждения, кубок, бронза', '#f39c12'),
  yellow: iconColor('yellow', 'Жёлтый: золото, жёлтые точки', '#f1c40f'),
  blue: iconColor('blue', 'Синий: синие точки и ромбы', '#3aa1e0'),
  white: iconColor('white', 'Белая точка', '#e8e6e3'),
  grey: iconColor('grey', 'Серый: серебро, белый квадрат', '#8b8d84'),
  dark: iconColor('dark', 'Чёрная точка', '#55574f'),
} as const;

// ============================================================================
// Графики
// ============================================================================

const chartColor = (name: string, label: string, hint: string | undefined, def: string) =>
  defineColor({ key: `color.chart.${name}`, group: CHART_COLOR_GROUP, label, hint, default: def });

/*
 * Порядок серий — решение про графики, а не про интерфейс: соседние сектора должны различаться
 * даже когда их десять, поэтому оттенки идут по кругу, а не по яркости. Отсюда свои параметры,
 * хотя почти каждый цвет совпадает с какой-нибудь ступенью шкалы.
 */
const SERIES_DEFAULTS = [
  '#3ee07f', // зелёный
  '#8be9fd', // голубой
  '#ffb86c', // оранжевый
  '#ff5555', // красный
  '#bd93f9', // фиолетовый
  '#f1fa8c', // жёлтый
  '#ff79c6', // розовый
  '#a1e245', // лайм
  '#3dc5de', // бирюзовый
  '#a370ef', // индиго
] as const;

export const CHART_COLOR = {
  axis: chartColor('axis', 'Оси и подписи делений', undefined, '#7f849f'),
  grid: chartColor('grid', 'Линии сетки', undefined, '#3d3f4e'),
  series: SERIES_DEFAULTS.map((hex, i) =>
    chartColor(
      `series_${i + 1}`,
      i === 0 ? 'Серия 1 — и одиночная линия' : `Серия ${i + 1}`,
      i === 0 ? 'Первый сектор круговых диаграмм и цвет графика с одной линией.' : undefined,
      hex,
    ),
  ),
} as const;
