/**
 * ВНЕШНИЙ ВИД ТАЙЛОВ КАРТЫ: ЧИСТЫЙ СЛОЙ.
 *
 * ЗАЧЕМ. Как выглядит клетка — картинка, размер, сдвиг, прозрачность — раньше было
 * рассыпано по FactoryGrid магическими числами (`CELL * 0.6`, `HEX_SIZE * 0.8`) и жёстко
 * зашитыми путями к файлам. Любая правка требовала программиста и деплоя. Теперь это ДАННЫЕ:
 * значения по умолчанию лежат здесь, отличия от них — в общей таблице на сервере
 * (server/tile-visuals.js), править их может администратор из панели, и правка мгновенно
 * применяется у всех игроков.
 *
 * ЕДИНИЦА ИЗМЕРЕНИЯ — КЛЕТКА, А НЕ ПИКСЕЛИ. `scale` — доля клетки по узкой стороне рисунка,
 * `offsetX/Y` — сдвиг от центра клетки в тех же долях. Так одна и та же настройка одинаково
 * работает на квадратной и гексовой карте и не разъезжается при смене зума: пиксельный
 * размер клетки — деталь рендера, которой админке знать незачем.
 *
 * ПЕРЕКРЫТИЯ РАЗРЕШЕНЫ СОЗНАТЕЛЬНО. scale > 1 и большой сдвиг выведут рисунок за клетку —
 * это не ошибка, а инструмент: высокий газовый фонтан должен наезжать на соседний ряд.
 * Порядок перекрытия задаёт рендер (нижние ряды поверх верхних), см. FactoryGrid.
 */

/**
 * Что настраиваем: здание, месторождение и служебный значок — это КЛЕТКИ карты, `icon` —
 * иконка интерфейса (верхнее меню, левый рельс, панели). У них общий формат записи, потому
 * что настраивается одно и то же: чем рисовать, какого размера, какого цвета.
 */
export type TileVisualKind = 'building' | 'deposit' | 'special' | 'icon';

export interface TileVisual {
  /** URL картинки-подмены или null — рисуем глиф набора иконок. */
  art: string | null;
  /**
   * Другой значок из набора вместо штатного (например «bolt» вместо «gas»). Действует, когда
   * картинка не назначена: art важнее, он и есть полная замена.
   */
  glyph: string | null;
  /** Цвет значка (#rgb или #rrggbb) или null — цвет берётся из темы, как раньше. */
  color: string | null;
  /** Доля клетки по узкой стороне рисунка. */
  scale: number;
  /** Сдвиг от центра клетки в долях клетки: + вправо, + вниз. */
  offsetX: number;
  offsetY: number;
  /** Множитель прозрачности поверх той, что рендер считает сам (остаток жилы, пауза, стройка). */
  opacity: number;
  /** Не рисовать эту иконку вовсе. */
  hidden: boolean;
}

/** Границы значений. Дублируются на сервере — там они и решают (server/tile-visuals.js). */
/** Имя значка из набора: имена Material Icons и наши алиасы — латиница с подчёркиваниями. */
export const GLYPH_NAME_RE = /^[A-Za-z0-9_]{1,64}$/;

/** Цвет: только короткая и полная шестнадцатеричная запись — её понимают и CSS, и pixi. */
export const COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const TILE_VISUAL_LIMITS = Object.freeze({
  scaleMin: 0.05,
  scaleMax: 6,
  offsetMax: 4,
  opacityMin: 0.02,
  opacityMax: 1,
});

/** Ключ записи. Формат общий с сервером и с базой: `deposit:oil`, `building:base`. */
export function tileVisualKey(kind: TileVisualKind, id: string): string {
  return `${kind}:${id}`;
}

/*
 * Ключ клетки — латиница: это идентификаторы из данных игры. Ключ иконки интерфейса — то,
 * что компонент передаёт в GameIcon, а там встречаются и эмодзи («⚡»), и имена («grid_view»),
 * поэтому для них допускается любой набор символов без пробелов.
 */
const KEY_RE = /^(?:(building|deposit|special):([a-z0-9_]{1,64})|(icon):(\S{1,64}))$/u;

export function parseTileVisualKey(key: string): { kind: TileVisualKind; id: string } | null {
  const m = KEY_RE.exec(key);
  if (!m) return null;
  return m[1]
    ? { kind: m[1] as TileVisualKind, id: m[2] }
    : { kind: 'icon', id: m[4] };
}

/**
 * Служебные значки, которые рендер кладёт поверх клетки. Ключи фиксированы: их рисует код,
 * а не данные игры, поэтому список живёт рядом со значениями по умолчанию.
 */
