/**
 * ОФОРМЛЕНИЕ ИНТЕРФЕЙСА (HUD) КАК ПАРАМЕТРЫ РЕДАКТОРА (bigplan 53).
 *
 * Стиль выбирает администратор во вкладке «Интерфейс» редактора игры, и он один на всех игроков:
 * правка доезжает до открытых вкладок по SSE, как любой параметр (tuning.ts).
 *
 * КАК СТИЛЬ ДОХОДИТ ДО ЭКРАНА. App ставит `data-hud="<стиль>"` на <body> и туда же — нейтральную
 * шкалу `--c-ink-*` стиля (см. hudInkRamp). Именно на <body>, а не на корень приложения: модалки
 * рисуются порталом прямо в body, и на корне они остались бы серыми Dracula посреди синего HUD.
 * Правки шкалы ink из вкладки «Цвета» стоят на <html> — ниже по дереву их перекрывает шкала стиля,
 * поэтому они видны только в классическом стиле. Это сознательно: у стиля своя гамма, и правится
 * она здесь же, четырьмя опорными цветами, а не четырнадцатью ступенями.
 *
 * ПОЧЕМУ ЧЕТЫРЕ ОПОРЫ, А НЕ ШКАЛА. Первая попытка красила HUD точечно: `!important` поверх
 * инлайновых стилей шапки, рельса и панели. Всё, что внутри панели (стройка, инспектор, рынок),
 * оставалось серым, а каждая новая панель требовала своей заплатки. Подмена шкалы перекрашивает
 * разом все ~4000 классов Tailwind, которые на неё ссылаются.
 */

import { defineColor, defineNumber, defineText, type ColorParam } from './tuning';

export const INTERFACE_GROUP = 'Интерфейс';

// ============================================================================
// Стиль
// ============================================================================

/** classic — прежний плоский вид в духе Industry Idle; остальные — HUD по референсам. */
export const UI_STYLES = ['command', 'atlas', 'steel', 'classic'] as const;
export type UiStyle = (typeof UI_STYLES)[number];

export const UI_STYLE_LABEL: Record<UiStyle, { name: string; hint: string }> = {
  command: { name: 'Командный центр', hint: 'Тёмный терминал: сегменты, рамка вокруг карты' },
  atlas: { name: 'Экспедиционный атлас', hint: 'Стеклянные панели над космосом' },
  steel: { name: 'Стальной цех', hint: 'Металл, заклёпки, янтарные огни' },
  classic: { name: 'Классический', hint: 'Плоские панели Dracula, как раньше' },
};

export function isUiStyle(value: unknown): value is UiStyle {
  return typeof value === 'string' && (UI_STYLES as readonly string[]).includes(value);
}

export const UI_STYLE = defineText({
  key: 'ui.style',
  group: INTERFACE_GROUP,
  section: 'Стиль интерфейса',
  label: 'Оформление HUD',
  hint: 'command — командный центр, atlas — экспедиционный атлас, steel — стальной цех, classic — прежний плоский вид.',
  default: 'command',
});

/** Действующий стиль: неизвестное значение (опечатка в импорте, стиль из будущей версии) — по умолчанию. */
export function readUiStyle(): UiStyle {
  const raw = UI_STYLE.get();
  return isUiStyle(raw) ? raw : 'command';
}

// ============================================================================
// Фоновое изображение
// ============================================================================

export const UI_BACKGROUND_IMAGE = defineText({
  key: 'ui.background.image',
  group: INTERFACE_GROUP,
  section: 'Фон интерфейса',
  label: 'Изображение фона',
  hint: 'Файл из загруженных ассетов. Рисуется за картой и панелями, поверх космоса стиля.',
  default: '',
});

export const UI_BACKGROUND_OPACITY = defineNumber({
  key: 'ui.background.opacity',
  group: INTERFACE_GROUP,
  section: 'Фон интерфейса',
  label: 'Непрозрачность фона',
  hint: 'Сила фонового изображения. Выше половины картинка начинает спорить с сотами.',
  default: 0.6,
  min: 0,
  max: 1,
  step: 0.05,
});

/*
 * Только собственный файл игры. Значение подставляется в `url("…")` инлайнового стиля: внешний
 * адрес означал бы запрос к чужому серверу из каждой вкладки игрока, а кавычка в значении —
 * выход из `url()`. Сервер проверяет то же самое при сохранении (server/tile-visuals.js).
 */
const OWN_ASSET_URL = /^\/(?:tiles|api\/tiles\/assets)\/[A-Za-z0-9._-]{1,120}$/;

export function isUiBackgroundUrl(value: unknown): value is string {
  return typeof value === 'string' && OWN_ASSET_URL.test(value);
}

