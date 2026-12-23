import * as PIXI from 'pixi.js';
import { THEME_COLORS } from '../../core/constants/themeColors';
import { HEX_HEIGHT, HEX_SIZE, HEX_WIDTH, hexCenter, hexFieldOutline } from '../../core/math/hexLayout';
import { getTileArt, loadTileArt, type TileArt } from './tileArt';

/* ==========================================================================
   ГРУНТ ПОД КЛЕТКАМИ

   ЗАЧЕМ
   Раньше пустая клетка была просто прямоугольником `cyberDark` с альфой 0.4 поверх такого же
   тёмного фона поля — карта читалась как разлинованная пустота. Подложка даёт клетке фактуру,
   а зазор между клетками (GAP = 1 px в hexLayout) остаётся незакрашенным, и сквозь него
   просвечивает фон поля — он и разделяет плитки, отдельной сетки линий рисовать не нужно.

   ОБРЕЗКА И ПРОПОРЦИИ вынесены в tileArt.ts: тем же загрузчиком грузится арт месторождений.
   Подложка — единственный, кому нужна обрезка прозрачных полей (`trim: true`): её верхняя
   грань обязана лечь ровно в клетку встык с соседями, иначе между плитками пойдут щели.
   Арту месторождений обрезка, наоборот, ломала композицию, см. шапку tileArt.ts.

   ПОЧЕМУ ВЫСОТА НЕ РАВНА ШИРИНЕ
   У тайла есть «торец» — тёмная полоса снизу, изображающая толщину плиты. Верхняя грань
   ложится ровно на клетку, а торец должен свисать НИЖЕ неё, иначе объём пропадает. Свисающий
   торец заходит на клетку следующего ряда — значит нижние клетки должны рисоваться ПОВЕРХ
   верхних, и слой собирается в порядке возрастания y центра.

   ПЛИТКА — ШЕСТИУГОЛЬНИК (bigplan 50)
   Файл нарисован под квадратную клетку: верхняя грань 502×502 плюс торец. Квадратных карт
   больше нет, поэтому из файла один раз собирается гексовая плитка (hexTerrainTile): грань
   вписывается в шестиугольник, торец идёт вдоль трёх нижних рёбер. Дальше — обычные спрайты
   с одной текстурой, как и раньше: маска или заливка текстурой на каждую клетку стоили бы
   40 000 отдельных объектов на творческой карте 200×200.
   ========================================================================== */

/**
 * Файл лежит в public/, поэтому путь абсолютный от корня сайта.
 * Холст 1024×1024, сам арт — 502×562 по центру: верхняя грань 502×502 плюс торец в 60 px.
 */
export const TERRAIN_URL = '/tiles/tile_sand1.webp';

/** Поля у подложки срезаем — см. шапку файла. Экспортируется, чтобы редактор тайлов рисовал
 *  подложку превью ровно так же, как карта, а не своей копией настроек. */
export const TERRAIN_ART_OPTS = { trim: true } as const;

/**
 * Доля холста, которую занимает плитка, пока картинка грунта не декодирована. Ровно та же
 * величина, что и у файла (502 из 1024): без неё первый кадр положил бы арт месторождений
 * в другом масштабе, а через кадр он бы прыгнул.
 */
const TERRAIN_FRAME_FALLBACK = 502 / 1024;

export type TerrainTile = TileArt;

/** Загруженный тайл или null, пока картинка не декодирована (либо файла нет). */
export function getTerrainTile(): TerrainTile | null {
  return getTileArt(TERRAIN_URL, TERRAIN_ART_OPTS);
}

/** Грузит тайл один раз за сессию. Отсутствие файла — не ошибка: слой останется пустым. */
export function loadTerrainTile(): Promise<TerrainTile | null> {
  return loadTileArt(TERRAIN_URL, TERRAIN_ART_OPTS);
}

