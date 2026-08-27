import * as PIXI from 'pixi.js';
import { THEME_COLORS } from '../../core/constants/themeColors';
import type { GridGeometry } from '../../core/math/hexGeometry';
import { CELL, cellCenterIn } from '../../core/math/hexLayout';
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
export const TERRAIN_URL = '/tiles/tile_sand1.png';

/** Поля у подложки срезаем — см. шапку файла. Экспортируется, чтобы редактор тайлов рисовал
 *  подложку превью ровно так же, как карта, а не своей копией настроек. */
export const TERRAIN_ART_OPTS = { trim: true } as const;

export type TerrainTile = TileArt;

/** Загруженный тайл или null, пока картинка не декодирована (либо файла нет). */
export function getTerrainTile(): TerrainTile | null {
  return getTileArt(TERRAIN_URL, TERRAIN_ART_OPTS);
}

/** Грузит тайл один раз за сессию. Отсутствие файла — не ошибка: слой останется пустым. */
export function loadTerrainTile(): Promise<TerrainTile | null> {
  return loadTileArt(TERRAIN_URL, TERRAIN_ART_OPTS);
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
  return `${opts.geometry}|${opts.width}x${opts.height}|${getTerrainTile() ? 'tex' : 'none'}`;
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

  const tile = getTerrainTile();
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