export const TILE_SPECIALS = [
  { id: 'base', label: 'База игрока', glyph: '🏠' },
  { id: 'ruin', label: 'Трещины на разрушенном здании', glyph: 'broken_image' },
  { id: 'deposit_exhausted', label: 'Выработанная жила', glyph: 'broken_image' },
  { id: 'power_source', label: 'Источник энергии', glyph: '⚡' },
  { id: 'power_starved', label: 'Турелям не хватает энергии', glyph: '⚡' },
  { id: 'warning', label: 'Предупреждение на клетке', glyph: '⚠' },
  { id: 'evolution', label: 'Звезда эволюции здания', glyph: '⭐' },
  { id: 'paused', label: 'Здание на паузе', glyph: '⏸️' },
  { id: 'logistics', label: 'Логистический хаб', glyph: '📦' },
] as const;

export type TileSpecialId = (typeof TILE_SPECIALS)[number]['id'];

/** Базовый вид: ничего не подменяем, ничего не двигаем. */
export const NEUTRAL_VISUAL: TileVisual = Object.freeze({
  art: null,
  glyph: null,
  color: null,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  opacity: 1,
  hidden: false,
});

/**
 * Размер по умолчанию по типу иконки — ровно те доли клетки, которыми рисовал прежний код
 * (здание CELL*0.6, месторождение CELL*0.5). Менять их здесь означает менять вид карты у всех,
 * кто ничего не настраивал.
 */
const KIND_SCALE: Record<TileVisualKind, number> = {
  building: 0.6,
  deposit: 0.5,
  special: 0.3,
  // Иконка интерфейса не привязана к клетке: её размер задаёт вёрстка, а настройка его
  // домножает. Поэтому единица — «как в вёрстке», а не доля чего-то.
  icon: 1,
};

/**
 * Штатный размер картинки. Единица у картинки и у значка РАЗНАЯ: у значка это доля клетки,
 * у картинки — холст художника, калиброванный по плитке грунта (см. terrainArtFrame).
 * Поэтому единица и означает «как нарисовано», а подгонять каждый файл руками не нужно.
 */
const ART_SCALE = 1;

/**
 * Размер, с которого начинают, когда у тайла появляется или пропадает картинка. Без него
 * снятая картинка оставляла бы значку размер в единицах холста (вдвое крупнее, чем нужно),
 * а поставленная — размер в единицах клетки (вдвое мельче).
 */
export function defaultScale(key: string, hasArt: boolean): number {
  if (hasArt) return ART_SCALE;
  const parsed = parseTileVisualKey(key);
  return parsed ? KIND_SCALE[parsed.kind] : 1;
}

/** Отдельные значения по умолчанию: служебные значки и тайлы, нарисованные художником. */
const SEEDED: Record<string, Partial<TileVisual>> = {
  /*
   * Арт месторождений: файлы лежат в public/tiles. Размер 1 — и есть штатный: ассеты
   * нарисованы на том же холсте, что и плитка грунта, поэтому единица означает «холст лёг
   * на клетку так, как задумал художник». Калибровать каждый файл руками не нужно, и
   * прозрачные поля для этого обязаны сохраняться (см. шапку tileArt.ts).
   */
  'deposit:oil': { art: '/tiles/tile_oil_lake.webp', scale: 1 },
  'deposit:chrome': { art: '/tiles/tile_chrome.webp', scale: 1 },
  'deposit:natural_gas': { art: '/tiles/tile_sand_gas.webp', scale: 1 },

  'special:base': { scale: 0.62 },
  'special:ruin': { scale: 0.55 },
  'special:deposit_exhausted': { scale: 0.5, opacity: 0.3 },
  'special:power_source': { scale: 0.375 },
  'special:power_starved': { scale: 0.29 },
  'special:warning': { scale: 0.29 },
  'special:evolution': { scale: 0.27 },
  'special:paused': { scale: 0.27 },
  'special:logistics': { scale: 0.375 },
};

/**
 * Наши плитки переехали из PNG в WebP: 377 → 52 КБ (аудит 12.2026, п. 85). Правки администратора
 * хранятся ЦЕЛИКОМ, вместе с адресом картинки, — и в базе, и в истории наборов, и в выгруженных
 * файлах, — поэтому прежний адрес переводится при чтении. Без этого у сервера, где хоть раз
 * подвинули нефть, она осталась бы без картинки. Список закрытый: чужой PNG с похожим именем
 * администратор мог положить сам.
 */
const MOVED_TO_WEBP = /^\/tiles\/(tile_sand1|tile_oil_lake|tile_chrome|tile_sand_gas)\.png$/;

export function currentArtUrl(url: string): string {
  return url.replace(MOVED_TO_WEBP, '/tiles/$1.webp');
}

/**
 * Цвет из настройки в число для pixi (`0xrrggbb`). null — цвет не задан, рендер берёт свой.
 * Короткая запись (#abc) разворачивается, потому что parseInt по ней дал бы совсем другой цвет.
 */