/**
 * ЕДИНИЦА МАСШТАБА ДЛЯ ВСЕГО ТАЙЛОВОГО АРТА: какую долю холста занимает плитка грунта.
 *
 * Художник рисует ассеты на том же холсте, где нарисован грунт, и в тех же координатах:
 * лужа нефти доходит до краёв плитки, газовый фонтан свисает выше неё. Значит «размер 1»
 * обязан означать «холст файла лёг на клетку так же, как холст грунта», а не «рисунок
 * растянут на клетку». Отсюда деление на эту величину в рендере: холст получается шире
 * клетки во столько раз, во сколько плитка меньше холста.
 *
 * Величина берётся из САМОЙ картинки грунта, а не зашита числом: художник поменяет поля в
 * файле — и калибровка всех остальных ассетов уедет за ним, без правки кода.
 */
export function terrainArtFrame(): number {
  return getTerrainTile()?.frame ?? TERRAIN_FRAME_FALLBACK;
}

export type TerrainLayerOptions = {
  width: number;
  height: number;
};

/**
 * Ключ состояния слоя. Пересобирать спрайты дорого, а поводов ровно два: сменилась карта
 * (размер) или доехала текстура. Наличие текстуры входит в ключ, потому что первый кадр
 * рисуется до её декодирования.
 */
export function terrainLayerKey(opts: TerrainLayerOptions): string {
  return `${opts.width}x${opts.height}|${getTerrainTile() ? 'tex' : 'none'}`;
}

/**
 * Зазор между плитками: насколько радиус плитки меньше радиуса соты. Сквозь зазор видно фон
 * поля (или торец плитки выше) — он и разделяет клетки, отдельной сетки линий не нужно.
 * 0.75 px радиуса дают ~1.3 px между плоскими сторонами, почти как прежний GAP квадратов.
 */
const TERRAIN_INSET = 0.75;

/** Насколько торец темнее грани: торец — та же текстура в тени, а не отдельный рисунок. */
const EDGE_SHADE = 0.45;

type HexTerrainTile = {
  source: TerrainTile;
  canvas: HTMLCanvasElement;
  texture: PIXI.Texture;
  /** Высота плитки с торцом, делённая на высоту грани. */
  heightRatio: number;
};

let hexTile: HexTerrainTile | null = null;

/**
 * Гексовая плитка из квадратного арта грунта (см. шапку файла). Собирается один раз на
 * загруженный тайл. Текстуру FactoryGrid уничтожает вместе с приложением при размонтировании,
 * а холст переживает — поэтому уничтоженную текстуру просто пересоздаём из того же холста.
 */
export function getHexTerrainTile(): HexTerrainTile | null {
  const tile = getTerrainTile();
  if (!tile) return null;
  if (hexTile && hexTile.source === tile) {
    if (hexTile.texture.destroyed) hexTile.texture = makeTexture(hexTile.canvas);
    return hexTile;
  }

  const faceSide = tile.canvas.width;
  // Верхняя грань файла — квадрат со стороной в ширину арта, остальное ниже — торец.
  const edgeRows = Math.max(0, tile.canvas.height - faceSide);
  // Грань вписывается в габарит соты: по ширине — сторона квадрата, по высоте — √3/2 от неё.
  const faceW = faceSide;
  const faceH = faceSide * (HEX_HEIGHT / HEX_WIDTH);
  const edgeH = edgeRows * (HEX_HEIGHT / HEX_WIDTH);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(faceW));
  canvas.height = Math.max(1, Math.ceil(faceH + edgeH));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Шестиугольник с плоским верхом в габарите faceW × faceH, сдвинутый вниз на dy.
  const hexPath = (dy: number) => {
    ctx.beginPath();
    ctx.moveTo(0, faceH / 2 + dy);
    ctx.lineTo(faceW / 4, dy);
    ctx.lineTo((faceW * 3) / 4, dy);
    ctx.lineTo(faceW, faceH / 2 + dy);
    ctx.lineTo((faceW * 3) / 4, faceH + dy);
    ctx.lineTo(faceW / 4, faceH + dy);
    ctx.closePath();
  };
  const drawFace = (dy: number) =>
    ctx.drawImage(tile.canvas, 0, 0, faceSide, faceSide, 0, dy, faceW, faceH);

  if (edgeH > 0) {
    /*
     * Торец: та же сота, опущенная на толщину плиты, плюс полоса между ней и гранью. Грань
     * потом ляжет сверху, и от торца останется ровно тень вдоль трёх нижних рёбер.
     */
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, faceH / 2);
    ctx.lineTo(faceW / 4, faceH);
    ctx.lineTo((faceW * 3) / 4, faceH);
    ctx.lineTo(faceW, faceH / 2);
    ctx.lineTo(faceW, faceH / 2 + edgeH);
    ctx.lineTo((faceW * 3) / 4, faceH + edgeH);
    ctx.lineTo(faceW / 4, faceH + edgeH);
    ctx.lineTo(0, faceH / 2 + edgeH);
    ctx.closePath();
    ctx.clip();
    drawFace(edgeH);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(0, 0, 0, ${EDGE_SHADE})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  ctx.save();
  hexPath(0);
  ctx.clip();
  drawFace(0);
  ctx.restore();

  hexTile = { source: tile, canvas, texture: makeTexture(canvas), heightRatio: (faceH + edgeH) / faceH };
  return hexTile;
}