export function readUiBackground(): { url: string; opacity: number } | null {
  const url = UI_BACKGROUND_IMAGE.get();
  return isUiBackgroundUrl(url) ? { url, opacity: UI_BACKGROUND_OPACITY.get() } : null;
}

// ============================================================================
// Цвета стилей
// ============================================================================

/** Опоры шкалы: подложка (950), панель (850), линия (600) и основной текст (50). */
export interface HudAnchors {
  base: string;
  panel: string;
  line: string;
  text: string;
}

type HudStyle = Exclude<UiStyle, 'classic'>;

const ANCHOR_META: Record<keyof HudAnchors, { label: string; hint: string }> = {
  base: { label: 'Подложка', hint: 'Самый тёмный цвет: космос за картой и фон страницы.' },
  panel: { label: 'Панели', hint: 'Заливка панелей, шапки и карточек; ступени между подложкой и панелью — поверхности.' },
  line: { label: 'Линии', hint: 'Границы и разделители. Из неё и текста строятся бледные подписи.' },
  text: { label: 'Текст', hint: 'Основной текст; вторичный и приглушённый — смесь с линией.' },
};

const DEFAULT_ANCHORS: Record<HudStyle, HudAnchors> = {
  // Командный центр: почти чёрный синий, как терминал на первом референсе.
  command: { base: '#060c17', panel: '#0e1a2a', line: '#284462', text: '#e6eef8' },
  // Атлас: на тон светлее и холоднее — стекло над космосом второго референса.
  atlas: { base: '#050b19', panel: '#10213a', line: '#2f5678', text: '#eef6ff' },
  // Стальной цех: нейтральный графит без синевы — цвет дают янтарные огни и голубое «активное».
  steel: { base: '#0c0e11', panel: '#1b1f24', line: '#3d434b', text: '#e9ecef' },
};

function defineAnchors(style: HudStyle): Record<keyof HudAnchors, ColorParam> {
  const out = {} as Record<keyof HudAnchors, ColorParam>;
  for (const name of Object.keys(ANCHOR_META) as Array<keyof HudAnchors>) {
    out[name] = defineColor({
      key: `color.hud.${style}.${name}`,
      group: INTERFACE_GROUP,
      section: `Цвета: ${UI_STYLE_LABEL[style].name}`,
      label: ANCHOR_META[name].label,
      hint: ANCHOR_META[name].hint,
      default: DEFAULT_ANCHORS[style][name],
    });
  }
  return out;
}

export const HUD_COLOR: Record<HudStyle, Record<keyof HudAnchors, ColorParam>> = {
  command: defineAnchors('command'),
  atlas: defineAnchors('atlas'),
  steel: defineAnchors('steel'),
};

export function readHudAnchors(style: HudStyle): HudAnchors {
  const p = HUD_COLOR[style];
  return { base: p.base.get(), panel: p.panel.get(), line: p.line.get(), text: p.text.get() };
}

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: string, b: string, t: number): string {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return ca.map((v, i) => Math.round(v + (cb[i] - v) * t)).join(' ');
}

/*
 * Ступень → между какими опорами и в какой доле. Повторяет устройство шкалы Dracula
 * (palette.defaults.js): 925 и 900 — между подложкой и панелью (900 — поверхность карты, она
 * СВЕТЛЕЕ 925), 800…700 — карточки, наведение и границы, 500…100 — подписи от бледной к яркой.
 */
const RAMP: ReadonlyArray<readonly [step: number, from: keyof HudAnchors, to: keyof HudAnchors, t: number]> = [
  [950, 'base', 'panel', 0],
  [925, 'base', 'panel', 1 / 3],
  [900, 'base', 'panel', 2 / 3],
  [850, 'panel', 'line', 0],
  [800, 'panel', 'line', 0.25],
  [750, 'panel', 'line', 0.45],
  [700, 'panel', 'line', 0.65],
  [600, 'line', 'text', 0],
  [500, 'line', 'text', 0.25],
  [400, 'line', 'text', 0.4],
  [300, 'line', 'text', 0.55],
  [200, 'line', 'text', 0.75],
  [100, 'line', 'text', 0.9],
  [50, 'line', 'text', 1],
];

/** Нейтральная шкала стиля: `--c-ink-<ступень>` → тройка `r g b`, как её ждут классы Tailwind. */
export function hudInkRamp(anchors: HudAnchors): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [step, from, to, t] of RAMP) out[`--c-ink-${step}`] = mix(anchors[from], anchors[to], t);
  return out;
}

// ============================================================================
// Редактор
// ============================================================================

/** Параметр живёт во вкладке «Интерфейс», а не в общих «Цветах», «Балансе» и «Текстах». */
export function isInterfaceTuningKey(key: string): boolean {
  return key.startsWith('ui.') || key.startsWith('color.hud.');
}