export function colorToNumber(color: string | null | undefined): number | null {
  if (!color || !COLOR_RE.test(color)) return null;
  const hex = color.slice(1);
  const full = hex.length === 3 ? hex.replace(/(.)/g, '$1$1') : hex;
  return Number.parseInt(full, 16);
}

/** Вид тайла «как задумано в коде», без правок администратора. */
export function defaultTileVisual(key: string): TileVisual {
  const parsed = parseTileVisualKey(key);
  const base: TileVisual = {
    ...NEUTRAL_VISUAL,
    scale: parsed ? KIND_SCALE[parsed.kind] : 1,
  };
  const seed = SEEDED[key];
  return seed ? { ...base, ...seed } : base;
}

/** Приводит присланные значения к допустимым. Клиентская страховка — сервер проверяет сам. */
export function normalizeTileVisual(raw: Partial<TileVisual> | null | undefined, fallback: TileVisual): TileVisual {
  const num = (value: unknown, min: number, max: number, def: number) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
  };
  const L = TILE_VISUAL_LIMITS;
  const glyph = typeof raw?.glyph === 'string' && GLYPH_NAME_RE.test(raw.glyph) ? raw.glyph : null;
  const color = typeof raw?.color === 'string' && COLOR_RE.test(raw.color) ? raw.color : null;
  return {
    art: typeof raw?.art === 'string' && raw.art.trim() !== '' ? currentArtUrl(raw.art) : null,
    glyph,
    color,
    scale: num(raw?.scale, L.scaleMin, L.scaleMax, fallback.scale),
    offsetX: num(raw?.offsetX, -L.offsetMax, L.offsetMax, fallback.offsetX),
    offsetY: num(raw?.offsetY, -L.offsetMax, L.offsetMax, fallback.offsetY),
    opacity: num(raw?.opacity, L.opacityMin, L.opacityMax, fallback.opacity),
    hidden: raw?.hidden === true,
  };
}

/** Весь набор разом: сервер мог отдать запись, которую клиент этой версии не знает. */
export function normalizeTileVisuals(
  raw: Readonly<Record<string, Partial<TileVisual>>> | null | undefined,
): Record<string, TileVisual> {
  const out: Record<string, TileVisual> = {};
  for (const [key, value] of Object.entries(raw ?? {})) {
    out[key] = normalizeTileVisual(value, defaultTileVisual(key));
  }
  return out;
}

/**
 * Итоговый вид тайла: значение по умолчанию, поверх него — правка администратора.
 * Правка хранится ЦЕЛИКОМ (все поля), а не патчем: иначе смена значения по умолчанию в коде
 * незаметно поехала бы у тех, кто настраивал соседнее поле.
 */
export function resolveTileVisual(
  key: string,
  overrides: Readonly<Record<string, TileVisual>>,
): TileVisual {
  const override = overrides[key];
  return override ?? defaultTileVisual(key);
}

/** Отличается ли настройка от значения по умолчанию — по этому признаку её и сохраняем. */
export function isDefaultVisual(key: string, visual: TileVisual): boolean {
  const def = defaultTileVisual(key);
  return (
    visual.art === def.art &&
    visual.glyph === def.glyph &&
    visual.color === def.color &&
    Math.abs(visual.scale - def.scale) < 1e-4 &&
    Math.abs(visual.offsetX - def.offsetX) < 1e-4 &&
    Math.abs(visual.offsetY - def.offsetY) < 1e-4 &&
    Math.abs(visual.opacity - def.opacity) < 1e-4 &&
    visual.hidden === def.hidden
  );
}

/**
 * Все картинки, которые понадобятся рендеру: и заданные администратором, и «зашитые»
 * значения по умолчанию. Отдельная функция, потому что дефолтный арт тоже нужно грузить,
 * но только если правка его не отменила (art: null у переопределённого ключа).
 */
export function collectArtUrls(overrides: Readonly<Record<string, TileVisual>>): string[] {
  const urls = new Set<string>();
  for (const [key, seed] of Object.entries(SEEDED)) {
    if (!seed.art) continue;
    if (key in overrides) continue;
    urls.add(seed.art);
  }
  for (const visual of Object.values(overrides)) {
    if (visual.art) urls.add(visual.art);
  }
  return [...urls];
}

/** Только отличия от значений по умолчанию — ровно это уходит на сервер и хранится в базе. */
export function collectOverrides(
  visuals: Readonly<Record<string, TileVisual>>,
): Record<string, TileVisual> {
  const out: Record<string, TileVisual> = {};
  for (const [key, visual] of Object.entries(visuals)) {
    if (!parseTileVisualKey(key)) continue;
    if (isDefaultVisual(key, visual)) continue;
    out[key] = visual;
  }
  return out;
}