function makeTexture(canvas: HTMLCanvasElement): PIXI.Texture {
  const texture = PIXI.Texture.from(canvas);
  // Как у остального тайлового арта (tileArt.ts): без мипмапов при отдалении пойдёт рябь.
  texture.source.autoGenerateMipmaps = true;
  texture.source.style.scaleMode = 'linear';
  return texture;
}

/** data:URL гексовой плитки — редактору тайлов, чтобы превью было той же сотой, что и карта. */
let hexDataUrl: { canvas: HTMLCanvasElement; url: string } | null = null;

export function hexTerrainDataUrl(): { url: string; heightRatio: number } | null {
  const tile = getHexTerrainTile();
  if (!tile) return null;
  if (hexDataUrl?.canvas !== tile.canvas) {
    hexDataUrl = { canvas: tile.canvas, url: tile.canvas.toDataURL('image/png') };
  }
  return { url: hexDataUrl.url, heightRatio: tile.heightRatio };
}

/**
 * Собирает статический слой подложки: фон поля + по спрайту на клетку.
 *
 * Слой строится ОДИН раз на карту, а не в кадровом цикле: спрайты не двигаются и не меняют
 * текстуру, поэтому pixi схлопывает их в один batch. На творческой карте 200×200 это 40 000
 * спрайтов — много по памяти, но по кадру бесплатно, пока слой помечен render group.
 */
export function buildTerrainLayer(layer: PIXI.Container, opts: TerrainLayerOptions): void {
  for (const child of layer.removeChildren()) child.destroy({ children: true });

  /*
   * Фон поля. Раньше его рисовал общий Graphics сетки первым же вызовом, но подложка обязана
   * лежать НАД фоном и ПОД заливками клеток, а всё это было в одном объекте. Теперь фон —
   * первый ребёнок слоя подложки, и порядок задан структурой, а не порядком вызовов.
   *
   * Фон — по контуру сот, а не прямоугольником мира: прямоугольник торчал из-под крайних
   * клеток тёмными зубцами и полосами (нечётные столбцы свисают на полстроки), и поверх фона
   * стиля поле сидело в тёмной рамке. Внутри контура фон по-прежнему виден в зазорах плиток.
   */
  const bg = new PIXI.Graphics();
  bg.poly(hexFieldOutline(opts.width, opts.height)).fill({ color: THEME_COLORS.cyberDark, alpha: 1 });
  layer.addChild(bg);

  const tile = getHexTerrainTile();
  if (!tile) return;

  const k = (HEX_SIZE - TERRAIN_INSET) / HEX_SIZE;
  const spriteW = HEX_WIDTH * k;
  const faceH = HEX_HEIGHT * k;
  /*
   * Порядок — по возрастанию y центра: в строке сначала чётные столбцы, потом нечётные (odd-q
   * сдвигает их на полстроки вниз). Так каждая плитка ложится поверх торцов тех, что выше.
   */
  for (let y = 0; y < opts.height; y++) {
    for (let parity = 0; parity < 2; parity++) {
      for (let x = parity; x < opts.width; x += 2) {
        const { px, py } = hexCenter(x, y);
        const sprite = new PIXI.Sprite(tile.texture);
        sprite.anchor.set(0.5, 0);
        sprite.position.set(px, py - faceH / 2);
        sprite.width = spriteW;
        sprite.height = faceH * tile.heightRatio;
        layer.addChild(sprite);
      }
    }
  }
}
