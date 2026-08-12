import * as PIXI from 'pixi.js';
import { THEME_COLORS } from '../../core/constants/themeColors';
import type { GridGeometry } from '../../core/math/hexGeometry';
import { CELL, cellCenterIn } from '../../core/math/hexLayout';

/* ==========================================================================
   ГРУНТ ПОД КЛЕТКАМИ

   ЗАЧЕМ
   Раньше пустая клетка была просто прямоугольником `cyberDark` с альфой 0.4 поверх такого же
   тёмного фона поля — карта читалась как разлинованная пустота. Подложка даёт клетке фактуру,
   а зазор между клетками (GAP = 1 px в hexLayout) остаётся незакрашенным, и сквозь него
   просвечивает фон поля — он и разделяет плитки, отдельной сетки линий рисовать не нужно.

   ПОЧЕМУ АРТ ОБРЕЗАЕТСЯ В КОДЕ
   Тайл приходит от художника как квадратный холст с большими прозрачными полями и самим
   камнем по центру. Если натянуть файл целиком, «клеткой» окажутся поля, а рисунок съёжится
   до трети. Поэтому при загрузке ищем bounding box непрозрачных пикселей и дальше работаем
   только с ним. Заодно это освобождает от требования «отдай ровно в размер клетки»: художник
   меняет поля как удобно, код всё равно посадит рисунок на клетку.

   ПОЧЕМУ ВЫСОТА НЕ РАВНА ШИРИНЕ
   У тайла есть «торец» — тёмная полоса снизу, изображающая толщину плиты. Верхняя грань
   квадратная и ложится ровно на клетку, а торец должен свисать НИЖЕ неё, иначе объём
   пропадает. Поэтому спрайт крепится за верхний край клетки (anchor 0.5, 0), ширина равна
   стороне клетки, а высота считается из пропорций обрезанного арта. Свисающий торец заходит
   на клетку следующего ряда — значит нижние ряды должны рисоваться ПОВЕРХ верхних, и слой
   собирается в порядке возрастания y.
   ========================================================================== */

/**
 * Файл лежит в public/, поэтому путь абсолютный от корня сайта.
 * Холст 1024×1024, сам арт — 502×562 по центру: верхняя грань 502×502 плюс торец в 60 px.
 */
const TERRAIN_URL = '/tiles/tile_sand1.png';

/**
 * Ниже этой альфы пиксель считается полем, а не рисунком: у сглаженного края тайла есть
 * длинный хвост почти прозрачных пикселей, и порог в ноль растянул бы bounding box обратно
 * почти на весь холст.
 */
const ALPHA_CUTOFF = 8;

export type TerrainTile = {
  texture: PIXI.Texture;
  /** Высота обрезанного арта, делённая на ширину. Ширину задаёт клетка, высоту — эта доля. */
  aspect: number;
};

let cached: TerrainTile | null = null;
let inFlight: Promise<TerrainTile | null> | null = null;

/** Обрезка прозрачных полей. null — если картинка пустая или canvas недоступен. */
function trimTransparent(img: HTMLImageElement): { canvas: HTMLCanvasElement; aspect: number } | null {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) return null;

  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  // willReadFrequently: единственное, что мы делаем с этим холстом, — читаем пиксели.
  const srcCtx = src.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return null;
  srcCtx.drawImage(img, 0, 0);

  const { data } = srcCtx.getImageData(0, 0, w, h);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] <= ALPHA_CUTOFF) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = bw;
  out.height = bh;
  const outCtx = out.getContext('2d');
  if (!outCtx) return null;
  outCtx.drawImage(src, minX, minY, bw, bh, 0, 0, bw, bh);
  return { canvas: out, aspect: bh / bw };
}

/** Загруженный тайл или null, пока картинка не декодирована (либо файла нет). */
export function getTerrainTile(): TerrainTile | null {
  return cached;
}

/**
 * Грузит тайл один раз за сессию. Отсутствие файла — не ошибка: слой просто останется
 * пустым, и карта выглядит как до подложки.
 */
export function loadTerrainTile(): Promise<TerrainTile | null> {
  if (cached) return Promise.resolve(cached);
  if (inFlight) return inFlight;

  inFlight = (async () => {
    const img = new Image();
    img.src = TERRAIN_URL;
    try {
      await img.decode();
    } catch {
      return null;
    }
    const trimmed = trimTransparent(img);
    if (!trimmed) return null;

    const texture = PIXI.Texture.from(trimmed.canvas);
    /*
     * Мипмапы обязательны: клетка занимает 48 px при zoom 1 и всего ~14 px при ZOOM_MIN,
     * а исходник — пятисотпиксельный. Без них при отдалении пойдёт рябь и муар на песке.
     * Генерацию делает pixi при загрузке текстуры на GPU, вручную дёргать updateMipmaps
     * не нужно — источник ещё ни разу не загружался.
     */
    texture.source.autoGenerateMipmaps = true;
    texture.source.style.scaleMode = 'linear';

    cached = { texture, aspect: trimmed.aspect };
    return cached;
  })();

  return inFlight;
}

export type TerrainLayerOptions = {
  geometry: GridGeometry;
  width: number;
  height: number;
  worldW: number;
  worldH: number;
};

/**
 * Ключ состояния слоя. Пересобирать спрайты дорого, а поводов ровно три: сменилась карта
 * (размер), сменилась геометрия, доехала текстура. Наличие текстуры входит в ключ, потому что
 * первый кадр рисуется до её декодирования.
 */
export function terrainLayerKey(opts: TerrainLayerOptions): string {
  return `${opts.geometry}|${opts.width}x${opts.height}|${cached ? 'tex' : 'none'}`;
}

/**
 * Собирает статический слой подложки: фон поля + по спрайту на клетку.
 *
 * Слой строится ОДИН раз на карту, а не в кадровом цикле: спрайты не двигаются и не меняют
 * текстуру, поэтому pixi схлопывает их в один batch. На квадратной карте 200×200 это 40 000
 * спрайтов — много по памяти, но по кадру бесплатно, пока слой помечен render group.
 */
export function buildTerrainLayer(layer: PIXI.Container, opts: TerrainLayerOptions): void {
  for (const child of layer.removeChildren()) child.destroy({ children: true });

  /*
   * Фон поля. Раньше его рисовал общий Graphics сетки первым же вызовом, но подложка обязана
   * лежать НАД фоном и ПОД заливками клеток, а всё это было в одном объекте. Теперь фон —
   * первый ребёнок слоя подложки, и порядок задан структурой, а не порядком вызовов.
   */
  const bg = new PIXI.Graphics();
  bg.rect(0, 0, opts.worldW, opts.worldH).fill({ color: THEME_COLORS.cyberDark, alpha: 1 });
  layer.addChild(bg);

  const tile = cached;
  // Тайл нарисован под квадратную клетку; на гексовых картах подложки просто нет.
  if (!tile || opts.geometry !== 'square') return;

  const spriteH = CELL * tile.aspect;
  // y снаружи: нижние ряды добавляются позже и перекрывают торец верхних (см. шапку файла).
  for (let y = 0; y < opts.height; y++) {
    for (let x = 0; x < opts.width; x++) {
      const { px, py } = cellCenterIn('square', x, y);
      const sprite = new PIXI.Sprite(tile.texture);
      sprite.anchor.set(0.5, 0);
      sprite.position.set(px, py - CELL / 2);
      sprite.width = CELL;
      sprite.height = spriteH;
      layer.addChild(sprite);
    }
  }
}
