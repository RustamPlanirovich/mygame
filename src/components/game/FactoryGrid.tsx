import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import * as PIXI from 'pixi.js';
import { THEME_COLORS } from '../../core/constants/themeColors';
import { MAP_COLOR, cssColor } from '../../core/tuning/colorParams';
import { MAP_FLOW_LIMIT, MAP_FX_FPS, MAP_MAX_DENSITY, MAP_STATUS_MS } from '../../core/tuning/mapParams';
import { getTuningVersion } from '../../core/tuning/tuning';
import { useGameStore } from '../../features/gameStore';
import { getBasePos } from '../../core/systems/baseGrid';
import { useUiStore } from '../../features/uiStore';
import {
  BUILDING_EMOJI,
  DEPOSIT_EMOJI,
  getBuildingEmoji,
  getDepositEmoji,
} from '../../core/constants/buildingEmoji';
import type { Building, DepositType, ResourceType } from '../../core/gameTypes';
import { getMapDefinition, isSandboxMap } from '../../core/constants/maps';
import { ProximityWarningModal } from './ProximityWarningModal';
import { PlatformBanner } from './PlatformBanner';
import { MapControls } from './MapControls';
import { MapTip } from './MapTip';
import { ShowcaseBanner } from './ShowcaseBanner';
import { useShowcaseStore } from '../../features/showcaseStore';
import { showcaseCombatInput } from '../../core/showcase/showcaseGrid';
import { hullOutputMultiplier } from '../../core/systems/hullPenalty';
import {
  cancelPlacement,
  confirmPlacement,
  dropBuilding,
  emptyHand,
  leaveHandFor,
  placementCheckAt,
  requestPlacement,
  takeGeneratorFirst,
} from '../../features/placement';
import { showMapTip } from '../../features/mapTip';
// Радиусы разворачиваются в poweredTiles/activeLogisticsHubs один раз в useMemo ниже,
// поэтому пер-тайловые isInRadius / isBuildingPowered / isInLogisticsZone здесь не нужны.
import { getPowerSources } from '../../utils/powerGridHelpers';
import { calculateLogisticsEfficiency } from '../../utils/logisticsHelpers';
import { calculateArtifactBonuses } from '../../utils/artifactHelpers';
import { getCurrentEvolution } from '../../core/constants/buildingEvolutions';
import { jobProgress, type TileJob } from '../../core/systems/construction';
import { playSfx } from '../../core/audio/sfx';
import { hexDistance } from '../../core/math/hexGeometry';
import {
  HEX_HEIGHT,
  HEX_SIZE,
  hexCenter,
  hexPolygonPoints,
  hexWorldSize,
  pixelToHex,
} from '../../core/math/hexLayout';
import { clampCamera } from '../../core/math/cameraClamp';
import { centerIn, isInside, keepCenter, revealShift, seesAny, viewCenter, type ViewRect } from '../../core/math/mapView';
import { DRAW_MARGIN, mapDetail, visibleCells, type CellRange, type MapDetail } from '../../core/math/mapWindow';
import {
  isGhostClick,
  pinchCamera,
  pointerToScene,
  startPinch,
  type MapTap,
  type PinchStart,
} from '../../core/math/mapPointer';
import { activeGridOf } from '../../core/systems/activeGrid';
import { veinFocus, veinMark, type VeinMark } from '../../core/systems/mapFocus';
import { cellsAround, zoneBorder } from '../../core/systems/powerZone';
import { currentScenarioStep } from '../../core/constants/scenario';
import { storyPrestigeOf } from '../../core/constants/chapters';
import { veinColor } from '../../core/constants/veinColors';
import { isInsideField, resolveMapClick } from '../../core/systems/mapClick';
import { panelOnRepeat } from '../../core/systems/tilePanel';
import { isPanelFullscreen } from '../../hooks/usePanelFullscreen';
import { createMapFrameGate } from '../../core/systems/mapFrameGate';
import { createMapRedraw } from '../../core/systems/mapRedraw';
import {
  barView,
  barsSignature,
  depositView,
  depositsSignature,
  describeBuilding,
  type BarCell,
  type BuildingMapInfo,
  type DepositCell,
  type LiveMapState,
} from '../../core/systems/mapSignature';
import {
  isDepositExhausted,
  requiredDepositForBuilding,
} from '../../core/systems/deposits';
import {
  BASE_SHIELD_ID,
  BASE_TURRET_ID,
  computeBaseDefenseStatus,
  countBaseDefense,
} from '../../core/systems/baseDefenseStatus';
import { gameEvents, GAME_EVENTS } from '../../utils/gameEvents';
import { provideCamera, useCameraView, visibleWorld } from '../../features/cameraView';
import { motionReduced } from '../../utils/motion';
import { getCachedSettings } from '../../utils/settingsApi';
import { createFlowWindow, flowEdges, flowWidth, isInputStarved, pickFlows, recordTransports } from '../../core/systems/flowMap';
import { isStorageBuilding } from '../../core/systems/storageNetwork';
import { getIconTexture, preloadIconTextures } from '../ui/icons/pixiIcon';
import { texturesReady } from '../ui/icons/textureCache';
import {
  buildTerrainLayer,
  getTerrainTile,
  loadTerrainTile,
  terrainArtFrame,
  terrainLayerKey,
} from './terrainTexture';
import { CELL_TEXTURE_SCALE, getCellTexture, type CellShape } from './cellTexture';
import { getTileArt, loadTileArt } from './tileArt';
import { getTileVisuals, useTileVisualStore } from '../../features/tileVisualStore';
import {
  collectArtUrls,
  colorToNumber,
  resolveTileVisual,
  tileVisualKey,
} from '../../core/tiles/tileVisual';

/*
 * Режима сетки больше нет (bigplan 50): все карты гексовые. Раньше здесь жили `GridMode`,
 * режим витрины поверх режима карты и ref, защищавший захваченные замыкания от смены
 * квадрат -> гекс. Геометрия одна — устаревать нечему.
 */
const cellCenter = hexCenter;
const pixelToGrid = pixelToHex;
const cellOf = (key: string): { x: number; y: number } => {
  const comma = key.indexOf(',');
  return { x: +key.slice(0, comma), y: +key.slice(comma + 1) };
};

const ZOOM_MIN = 0.3;
const ZOOM_MAX = 4.0;

const DRAG_THRESHOLD_PX = 4;

/** Как часто положение камеры уходит в стор. */
const CAMERA_SAVE_MS = 500;

/** Тёмная плитка под белым значком здания; грунт под ней ещё угадывается. */
const PLATE_ALPHA = 0.78;

/** Жилы, о которых сейчас речи нет, пока цель или здание в руке ведут к другой. */
const MUTED_VEIN_ALPHA = 0.4;

/** Сколько держать палец на здании, чтобы начать выделение (bigplan 77). */
const LONG_PRESS_MS = 500;

// Отступ витрины от верха экрана: над ней висит её плашка (ShowcaseBanner).
const SHOWCASE_TOP_OFFSET_PX = 200;

/** «Показать где» (bigplan 71): ближе этого масштаба клетку не разглядеть, и сколько она мигает. */
const HINT_ZOOM = 1;
const HINT_MS = 8000;
// Крупнее незачем: 10×10 на большом экране иначе раздувались бы до полукрана на клетку.
const PLATFORM_FIT_ZOOM_MAX = 1.6;

/*
 * Трещины на здании, под которым выработалась жила (bigplan 38). Имя Material-иконки, а не
 * эмодзи: в наборе игры нет эмодзи с трещинами, зато `broken_image` — это ровно расколотая
 * плита, и она читается на клетке даже 24 пикселями.
 */
const RUIN_ICON = 'broken_image';

/*
 * z-порядок подписей в слое иконок. Заведомо выше любого номера спрайта из пула: иконка
 * теперь может быть крупнее клетки (редактор тайлов), а цифра под ней нечитаема.
 */
const TEXT_Z_INDEX = 1_000_000;

/*
 * Стабильная пустая карта клеток для селектора. Литерал `|| {}` каждый раз возвращал бы НОВЫЙ
 * объект, сравнение по ссылке ниже давало бы «изменилось», и сцена перерисовывалась бы на каждый
 * шаг — а у свежей платформы нет ни уровней, ни эволюций.
 */
const EMPTY_TILE_MAP: Readonly<Record<string, never>> = {};

// Кэшируем стили для текста чтобы не создавать новые объекты каждый кадр
const TEXT_STYLES = {
  base: new PIXI.TextStyle({
    fill: THEME_COLORS.cyberGreen,
    fontSize: 20,
    fontWeight: '700',
    fontFamily: 'Arial, sans-serif',
  }),
  building: new PIXI.TextStyle({
    fill: THEME_COLORS.cyberText,
    fontSize: 24,
    fontWeight: '700',
    fontFamily: 'Arial, sans-serif',
  }),
  buildingBlocked: new PIXI.TextStyle({
    fill: THEME_COLORS.cyberRed,
    fontSize: 24,
    fontWeight: '700',
    fontFamily: 'Arial, sans-serif',
  }),
  warning: new PIXI.TextStyle({
    fill: THEME_COLORS.cyberRed,
    fontSize: 12,
    fontWeight: '700',
    fontFamily: 'Arial, sans-serif',
  }),
  deposit: new PIXI.TextStyle({
    fill: THEME_COLORS.cyberText,
    fontSize: 16,
    fontWeight: '700',
    fontFamily: 'Arial, sans-serif',
  }),
  // Обводка — потому что подпись ложится поверх белого значка здания и терялась на нём (bigplan 77).
  missing: new PIXI.TextStyle({
    fill: THEME_COLORS.cyberRed,
    fontSize: 10,
    fontWeight: '700',
    fontFamily: 'Arial, sans-serif',
    stroke: { color: THEME_COLORS.cyberBlack, width: 3 },
  }),
  flow: new PIXI.TextStyle({
    fontSize: 8,
    fontWeight: '600',
    fontFamily: 'Arial, sans-serif',
  }),
  // Заголовки секций витрины администратора (bigplan 47): стоят на пустых строках поля.
  // Тёмная обводка обязательна: жёлтое на песке грунта без неё не читается.
  showcaseTitle: new PIXI.TextStyle({
    fill: THEME_COLORS.cyberYellow,
    fontSize: 15,
    fontWeight: '700',
    fontFamily: 'Arial, sans-serif',
    stroke: { color: THEME_COLORS.cyberBlack, width: 4 },
  }),
  /*
   * Уровень здания в правом нижнем углу клетки. Два стиля вместо перекраски одного:
   * `style.fill = …` мутирует ОБЩИЙ объект стиля и дёргает 'update' у всех текстов на нём
   * (так уже сделано со штрафом логистики), а бейдж уровня рисуется у каждого здания сразу.
   * Первый уровень — приглушённый белый, улучшенное здание — зелёный, как «Ур. N» в инспекторе:
   * так апгрейды видны по карте, без клика по каждой клетке.
   */
  level: new PIXI.TextStyle({
    fill: THEME_COLORS.cyberText,
    fontSize: 11,
    fontWeight: '700',
    fontFamily: 'Arial, sans-serif',
  }),
  levelUpgraded: new PIXI.TextStyle({
    fill: THEME_COLORS.cyberGreen,
    fontSize: 11,
    fontWeight: '700',
    fontFamily: 'Arial, sans-serif',
  }),
};

/*
 * ЦВЕТА ПОДПИСЕЙ ПОСЛЕ ПРАВКИ ПАЛИТРЫ. TextStyle выше создан один раз при загрузке модуля и
 * запомнил цвет, который THEME_COLORS отдал в ту секунду. Цвета карты теперь правит
 * администратор (core/tuning/colorParams.ts), и без этой синхронизации числа на клетках так и
 * остались бы старого цвета до перезагрузки. Зовётся в начале отрисовки; работу делает, только
 * когда сменилась версия правок: присваивание `fill` дёргает 'update' у всех текстов на стиле.
 */
let textStyleTuningVersion = getTuningVersion();
function syncTextStyleColors(): void {
  const version = getTuningVersion();
  if (version === textStyleTuningVersion) return;
  textStyleTuningVersion = version;
  TEXT_STYLES.base.fill = THEME_COLORS.cyberGreen;
  TEXT_STYLES.building.fill = THEME_COLORS.cyberText;
  TEXT_STYLES.buildingBlocked.fill = THEME_COLORS.cyberRed;
  TEXT_STYLES.warning.fill = THEME_COLORS.cyberRed;
  TEXT_STYLES.deposit.fill = THEME_COLORS.cyberText;
  // `missing` штраф логистики перекрашивает сам на каждой отрисовке (см. ниже) — здесь только
  // исходный цвет, как при создании.
  TEXT_STYLES.missing.fill = THEME_COLORS.cyberRed;
  TEXT_STYLES.showcaseTitle.fill = THEME_COLORS.cyberYellow;
  TEXT_STYLES.showcaseTitle.stroke = { color: THEME_COLORS.cyberBlack, width: 4 };
  TEXT_STYLES.level.fill = THEME_COLORS.cyberText;
  TEXT_STYLES.levelUpgraded.fill = THEME_COLORS.cyberGreen;
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

/*
 * Контур клетки вокруг её центра. Единственное место, где форма клетки превращается в путь:
 * раньше каждый вызывающий сам решал, гекс это или прямоугольник, и поверх сот рисовались
 * квадраты 48×48.
 *
 * `inset` — насколько контур ужать внутрь клетки (для рамок поверх заливки).
 */
function traceCell(g: PIXI.Graphics, cx: number, cy: number, inset = 0): void {
  g.poly(hexPolygonPoints(cx, cy, HEX_SIZE - inset));
}

/** Плотность канваса: выше предела глаз разницы не видит, а точек вдвое больше (п. 82). */
function canvasDensity(): number {
  return Math.min(window.devicePixelRatio || 1, MAP_MAX_DENSITY.get());
}

/** Спрайты одного слоя, которые переходят от отрисовки к отрисовке. */
interface SpritePool {
  layer: PIXI.Container;
  items: PIXI.Sprite[];
  used: number;
}

/**
 * Спрайт из пула под уже готовую текстуру. Общая часть глифов и тайлов месторождений: пул один
 * (спрайты взаимозаменяемы), различаются только размер, якорь и тинт.
 */
function takeSprite(pool: SpritePool, texture: PIXI.Texture): PIXI.Sprite {
  let sp = pool.items[pool.used];
  if (sp) {
    sp.texture = texture;
    sp.visible = true;
  } else {
    sp = new PIXI.Sprite(texture);
    pool.items.push(sp);
    pool.layer.addChild(sp);
  }
  sp.alpha = 1;
  sp.rotation = 0;
  /*
   * z-порядок = порядок отрисовки. Клетки обходятся рядами сверху вниз, поэтому нижний
   * ряд ложится ПОВЕРХ верхнего — так же, как грунт (terrainTexture.ts). Без этого
   * перекрытие определялось бы номером слота в пуле, то есть менялось бы при панораме.
   */
  sp.zIndex = pool.used;
  pool.used++;
  return sp;
}

function hideUnusedSprites(pool: SpritePool): void {
  for (let i = pool.used; i < pool.items.length; i++) {
    if (pool.items[i].visible) pool.items[i].visible = false;
  }
}

/**
 * ЕДИНАЯ ТОЧКА ОТРИСОВКИ ИКОНКИ КЛЕТКИ (редактор тайлов).
 *
 * Раньше каждое место рисовало иконку само и знало свой магический размер
 * (`CELL * 0.6`, `HEX_SIZE * 0.8`, «18 пикселей»). Теперь размер, сдвиг, прозрачность и
 * сама картинка приходят из общей конфигурации (core/tiles/tileVisual.ts), которую правит
 * администратор; вызывающий говорит только, ЧТО он рисует и где центр клетки.
 *
 * Единица измерения — клетка (высота соты): `scale` и сдвиги задаются в её долях, поэтому
 * настройка не разъезжается при зуме.
 *
 * Возвращает спрайт или null: иконка скрыта в настройках либо текстура ещё не готова. Когда она
 * догрузится, сцену перерисует счётчик texturesReady().
 *
 * `glyph` — штатный значок набора; он используется, когда картинка не назначена.
 * `alpha` — прозрачность, которую посчитал сам рендер (стройка, пауза, остаток жилы);
 * настройка тайла её домножает, а не отменяет. `tint` — цвет значка, если администратор не задал свой.
 */
function drawTileIcon(
  pool: SpritePool,
  key: string,
  glyph: string,
  x: number,
  y: number,
  alpha = 1,
  tint: number = THEME_COLORS.cyberText,
): PIXI.Sprite | null {
  const visual = resolveTileVisual(key, getTileVisuals());
  if (visual.hidden) return null;

  const art = visual.art ? getTileArt(visual.art) : null;
  let sp: PIXI.Sprite;

  if (art) {
    sp = takeSprite(pool, art.texture);
    /*
     * Картинка цветная: тинт обязан быть белым, иначе её перекрасит.
     *
     * На клетку кладётся ВЕСЬ холст файла вместе с прозрачными полями, а размер задаёт,
     * сколько клеток занимает плитка грунта на этом холсте (калибровка общая — terrainArtFrame).
     * Поэтому рисунок садится ровно туда, куда его поставил художник относительно плитки: лужа
     * нефти в край клетки, газовый фонтан — выше неё. Пропорции холста сохраняем.
     */
    const w = (HEX_HEIGHT / terrainArtFrame()) * visual.scale;
    sp.width = w;
    sp.height = w * art.aspect;
    sp.tint = 0xffffff;
  } else {
    // Значок можно подменить другим из набора — тогда меняется ВХОД резолвера, а дальше
    // всё как обычно: текстуры кешируются по имени значка, лишней растеризации нет.
    const texture = getIconTexture(visual.glyph ?? glyph);
    if (!texture) return null;
    sp = takeSprite(pool, texture);
    // У значка нет холста художника: его габарит и есть доля клетки.
    const span = HEX_HEIGHT * visual.scale;
    sp.width = span;
    sp.height = span;
    // Глифы растеризованы белыми, цвет им даёт только тинт.
    sp.tint = colorToNumber(visual.color) ?? tint;
  }

  sp.anchor.set(0.5, 0.5);
  sp.x = x + visual.offsetX * HEX_HEIGHT;
  sp.y = y + visual.offsetY * HEX_HEIGHT;
  sp.alpha = alpha * visual.opacity;
  return sp;
}

/**
 * СЛОИ КАРТЫ. Каждый рисуется по своему поводу (аудит 12.2026, п. 78 и 171): сцена — когда
 * изменилось видимое, полосы — когда изменилась эффективность, живой слой — несколько раз в
 * секунду, пока есть что двигать. Раньше всё это был один Graphics, и враг, проползший на
 * пиксель, перерисовывал все здания.
 */
interface MapLayers {
  /** Заливки и грани клеток (cellTexture.ts): лежат под остальной сценой. */
  cells: SpritePool;
  /** Граница энергосети; видна с той же ступени масштаба, что и заливка зоны. */
  zone: PIXI.Graphics;
  /** Значки клеток. */
  icons: SpritePool;
  /** Рамки «нет питания»: контуры стоят на месте, мигает прозрачность всего слоя. */
  unpowered: PIXI.Graphics;
  bars: PIXI.Graphics;
  /** Враги, оборона, дуги стройки. */
  live: PIXI.Graphics;
  /** Значки живого слоя: «стрелять нечем», «щит пробит». */
  liveIcons: SpritePool;
  selection: PIXI.Graphics;
}

type CellPoint = { px: number; py: number };

/** Клетки в кадре, которыми занимаются остальные слои. Собирает их отрисовка сцены. */
interface SceneCells {
  detail: MapDetail;
  bars: Array<BarCell & CellPoint>;
  deposits: DepositCell[];
  turrets: CellPoint[];
  shields: CellPoint[];
  /** Сколько зданий без питания: мигать слою есть зачем, только если они есть. */
  unpowered: number;
  jobs: Array<CellPoint & { job: TileJob }>;
  /** База в кадре; `tint` — обычный цвет домика, в него он возвращается после боя. */
  base: (CellPoint & { icon: PIXI.Sprite | null; tint: number }) | null;
}

const emptySceneCells = (detail: MapDetail): SceneCells => ({
  detail,
  bars: [],
  deposits: [],
  turrets: [],
  shields: [],
  unpowered: 0,
  jobs: [],
  base: null,
});

// ─── Конвертеры координат ──────────────────────────────────────────────────
// Сама математика раскладки живёт в core/math/hexLayout.ts: её проверяют тесты, и она обратна
// offset <-> cube из hexGeometry.ts, по которым считается соседство. Здесь остаются только
// обёртки, читающие АКТУАЛЬНЫЙ режим сетки в момент вызова.

export function FactoryGrid() {
  const currentMapId = useGameStore((s) => s.maps.currentMapId);
  /*
   * ВИТРИНА АДМИНИСТРАТОРА (bigplan 47): вместо сетки базы рисуется сетка витрины из своего
   * стора. Она вне GameState — тик её не трогает, автосейв не видит.
   */
  const showcase = useShowcaseStore((s) => (s.active ? s.grid : null));
  const showcaseDefense = useShowcaseStore((s) => s.defense);
  const showcaseSelected = useShowcaseStore((s) => s.selected);
  // На мирных картах волн не бывает — боевую индикацию там рисовать не по чему (bigplan 39).
  const isPeacefulMap = useMemo(() => {
    if (!currentMapId) return false;
    return getMapDefinition(currentMapId)?.modifiers?.includes('peaceful') ?? false;
  }, [currentMapId]);
  
  // Вопрос «здесь здание работать не будет» — общий для карты и каталога (features/placement.ts).
  const pendingPlacement = useUiStore((s) => s.pendingPlacement);
  
  /*
   * КРИТИЧНО: подписываемся только на то, что меняет картинку. Буферов и запасов жил здесь нет
   * намеренно: их ссылки шаг игры меняет 10–20 раз в секунду, а видно на карте только то, что
   * перечислено в подписи (core/systems/mapSignature.ts). Живые значения отрисовка берёт сама,
   * см. readLive.
   *
   * Всё берётся из АКТИВНОЙ сетки: у платформы свои уровни, паузы и очередь работ, и значения
   * главной базы на её клетках означали бы чужие числа.
   */
  const gameGrid = useGameStore((s) => {
    const activeGrid = activeGridOf(s).grid;
    return {
      tiles: activeGrid.tiles,
      deposits: activeGrid.deposits,
      selectedBuildId: activeGrid.selectedBuildId,
      highlightedBuildingId: s.grid.highlightedBuildingId ?? null,
      tileEvolutionLevels: activeGrid.tileEvolutionLevels ?? EMPTY_TILE_MAP,
      tileDisabled: activeGrid.tileDisabled ?? EMPTY_TILE_MAP,
      // Незавершённые стройки/улучшения.
      tileJobs: activeGrid.tileJobs ?? EMPTY_TILE_MAP,
      tileLevels: activeGrid.tileLevels ?? EMPTY_TILE_MAP,
      width: activeGrid.width,
      height: activeGrid.height,
      /*
       * Закреплённая клетка базы (см. getBasePos). Без неё getBasePos(grid) в отрисовке
       * всегда давал центр: после «Расширить поле» домик и маркер базы уезжали в новый
       * центр, а штраф логистики на карте считался от чужой клетки.
       */
      basePos: activeGrid.basePos ?? null,
    };
  }, (a, b) => {
    // Shallow compare для оптимизации
    return a.tiles === b.tiles &&
           a.deposits === b.deposits &&
           a.selectedBuildId === b.selectedBuildId &&
           a.highlightedBuildingId === b.highlightedBuildingId &&
           a.tileEvolutionLevels === b.tileEvolutionLevels &&
           a.tileDisabled === b.tileDisabled &&
           a.tileJobs === b.tileJobs &&
           a.tileLevels === b.tileLevels &&
           a.width === b.width &&
           a.height === b.height &&
           a.basePos?.x === b.basePos?.x &&
           a.basePos?.y === b.basePos?.y;
  });
  const grid: typeof gameGrid = useMemo(() => {
    if (!showcase) return gameGrid;
    return {
      tiles: showcase.tiles,
      deposits: showcase.deposits,
      selectedBuildId: null,
      // Подсветку витрина задаёт по клеткам (showcase.highlighted), а не по id здания.
      highlightedBuildingId: null,
      tileEvolutionLevels: showcase.tileEvolutionLevels,
      tileDisabled: showcase.tileDisabled,
      tileJobs: showcase.tileJobs,
      tileLevels: showcase.tileLevels,
      width: showcase.width,
      height: showcase.height,
      basePos: showcase.basePos,
    };
  }, [showcase, gameGrid]);
  // Отдельно от сетки: рамка выбранной клетки — свой слой, нажатие не перерисовывает здания.
  const gameSelected = useGameStore((s) => activeGridOf(s).grid.selected);
  const selected = showcase ? showcaseSelected : gameSelected;
  /*
   * То, что меняет каждый шаг игры. Не подписка: функция читает стор в момент отрисовки. У
   * витрины всё своё, а общие множители ей не нужны — иначе при просевшей энергосети базы весь
   * каталог на витрине пожелтел бы.
   */
  const readLive = useCallback((): LiveMapState => {
    if (showcase) {
      return {
        buffers: showcase.buffers,
        depositReserves: showcase.depositReserves,
        energyEfficiency: 1,
        pollutionEfficiency: 1,
        hull: 1,
      };
    }
    const s = useGameStore.getState();
    const active = activeGridOf(s).grid;
    return {
      buffers: active.buffers,
      depositReserves: active.depositReserves,
      energyEfficiency: s.energyEfficiency,
      pollutionEfficiency: s.pollution.efficiencyMultiplier,
      hull: hullOutputMultiplier(s.combat),
    };
  }, [showcase]);
  const buildings = useGameStore((s) => s.buildings);
  /*
   * Турели и щиты считаются по клеткам ГЛАВНОЙ сетки, а не по счётчику каталога: тот растёт
   * и от построек на орбитальных платформах (см. baseDefenseStatus.countBaseDefense).
   * Подписки раздельные, а не одна на countBaseDefense: селектор возвращал бы новый массив
   * при каждом изменении стора и перерисовывал бы всю сетку 20 раз в секунду.
   */
  const baseTiles = useGameStore((s) => s.grid.tiles);
  const baseTileDisabled = useGameStore((s) => s.grid.tileDisabled);
  const baseTileJobs = useGameStore((s) => s.grid.tileJobs);
  const baseDefenseCounts = useMemo(
    () =>
      showcase
        ? countBaseDefense(showcase.tiles, showcase.tileDisabled, showcase.tileJobs)
        : countBaseDefense(baseTiles, baseTileDisabled, baseTileJobs),
    [showcase, baseTiles, baseTileDisabled, baseTileJobs],
  );
  // Бой витрины выдуманный, но считается той же computeBaseDefenseStatus, что и настоящий.
  const showcaseCombat = useMemo(() => showcaseCombatInput(showcaseDefense), [showcaseDefense]);
  /*
   * Боевая индикация (bigplan 39) относится к ГЛАВНОЙ базе: state.combat описывает только её,
   * у платформ бой считается отдельно (galaxies.platforms[].combat). Когда открыта платформа,
   * подсветку турелей и щитов гасим — иначе она врала бы про чужую сетку.
   */
  const activePlatformId = useGameStore((s) => s.galaxies.activePlatformId);
  // Плашка и камера живут по id, бой — по тому, какая сетка на экране (см. activeGridOf).
  const onPlatform = useGameStore((s) => activeGridOf(s).kind === 'platform');
  // Артефакт смягчает штраф за дальность: без него карта пугала больше, чем терял шаг (bigplan 73).
  const penaltyReduction = useGameStore(
    (s) => calculateArtifactBonuses(s.artifacts.discovered, s.artifacts.equipped).logisticsPenaltyReduction,
  );
  // О какой жиле речь: по зданию в руке или по шагу цели (core/systems/mapFocus.ts, bigplan 77).
  const doneSteps = useGameStore((s) => s.scenario.completedIds);
  const storyPrestige = useGameStore(storyPrestigeOf);
  const stepId = useMemo(
    () => (isSandboxMap(currentMapId) ? null : currentScenarioStep(storyPrestige, doneSteps)?.id ?? null),
    [currentMapId, storyPrestige, doneSteps],
  );
  const focus = useMemo(
    () => (showcase ? null : veinFocus(grid.selectedBuildId, stepId, onPlatform)),
    [showcase, grid.selectedBuildId, stepId, onPlatform],
  );
  // Клетка, которой ждут генератор: здание для неё отложено (bigplan 77).
  const handReturn = useUiStore((s) => s.handReturn);
  const moving = useUiStore((s) => s.moving);
  // Массовое выделение (bigplan.md, пункты 10 и 28) — UI-состояние, не попадает в сейв.
  const selectedTiles = useUiStore((s) => s.selectedTiles);
  const selectTile = useGameStore((s) => s.selectTile);
  const setCameraPosition = useGameStore((s) => s.setCameraPosition);
  
  /*
   * В стор пишем не каждый кадр, но ОБЯЗАТЕЛЬНО последнее положение: раньше записывалось первое за полсекунды, и карта
   * после перезагрузки открывалась там, где её начали двигать (bigplan 77).
   */
  const cameraSaveRef = useRef<{ timer: ReturnType<typeof setTimeout> | undefined; write: () => void }>({ timer: undefined, write: () => {} });
  const saveCameraThrottled = (x: number, y: number, zoom: number) => {
    // Камера витрины — не камера базы: в сейв слота её класть нельзя. Камера платформы — тоже:
    // после визита на платформу база при следующем входе открывалась бы в чужом месте.
    if (useShowcaseStore.getState().active) return;
    if (useGameStore.getState().galaxies.activePlatformId) return;
    const renderer = appRef.current?.renderer;
    if (!renderer) return;
    const center = viewCenter({ x, y, zoom }, { w: renderer.width, h: renderer.height });
    const pending = cameraSaveRef.current;
    pending.write = () => setCameraPosition(x, y, zoom, center);
    pending.timer ??= setTimeout(() => {
      pending.timer = undefined;
      pending.write();
    }, CAMERA_SAVE_MS);
  };

  const containerRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<PIXI.Application | null>(null);
  const worldRef = useRef<PIXI.Container | null>(null);
  const graphicsRef = useRef<PIXI.Graphics | null>(null);
  // Слои звёзд фона — ради перекраски tint после правки палитры карты.
  const starsRef = useRef<{ blue: PIXI.Graphics; text: PIXI.Graphics } | null>(null);
  /*
   * Слой грунта: фон поля + статические спрайты подложки, лежит под общим Graphics сетки.
   * Собирается не покадрово, а по ключу (см. terrainKeyRef) — иначе 40 000 спрайтов большой
   * карты пересоздавались бы 20 раз в секунду.
   */
  const terrainLayerRef = useRef<PIXI.Container | null>(null);
  const terrainKeyRef = useRef<string>('');
  const textLayerRef = useRef<PIXI.Container | null>(null);
  /*
   * Слой бейджей поверх слоя иконок: уровень здания рисуется в правом нижнем углу клетки, а
   * иконка занимает почти всю клетку. Внутри одного контейнера порядок вывода — это порядок
   * добавления детей, то есть порядок СОЗДАНИЯ объектов пула, и слоты пула достаются разным
   * клеткам по мере движения камеры: цифра то оказывалась бы над иконкой, то под ней.
   */
  const badgeLayerRef = useRef<PIXI.Container | null>(null);
  // Подложки бейджей: одна Graphics на всю сетку, первый ребёнок слоя — всегда под цифрами.
  const badgeGfxRef = useRef<PIXI.Graphics | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const initializedRef = useRef(false);

  const layersRef = useRef<MapLayers | null>(null);
  const cellsRef = useRef<SceneCells>(emptySceneCells(mapDetail(1)));
  const [redraw] = useState(() => createMapRedraw(() => MAP_STATUS_MS.get()));
  // Что рисует в сцене, обязано сказать `frameGate.sceneChanged()`: иначе новое выйдет с опозданием.
  const [frameGate] = useState(createMapFrameGate);
  const selectionDirtyRef = useRef(true);
  const zoneDirtyRef = useRef(true);
  // Нарисовано ли что-нибудь в живом слое: в тишине его не чистим каждый кадр заново.
  const liveShownRef = useRef(false);
  const liveDrawnAtRef = useRef(0);
  /** Один кадр карты. Зовёт тикер pixi; сама функция — ниже, рядом с отрисовкой. */
  const frameRef = useRef<() => void>(() => {});
  /*
   * Отрисовка идёт в тикере, и её исключение React не увидит: карта замерла бы молча, а не
   * показала «Попробовать снова». Поэтому ошибку переносим в рендер, к PanelBoundary.
   */
  const [frameError, setFrameError] = useState<{ error: unknown } | null>(null);
  if (frameError) throw frameError.error;

  // ПУЛ ТЕКСТОВЫХ ОБЪЕКТОВ - храним между кадрами
  const textPoolRef = useRef<PIXI.Text[]>([]);
  // Отдельный пул для бейджей уровня: они живут в своём слое (см. badgeLayerRef).
  const badgePoolRef = useRef<PIXI.Text[]>([]);

  // Растеризуем весь набор иконок сетки заранее, иначе они проявлялись бы
  // по одной по мере первого появления клетки в кадре.
  useEffect(() => {
    void preloadIconTextures([
      ...Object.values(BUILDING_EMOJI),
      ...Object.values(DEPOSIT_EMOJI),
      '⚡',
      '⚠',
      '⭐',
      '⏸️',
      '📦',
      '🏠',
      // Трещины на здании с выработанной жилой (bigplan 38).
      RUIN_ICON,
    ]);
    // Подложка клеток — тем же приёмом: без предзагрузки карта первую секунду голая.
    void loadTerrainTile();
    // Общая для всех игроков настройка вида тайлов (редактор карты в админке).
    void useTileVisualStore.getState().ensureLoaded();
  }, []);

  /*
   * Картинки тайлов. Список берётся из ДЕЙСТВУЮЩЕЙ конфигурации, поэтому эффект перезапускается
   * и когда админ поменял арт у себя в редакторе, и когда правка приехала по SSE у всех
   * остальных: новый файл должен быть на экране без перезагрузки страницы.
   */
  const tileVisualRevision = useTileVisualStore((s) => s.revision);
  useEffect(() => {
    for (const url of collectArtUrls(getTileVisuals())) void loadTileArt(url);
  }, [tileVisualRevision]);

  const camRef = useRef({
    zoom: 1,
    x: 0,
    y: 0,
    interacted: false,
  });
  const worldSizeRef = useRef({ w: 0, h: 0 });
  const updateCameraClampRef = useRef<(() => void) | null>(null);
  const fitCameraRef = useRef<(() => void) | null>(null);
  const spaceRef = useRef(false);
  const panRef = useRef({
    active: false,
    candidate: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  });

  /*
   * ВЫДЕЛЕНИЕ РАМКОЙ (bigplan.md, пункты 10 и 28).
   *
   * Держим в ref, а не в state: рамка обновляется на каждое движение мыши, и прогон через
   * React-рендер на 60 Гц ради прямоугольника — лишняя работа. В стор уходит только
   * итоговый набор клеток на pointerup.
   *
   * Мировые координаты (а не экранные): иначе рамка «поедет», если во время протяжки
   * изменится зум или камера.
   */
  const boxRef = useRef({
    active: false,
    /** Дополнять существующее выделение (Shift), а не заменять его. */
    additive: false,
    startWorldX: 0,
    startWorldY: 0,
    curWorldX: 0,
    curWorldY: 0,
  });

  const worldSize = useMemo(() => hexWorldSize(grid.width, grid.height), [grid.width, grid.height]);

  /*
   * Вход в витрину и выход из неё. Камеру базы запоминаем и возвращаем как была: иначе после
   * витрины игрок оказался бы в чужом месте своей карты, с чужим зумом.
   *
   * Эффект объявлен ДО эффекта по worldSize и сам обновляет worldSizeRef: тот прижал бы камеру
   * базы к размерам витрины раньше, чем мы её запомним.
   */
  const showcaseActive = showcase !== null;
  const savedGameCamRef = useRef<{ zoom: number; x: number; y: number; interacted: boolean } | null>(null);
  useEffect(() => {
    const cam = camRef.current;
    worldSizeRef.current = worldSize;
    if (showcaseActive) {
      savedGameCamRef.current = { ...cam };
      cam.interacted = false;
      fitCameraRef.current?.();
    } else if (savedGameCamRef.current) {
      Object.assign(cam, savedGameCamRef.current);
      savedGameCamRef.current = null;
      updateCameraClampRef.current?.();
    }
    // worldSize читается в момент переключения, подписка на него — у эффекта ниже.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showcaseActive]);

  /*
   * Вход на платформу и возвращение с неё (аудит 12.2026, п. 190). Камера базы оставалась как
   * есть, а поле платформы — 10×10 и начинается с нуля: игрок видел пустоту с краем сетки, а
   * центр платформы лежал под её же плашкой. Приём тот же, что у витрины выше, и объявлен он
   * тоже ДО эффекта по worldSize: тот прижал бы камеру базы к размерам платформы.
   */
  const savedBaseCamRef = useRef<{ zoom: number; x: number; y: number; interacted: boolean } | null>(null);
  useEffect(() => {
    const cam = camRef.current;
    worldSizeRef.current = worldSize;
    if (activePlatformId) {
      // С платформы на платформу: камера базы уже отложена, вторая запись потеряла бы её.
      savedBaseCamRef.current ??= { ...cam };
      cam.interacted = false;
      fitCameraRef.current?.();
    } else if (savedBaseCamRef.current) {
      Object.assign(cam, savedBaseCamRef.current);
      savedBaseCamRef.current = null;
      updateCameraClampRef.current?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlatformId]);

  useEffect(() => {
    worldSizeRef.current = worldSize;
    // If the grid size changes (e.g. expansion), refit only if the user hasn't interacted.
    if (!camRef.current.interacted) {
      fitCameraRef.current?.();
    } else {
      updateCameraClampRef.current?.();
    }
  }, [worldSize]);

  const buildingsById = useMemo(() => {
    const map: Record<string, Building> = {};
    for (const b of buildings) map[b.id] = b;
    return map;
  }, [buildings]);
  const buildingInfo = useMemo(() => {
    const map: Record<string, BuildingMapInfo> = {};
    for (const b of buildings) map[b.id] = describeBuilding(b);
    return map;
  }, [buildings]);

  // MEMOIZATION: Only recalculate when tiles change, not on every tick (buffers update)
  const { activeLogisticsHubs, poweredTiles } = useMemo(() => {
    const buildingsWithCoords: Building[] = [];
    const logisticsHubs: Array<{x: number, y: number, radius: number}> = [];
    
    // Optimization: avoid Object.entries allocation
    for (const key in grid.tiles) {
      const buildingId = grid.tiles[key];
      
      // Fast numeric parse (assuming format "x,y")
      const commaIdx = key.indexOf(',');
      if (commaIdx === -1) continue;
      
      // Manual substring or just fast split. 
      // Substring is faster than split+map(Number)
      const x = +key.substring(0, commaIdx);
      const y = +key.substring(commaIdx + 1);
      
      const building = buildingsById[buildingId];
      if (building) {
          const bWC = {
            ...building,
            coord: { x, y }
          };
          buildingsWithCoords.push(bWC);

          if (bWC.logisticsRadius && bWC.logisticsRadius > 0) {
              logisticsHubs.push({ x, y, radius: bWC.logisticsRadius });
          }
      }
    }

    // Pre-calculate powered tiles map (O(1) lookup in render loop)
    const sources = getPowerSources(buildingsWithCoords);
    const poweredSet = new Set<string>();

    /*
     * Покрытие считается ТЕМ ЖЕ правилом, что и в powerGridHelpers.isInRadius: расстояние
     * в шагах по сотам. Здесь стоял манхэттен (|dx| + |dy| <= radius), из-за чего подсветка
     * была ромбом и не совпадала с клетками, которые реально получают энергию.
     */
    for (const { building, radius } of sources) {
       if (!building.coord) continue;
       const { x: cx, y: cy } = building.coord;

       // Клетка в N шагах не может отличаться по столбцу или строке больше чем на N,
       // поэтому квадрат (2N+1)² надёжно накрывает область поиска.
       for (let dy = -radius; dy <= radius; dy++) {
         const y = cy + dy;
         for (let dx = -radius; dx <= radius; dx++) {
            const x = cx + dx;
            if (hexDistance(cx, cy, x, y) <= radius) {
                poweredSet.add(`${x},${y}`);
            }
         }
       }
    }

    return {
        activeLogisticsHubs: logisticsHubs,
        // Витрина задаёт питание по клеткам: радиусы её станций накрыли бы клетку «без питания».
        poweredTiles: showcase ? new Set(Object.keys(showcase.powered)) : poweredSet
    };
  }, [grid.tiles, buildingsById, showcase]);

  /*
   * Граница сети. Набор клеток собирается заново с каждой постройкой, а сеть при этом чаще всего та же: одинаковую
   * границу отдаём прежним массивом, и слой линии не перерисовывается.
   */
  const lastBorderRef = useRef<number[]>([]);
  const border = useMemo(() => {
    const next = zoneBorder(poweredTiles, grid.width, grid.height);
    const last = lastBorderRef.current;
    if (next.length === last.length && next.every((v, i) => v === last[i])) return last;
    lastBorderRef.current = next;
    return next;
  }, [poweredTiles, grid.width, grid.height]);

  useEffect(() => {
    if (!containerRef.current) return;

    const app = new PIXI.Application();
    appRef.current = app;

    let destroyed = false;

    void (async () => {
      const rect = containerRef.current!.getBoundingClientRect();
      await app.init({
        width: Math.max(1, Math.floor(rect.width)),
        height: Math.max(1, Math.floor(rect.height)),
        /*
         * Канвас прозрачный: подложку рисует обёртка (цвет «Фон вокруг поля» или космос стиля
         * интерфейса, hud.css). Непрозрачный канвас закрывал бы фон стиля целиком.
         */
        backgroundAlpha: 0,
        antialias: true,
        resolution: canvasDensity(),
        autoDensity: true,
      });

      initializedRef.current = true;

      if (destroyed) {
        // React StrictMode can unmount before init completes.
        // Only destroy AFTER init, otherwise Pixi internals may be undefined and crash.
        app.destroy(
          { removeView: true },
          {
            children: true,
            texture: true,
            textureSource: true,
          },
        );
        return;
      }

      const containerEl = containerRef.current;
      if (!containerEl) {
        app.destroy(
          { removeView: true },
          {
            children: true,
            texture: true,
            textureSource: true,
          },
        );
        return;
      }

      containerEl.appendChild(app.canvas);

      const world = new PIXI.Container();
      worldRef.current = world;
      app.stage.addChild(world);

      /*
       * Космический фон со звездами. Два слоя по цвету, звёзды залиты БЕЛЫМ, а цвет даёт tint:
       * звёзды рисуются один раз, и перекрасить уже нарисованные круги после правки палитры
       * карты нельзя, а сменить tint слоя — одно присваивание (см. начало эффекта отрисовки).
       * Белый, умноженный на tint, — ровно цвет tint, так что вид прежний.
       */
      const starsBlue = new PIXI.Graphics();
      const starsText = new PIXI.Graphics();
      for (let i = 0; i < 200; i++) {
        const x = Math.random() * (worldSize.w * 2);
        const y = Math.random() * (worldSize.h * 2);
        const size = Math.random() * 1.5 + 0.5;
        const brightness = Math.random() * 0.6 + 0.4;
        const layer = Math.random() > 0.8 ? starsBlue : starsText;
        layer.circle(x, y, size).fill({ color: 0xffffff, alpha: brightness });
      }
      starsBlue.tint = THEME_COLORS.cyberBlue;
      starsText.tint = THEME_COLORS.cyberText;
      world.addChild(starsText);
      world.addChild(starsBlue);
      starsRef.current = { blue: starsBlue, text: starsText };

      /*
       * Грунт — между звёздами и сеткой. Render group: содержимое статично, и pixi кеширует
       * его инструкции отрисовки вместо того, чтобы каждый кадр обходить десятки тысяч детей.
       */
      const terrainLayer = new PIXI.Container();
      terrainLayer.isRenderGroup = true;
      terrainLayerRef.current = terrainLayer;
      // Слой новый и пустой: ключ сбрасываем, иначе после пересоздания app (StrictMode,
      // смена слота) он совпал бы со старым и подложка никогда бы не построилась.
      terrainKeyRef.current = '';
      world.addChild(terrainLayer);

      const g = new PIXI.Graphics();
      graphicsRef.current = g;
      const cellLayer = new PIXI.Container();
      const zone = new PIXI.Graphics();
      world.addChild(cellLayer, g, zone);

      /*
       * Живые слои — своей render group: правка Graphics внутри группы заставляет pixi заново
       * собрать её список отрисовки, и без отдельной группы враг пересобирал бы его для всех
       * зданий.
       */
      const liveLayer = new PIXI.Container();
      liveLayer.isRenderGroup = true;
      const unpowered = new PIXI.Graphics();
      const bars = new PIXI.Graphics();
      const live = new PIXI.Graphics();
      liveLayer.addChild(unpowered, bars, live);
      world.addChild(liveLayer);

      const selection = new PIXI.Graphics();
      world.addChild(selection);

      const textLayer = new PIXI.Container();
      /*
       * Порядок вывода задаём zIndex, а не порядком детей. Спрайты берутся из пула, слоты
       * достаются разным клеткам по мере движения камеры, и без сортировки «кто поверх кого»
       * менялось бы от кадра к кадру. А перекрытия теперь штатны: редактор тайлов разрешает
       * сделать иконку больше клетки, и высокий арт обязан ложиться на верхний ряд предсказуемо.
       */
      textLayer.sortableChildren = true;
      textLayerRef.current = textLayer;
      world.addChild(textLayer);

      const liveIconLayer = new PIXI.Container();
      liveIconLayer.isRenderGroup = true;
      world.addChild(liveIconLayer);

      /*
       * Потоки (Scens/17, §4.6): стрелки между зданиями, толщина — объём, красная — дефицит на
       * входе. Слой над иконками и под бейджами: стрелка не должна прятать уровень здания.
       * Перевозки тика копятся в скользящем окне (core/systems/flowMap) и только пока слой
       * включён: выключенный слой не держит ни окна, ни отрисовки. Перерисовка — 5 раз в секунду:
       * окно всё равно трёхсекундное, чаще картина не меняется.
       */
      const flowLayer = new PIXI.Graphics();
      const flowGroup = new PIXI.Container();
      flowGroup.isRenderGroup = true;
      flowGroup.addChild(flowLayer);
      world.addChild(flowGroup);
      const flowWindow = createFlowWindow();
      let lastTransports: unknown = null;
      let lastFlowDraw = 0;
      let flowShown = false;
      // Клетки складских модулей — узлы сети складов (bigplan 48); пересчёт только при смене поля.
      let storageKeysOf: unknown = null;
      let storageKeys = new Set<string>();
      let byId = new Map<string, Building>();
      const drawFlows = () => {
        const s = useGameStore.getState();
        // Потоки — перевозки тика базы: на витрине они легли бы стрелками на чужие клетки.
        const show =
          useUiStore.getState().showFlows &&
          !s.galaxies.activePlatformId &&
          !useShowcaseStore.getState().active;
        if (!show) {
          if (flowShown) {
            flowLayer.clear();
            frameGate.sceneChanged();
            flowWindow.clear();
            lastTransports = null;
            flowShown = false;
          }
          return;
        }
        const now = Date.now();
        const transports = s.grid.activeTransports;
        if (transports && transports !== lastTransports) {
          recordTransports(flowWindow, transports, now);
          lastTransports = transports;
        }
        if (now - lastFlowDraw < 200) return;
        lastFlowDraw = now;
        flowShown = true;
        flowLayer.clear();
        frameGate.sceneChanged();

        const base = getBasePos(s.grid);
        const baseKey = `${base.x},${base.y}`;
        if (storageKeysOf !== s.grid.tiles) {
          byId = new Map(s.buildings.map((b) => [b.id, b]));
          storageKeys = new Set();
          for (const key in s.grid.tiles) {
            if (isStorageBuilding(byId.get(s.grid.tiles[key]))) storageKeys.add(key);
          }
          storageKeysOf = s.grid.tiles;
        }
        // Склад сети — та же база: груз в него и из него красится как груз в базу и из базы.
        const isStorageKey = (key: string) => key === baseKey || storageKeys.has(key);
        // С запасом в четверть экрана: камера едет между перерисовками стрелок.
        const { x, y, zoom } = camRef.current;
        const { width, height } = app.renderer;
        const { shown, hidden } = pickFlows(
          flowEdges(flowWindow, now),
          cellCenter,
          {
            left: (-x - width / 4) / zoom,
            top: (-y - height / 4) / zoom,
            right: (-x + width * 1.25) / zoom,
            bottom: (-y + height * 1.25) / zoom,
          },
          MAP_FLOW_LIMIT.get(),
        );
        useUiStore.getState().setHiddenFlows(hidden);
        for (const edge of shown) {
          const width = flowWidth(edge.perSecond);
          if (width <= 0) continue;
          const consumerId = s.grid.tiles[edge.toKey];
          const consumer = consumerId ? byId.get(consumerId) : undefined;
          const need = Number(consumer?.consumption?.[edge.resource as ResourceType]?.toString() ?? 0);
          const buffered = Number(s.grid.buffers[edge.toKey]?.[edge.resource as ResourceType] ?? 0);
          const starved = isInputStarved(buffered, need);
          // Цвета расшифрованы в FlowLegend — менять только вместе с ней.
          const color = starved
            ? THEME_COLORS.cyberRed
            : edge.resource === 'energy'
              ? THEME_COLORS.cyberYellow
              : isStorageKey(edge.fromKey)
                ? THEME_COLORS.cyberBlue
                : isStorageKey(edge.toKey)
                  ? THEME_COLORS.purple
                  : THEME_COLORS.cyberGreen;

          const a = cellCenter(edge.from.x, edge.from.y);
          const b = cellCenter(edge.to.x, edge.to.y);
          const dx = b.px - a.px;
          const dy = b.py - a.py;
          const len = Math.hypot(dx, dy);
          if (len < 1) continue;
          const ux = dx / len;
          const uy = dy / len;
          flowLayer
            .moveTo(a.px, a.py)
            .lineTo(b.px, b.py)
            .stroke({ color, width, alpha: 0.7, cap: 'round' });
          // Наконечник на 60 % пути: у самой клетки его закрыла бы иконка потребителя.
          const tipX = a.px + dx * 0.6;
          const tipY = a.py + dy * 0.6;
          const head = 4 + width;
          flowLayer
            .poly([
              tipX + ux * head,
              tipY + uy * head,
              tipX - uy * head * 0.6,
              tipY + ux * head * 0.6,
              tipX + uy * head * 0.6,
              tipY - ux * head * 0.6,
            ])
            .fill({ color, alpha: 0.9 });
        }
      };
      app.ticker.add(drawFlows);

      // Бейджи уровня — своим слоем над иконками, см. badgeLayerRef.
      const badgeLayer = new PIXI.Container();
      badgeLayerRef.current = badgeLayer;
      world.addChild(badgeLayer);

      const badgeGfx = new PIXI.Graphics();
      badgeGfxRef.current = badgeGfx;
      badgeLayer.addChild(badgeGfx);

      /*
       * Отдельный слой для рамки выделения. Она обновляется на каждый кадр протяжки, и рисовать
       * её в общем `g` значило бы перерисовывать вместе с ней всю карту 60 раз в секунду.
       */
      const boxLayer = new PIXI.Graphics();
      const boxGroup = new PIXI.Container();
      boxGroup.isRenderGroup = true;
      boxGroup.addChild(boxLayer);
      world.addChild(boxGroup);

      // Пустой clear() каждый кадр стоил 4 % процессора: pixi считает слой изменённым (п. 82).
      let boxShown = false;
      const drawSelectionBox = () => {
        const box = boxRef.current;
        if (!box.active && !boxShown) return;
        boxLayer.clear();
        frameGate.sceneChanged();
        boxShown = box.active;
        if (!box.active) return;

        const x = Math.min(box.startWorldX, box.curWorldX);
        const y = Math.min(box.startWorldY, box.curWorldY);
        const w = Math.abs(box.curWorldX - box.startWorldX);
        const h = Math.abs(box.curWorldY - box.startWorldY);
        if (w < 1 && h < 1) return;

        boxLayer
          .rect(x, y, w, h)
          .fill({ color: THEME_COLORS.cyberYellow, alpha: 0.08 })
          .stroke({ color: THEME_COLORS.cyberYellow, width: 1.5, alpha: 0.9 });
      };

      app.ticker.add(drawSelectionBox);

      layersRef.current = {
        cells: { layer: cellLayer, items: [], used: 0 },
        zone,
        icons: { layer: textLayer, items: [], used: 0 },
        unpowered,
        bars,
        live,
        liveIcons: { layer: liveIconLayer, items: [], used: 0 },
        selection,
      };
      // Слои новые и пустые: после пересоздания app (StrictMode, смена слота) рисуем всё заново.
      redraw.invalidate();
      frameGate.sceneChanged();
      selectionDirtyRef.current = true;
      zoneDirtyRef.current = true;
      liveShownRef.current = false;
      let frameFailed = false;
      // До отрисовки кадра (у неё приоритет ниже), поэтому новое видно в том же кадре.
      app.ticker.add(() => {
        if (frameFailed) return;
        try {
          frameRef.current();
        } catch (error) {
          frameFailed = true;
          setFrameError({ error });
        }
      });

      /*
       * Вывод кадра — только когда есть что показать (core/systems/mapFrameGate.ts). Свой вызов
       * вместо того, что ставит pixi: тот рисует на каждом кадре экрана. Приоритет прежний —
       * после всех слушателей, готовящих сцену.
       */
      app.ticker.remove(app.render, app);
      app.ticker.add(
        () => {
          const { x, y, zoom } = camRef.current;
          const { width: w, height: h, resolution: density } = app.renderer;
          const view = { x, y, zoom, w, h, density };
          if (frameGate.take(performance.now(), view, getCachedSettings().graphics.targetFPS)) app.render();
        },
        undefined,
        PIXI.UPDATE_PRIORITY.LOW,
      );

      app.canvas.style.display = 'block';
      app.canvas.style.width = '100%';
      app.canvas.style.height = '100%';

      // Почему размер сцены, а не канваса, — см. pointerToScene (аудит 12.2026, п. 7).
      const toScene = (e: { clientX: number; clientY: number }) =>
        pointerToScene(e.clientX, e.clientY, app.canvas.getBoundingClientRect(), {
          w: app.renderer.width,
          h: app.renderer.height,
        });

      const screenToWorld = (sx: number, sy: number) => {
        const cam = camRef.current;
        return {
          x: (sx - cam.x) / cam.zoom,
          y: (sy - cam.y) / cam.zoom,
        };
      };

      /**
       * Клетки со зданиями внутри текущей рамки.
       *
       * Идём по ЗАНЯТЫМ клеткам (grid.tiles), а не по прямоугольнику сетки: рамкой на
       * отдалённой камере можно накрыть десятки тысяч клеток, а зданий там единицы.
       */
      const tilesInBox = (): string[] => {
        const box = boxRef.current;
        const minX = Math.min(box.startWorldX, box.curWorldX);
        const maxX = Math.max(box.startWorldX, box.curWorldX);
        const minY = Math.min(box.startWorldY, box.curWorldY);
        const maxY = Math.max(box.startWorldY, box.curWorldY);

        const s = useGameStore.getState();
        const g = s.galaxies.activePlatformId
          ? s.galaxies.platforms.find((p) => p.id === s.galaxies.activePlatformId)?.grid || s.grid
          : s.grid;

        const baseKey = `${getBasePos(g).x},${getBasePos(g).y}`;
        const out: string[] = [];

        for (const key of Object.keys(g.tiles)) {
          if (key === baseKey) continue; // ядро базы снести нельзя, выделять его незачем
          const comma = key.indexOf(',');
          const gx = Number(key.slice(0, comma));
          const gy = Number(key.slice(comma + 1));
          if (!Number.isFinite(gx) || !Number.isFinite(gy)) continue;

          // Центр клетки — попадание по центру предсказуемее, чем по любому касанию рамкой.
          const { px, py } = cellCenter(gx, gy);

          if (px >= minX && px <= maxX && py >= minY && py <= maxY) out.push(key);
        }

        return out;
      };

      const handlePrimaryClick = (sx: number, sy: number) => {
        const wp = screenToWorld(sx, sy);

        /*
         * На витрине клик только показывает, что стоит на клетке (плашка витрины). Ни выбора
         * клетки базы, ни постройки: координаты витрины к сетке базы отношения не имеют.
         */
        const showcaseState = useShowcaseStore.getState();
        if (showcaseState.active && showcaseState.grid) {
          const gp = pixelToGrid(wp.x, wp.y);
          const inside =
            gp.x >= 0 && gp.y >= 0 && gp.x < showcaseState.grid.width && gp.y < showcaseState.grid.height;
          playSfx('click');
          showcaseState.select(inside ? gp : null);
          return;
        }

        const s = useGameStore.getState();

        // Получаем актуальный grid из store (не из замыкания!)
        const currentGrid = s.galaxies.activePlatformId 
          ? s.galaxies.platforms.find(p => p.id === s.galaxies.activePlatformId)?.grid || s.grid
          : s.grid;

        const { x, y } = pixelToGrid(wp.x, wp.y);
        const pos = { x, y };
        const key = `${x},${y}`;
        const base = getBasePos(currentGrid);
        const occupied =
          Boolean(currentGrid.tiles[key]) ||
          // На платформе ядра базы нет: её центральная клетка — обычная.
          (!s.galaxies.activePlatformId && x === base.x && y === base.y);

        const action = resolveMapClick({
          x,
          y,
          width: currentGrid.width,
          height: currentGrid.height,
          occupied,
          armed: Boolean(currentGrid.selectedBuildId),
        });
        if (action === 'ignore') return;

        // Звук клика по клетке (bigplan.md, пункт 16).
        playSfx('click');

        /*
         * Здание в руке — нажатие ставит его, а клетку не выбирает: выбор открывал её панель поверх того,
         * что игрок смотрел, а на телефоне — поверх самой карты (bigplan 73). То же с занятой клеткой на
         * телефоне: инспектор там закрыл бы поле, поэтому стор просто назовёт причину отказа.
         */
        if (action === 'place' || (currentGrid.selectedBuildId && isPanelFullscreen())) {
          requestPlacement(pos);
          return;
        }

        selectTile(pos);
        const again = currentGrid.selected?.x === x && currentGrid.selected?.y === y;
        const panel = action === 'select' && again ? panelOnRepeat(occupied, useUiStore.getState().section) : null;
        if (panel) useUiStore.getState().open(panel);
      };

      /*
       * Свободное панорамирование: камера прижимается не к краям сетки, а только к правилу
       * «сетка не уезжает из кадра целиком» — вся математика и разбор прежнего поведения
       * лежат в core/math/cameraClamp.ts (там же тесты).
       */
      const updateCameraClamp = () => {
        const cam = camRef.current;
        const r = app.renderer;

        const ws = worldSizeRef.current;
        const next = clampCamera(
          cam.x,
          cam.y,
          { w: r.width, h: r.height },
          { w: ws.w * cam.zoom, h: ws.h * cam.zoom },
        );
        cam.x = next.x;
        cam.y = next.y;

        const world = worldRef.current;
        if (world) {
          world.position.set(cam.x, cam.y);
          world.scale.set(cam.zoom);
        }
        useCameraView.setState({ visible: visibleWorld(cam, { w: r.width, h: r.height }) });
      };

      const fitCamera = () => {
        const cam = camRef.current;
        if (cam.interacted) return;
        const r = app.renderer;
        const vw = r.width;
        const vh = r.height;
        const ws = worldSizeRef.current;
        if (!(ws.w > 0 && ws.h > 0 && vw > 0 && vh > 0)) return;

        /*
         * Витрина читается сверху вниз: жилы, состояния, весь каталог. Вписываем её по ширине и
         * прижимаем к верху под плашку. Зум не ниже 0.8: при меньшем карта прячет значки
         * паузы, звёзды и бейджи уровня (showDetailedText), а ради них витрина и открыта.
         */
        if (useShowcaseStore.getState().active) {
          cam.zoom = clamp(Math.min((vw * 0.94) / ws.w, 1.6), 0.8, ZOOM_MAX);
          cam.x = (vw - ws.w * cam.zoom) / 2;
          cam.y = SHOWCASE_TOP_OFFSET_PX;
          updateCameraClamp();
          return;
        }

        /*
         * Платформа целиком — в свободной части экрана: сверху её плашка, справа раздел
         * «Платформы», из которого на неё и заходят. На телефоне раздел закрывает всё, поэтому
         * там его ширину не вычитаем: увидеть поле можно, только закрыв его.
         */
        if (useGameStore.getState().galaxies.activePlatformId) {
          const drawer = document.querySelector<HTMLElement>('.hud-drawer')?.offsetWidth ?? 0;
          const freeW = drawer < vw * 0.6 ? vw - drawer : vw;
          // Плашка бывает и строкой, и в полный рост: место под неё меряем (bigplan 77).
          const banner = document.querySelector('.hud-free[data-map-notice] > *')?.getBoundingClientRect();
          const top = banner && banner.height > 0 ? banner.bottom - app.canvas.getBoundingClientRect().top : 0;
          const freeH = Math.max(vh * 0.4, vh - top);
          cam.zoom = clamp(Math.min(freeW / ws.w, freeH / ws.h) * 0.92, ZOOM_MIN, PLATFORM_FIT_ZOOM_MAX);
          cam.x = (freeW - ws.w * cam.zoom) / 2;
          cam.y = vh - freeH + (freeH - ws.h * cam.zoom) / 2;
          updateCameraClamp();
          return;
        }

        // Получаем текущий grid из store
        const currentGrid = useGameStore.getState().grid;
        
        // Вычисляем позицию базы в пиксельных координатах
        const basePos = getBasePos(currentGrid);
        const { px: baseCenterX, py: baseCenterY } = cellCenter(basePos.x, basePos.y);

        // Подбираем zoom чтобы база была в центре экрана
        const fit = Math.min(vw / ws.w, vh / ws.h) * 1.2; // Немного ближе для лучшего обзора
        cam.zoom = clamp(fit, ZOOM_MIN, ZOOM_MAX);
        
        // Позиционируем камеру так чтобы база была в центре экрана
        cam.x = vw / 2 - baseCenterX * cam.zoom;
        cam.y = vh / 2 - baseCenterY * cam.zoom;
        
        updateCameraClamp();
      };

      updateCameraClampRef.current = updateCameraClamp;
      fitCameraRef.current = fitCamera;

      /*
       * СВОБОДНАЯ ЧАСТЬ КАРТЫ (bigplan 71): без открытой панели, рельса и карточки цели, если та во
       * всю ширину. Меряем по экрану: ширины задаёт стиль интерфейса, и вторая их копия разошлась бы.
       */
      const freeArea = (): ViewRect => {
        const free = { left: 0, top: 0, right: app.renderer.width, bottom: app.renderer.height };
        const origin = app.canvas.getBoundingClientRect();
        const map = app.canvas.closest('.hud-map');
        const rectOf = (selector: string) => map?.querySelector(selector)?.getBoundingClientRect();
        const drawer = rectOf('.hud-drawer');
        if (drawer) free.right = drawer.left - origin.left;
        const rail = rectOf('.hud-rail');
        if (rail && rail.width > rail.height) free.bottom = rail.top - origin.top;
        else if (rail) free.left = rail.right - origin.left;
        const guide = rectOf('.hud-guide');
        if (guide && guide.height > 0 && guide.width > (free.right - free.left) * 0.6) free.top = guide.bottom - origin.top;
        // Полоса «в руке» или «выделено»: клетка под ней не видна так же, как под рельсом (bigplan 77).
        const dock = rectOf('[data-map-dock]');
        if (dock && dock.height > 0 && dock.width > (free.right - free.left) * 0.6) {
          free.bottom = Math.min(free.bottom, dock.top - origin.top);
        }
        return free;
      };
      const wholeView = (): ViewRect => ({ left: 0, top: 0, right: app.renderer.width, bottom: app.renderer.height });
      /** Панель во весь экран свободной части не оставляет — тогда весь экран. */
      const freeOrWhole = (): ViewRect => {
        const free = freeArea();
        return free.right > free.left && free.bottom > free.top ? free : wholeView();
      };
      const revealCells = (keys: readonly string[], anchor?: string) => {
        const cam = camRef.current;
        const cells = (anchor ? [anchor] : keys).map(cellOf).map(({ x, y }) => cellCenter(x, y));
        if (cells.length === 0 || seesAny(cam, freeOrWhole(), cells)) return;
        Object.assign(cam, centerIn(cells[0], cam.zoom, freeOrWhole()));
        cam.interacted = true;
        updateCameraClamp();
        saveCameraThrottled(cam.x, cam.y, cam.zoom);
      };

      /*
       * ПАНЕЛЬ НЕ ПРЯЧЕТ ТО, РАДИ ЧЕГО ОТКРЫТА (bigplan 71). На планшете и на телефоне боком она
       * занимает полэкрана: нажатая клетка и база оказывались под ней, и куда ставишь — не видно.
       * Двигаем карту ровно настолько, чтобы клетка вышла; видна и так — карта стоит на месте.
       */
      const revealSelected = () => {
        if (useShowcaseStore.getState().active || !document.querySelector('.hud-drawer')) return;
        const { kind, grid: shownGrid } = activeGridOf(useGameStore.getState());
        const target = shownGrid.selected ?? (kind === 'base' ? getBasePos(shownGrid) : null);
        if (!target) return;
        const cam = camRef.current;
        const { px, py } = cellCenter(target.x, target.y);
        const point = { x: px * cam.zoom + cam.x, y: py * cam.zoom + cam.y };
        // Базу, которую игрок сам увёл за край экрана, не возвращаем.
        if (!shownGrid.selected && !isInside(point, wholeView())) return;
        const { dx, dy } = revealShift(point, HEX_SIZE * cam.zoom, freeArea());
        if (dx === 0 && dy === 0) return;
        cam.x += dx;
        cam.y += dy;
        updateCameraClamp();
        // У платформы своей сохранённой камеры нет: в сейве лежит камера базы. Камеру, которую игрок
        // ещё не трогал, тоже не пишем: иначе следующий вход взял бы её вместо раскладки под экран.
        if (kind === 'base' && cam.interacted) saveCameraThrottled(cam.x, cam.y, cam.zoom);
      };

      const showHint = () => {
        const hint = useUiStore.getState().mapHint;
        if (!hint) return;
        const cam = camRef.current;
        cam.zoom = Math.max(cam.zoom, HINT_ZOOM);
        Object.assign(cam, centerIn(cellCenter(hint.x, hint.y), cam.zoom, freeArea()));
        cam.interacted = true;
        updateCameraClamp();
        saveCameraThrottled(cam.x, cam.y, cam.zoom);
      };

      // В следующем кадре: панель к этому моменту уже встала на место или ушла.
      let viewFrame = 0;
      const nextFrame = (move: () => void) => {
        cancelAnimationFrame(viewFrame);
        viewFrame = requestAnimationFrame(move);
      };
      const unwatchPanel = useUiStore.subscribe((now, before) => {
        if (now.section !== before.section) leaveHandFor(now.section);
        if (now.mapHint !== before.mapHint) nextFrame(showHint);
        else if (now.section !== null && before.section === null) nextFrame(revealSelected);
      });
      const unwatchSelected = useGameStore.subscribe((now, before) => {
        if (now.grid === before.grid && now.galaxies === before.galaxies) return;
        if (now.galaxies.activePlatformId !== before.galaxies.activePlatformId) emptyHand();
        if (activeGridOf(now).grid.selected !== activeGridOf(before).grid.selected) nextFrame(revealSelected);
      });
      const unwatchView = () => {
        cancelAnimationFrame(viewFrame);
        unwatchPanel();
        unwatchSelected();
      };

      // Загружаем сохраненную позицию камеры из БД
      const savedCam = useGameStore.getState().grid;
      if (useGameStore.getState().galaxies.activePlatformId) {
        // В сейве лежит камера базы, а на экране платформа (карта пересобрана, пока игрок на ней).
        fitCamera();
      } else if (typeof savedCam.cameraX === 'number' && typeof savedCam.cameraY === 'number' && typeof savedCam.cameraZoom === 'number') {
        const cam = camRef.current;
        cam.zoom = clamp(savedCam.cameraZoom, ZOOM_MIN, ZOOM_MAX);
        cam.x = savedCam.cameraX;
        cam.y = savedCam.cameraY;
        // Сдвиг записан в пикселях того экрана: телефон после компьютера открывал пустоту за базой (bigplan 77).
        if (savedCam.cameraCenter) Object.assign(cam, centerIn(savedCam.cameraCenter, cam.zoom, wholeView()));
        cam.interacted = true;
        updateCameraClamp();
        // Экран меньше прежнего: точка та же, а базы на нём может и не быть. Своё положение карта теряет только тогда.
        const base = getBasePos(savedCam);
        const homes = [base, ...Object.keys(savedCam.tiles).map(cellOf)].map(({ x, y }) => cellCenter(x, y));
        if (!seesAny(cam, freeOrWhole(), homes)) {
          Object.assign(cam, centerIn(cellCenter(base.x, base.y), cam.zoom, freeOrWhole()));
          updateCameraClamp();
        }
      } else {
        fitCamera();
      }

      /*
       * КАСАНИЯ (аудит 12.2026, п. 100 и 114). Пальцы ведём теми же pointer-событиями, что и
       * мышь, а не отдельным набором touch-обработчиков: два независимых слушателя одного жеста
       * спорили бы, перетаскивание это или щипок.
       */
      const touches = new Map<number, { x: number; y: number }>();
      let pinch: PinchStart | null = null;
      let lastTap: MapTap | null = null;

      /** Здание под точкой экрана: «x,y» или null. */
      const buildingAt = (sx: number, sy: number): string | null => {
        const wp = screenToWorld(sx, sy);
        const gp = pixelToGrid(wp.x, wp.y);
        const key = `${gp.x},${gp.y}`;
        return activeGridOf(useGameStore.getState()).grid.tiles[key] ? key : null;
      };

      /*
       * ДОЛГОЕ КАСАНИЕ НАЧИНАЕТ ВЫДЕЛЕНИЕ (bigplan 77). Клавиши Shift у пальца нет, и выделить два разных здания с
       * телефона было нельзя вовсе: начать можно было только с «Выделить все такие же».
       */
      let longPress: ReturnType<typeof setTimeout> | undefined;
      const stopLongPress = () => {
        clearTimeout(longPress);
        longPress = undefined;
      };
      const startLongPress = (sx: number, sy: number) => {
        stopLongPress();
        if (useShowcaseStore.getState().active) return;
        const key = buildingAt(sx, sy);
        if (!key || useUiStore.getState().selectedTiles.includes(key)) return;
        longPress = setTimeout(() => {
          longPress = undefined;
          // Палец ещё на экране: это касание своё уже сделало и нажатием не станет.
          panRef.current.candidate = false;
          dropBuilding();
          useGameStore.getState().selectTile(null);
          useUiStore.getState().toggleSelectedTile(key);
        }, LONG_PRESS_MS);
      };

      /** Щипок по двум первым пальцам. Второй палец отменяет и касание, и перетаскивание. */
      const beginPinch = () => {
        const [a, b] = [...touches.values()];
        pinch = startPinch(a, b, camRef.current);
        camRef.current.interacted = true;
        panRef.current.active = false;
        panRef.current.candidate = false;
      };

      const onPointerDown = (e: PointerEvent) => {
        const { x: sx, y: sy } = toScene(e);

        if (e.pointerType === 'touch') {
          touches.set(e.pointerId, { x: sx, y: sy });
          if (touches.size === 1) startLongPress(sx, sy);
          if (touches.size >= 2) {
            stopLongPress();
            (app.canvas as any).setPointerCapture?.(e.pointerId);
            if (touches.size === 2) beginPinch();
            return;
          }
        }

        // Pan: Space+drag or middle mouse.
        if (spaceRef.current || (e as any).button === 1) {
          camRef.current.interacted = true;
          panRef.current.active = true;
          panRef.current.candidate = false;
          panRef.current.lastX = sx;
          panRef.current.lastY = sy;
          (app.canvas as any).setPointerCapture?.(e.pointerId);
          return;
        }

        /*
         * Alt+drag — рамка выделения. Alt, а не просто drag: левое перетаскивание уже занято
         * панорамированием (viewport.md), и отбирать его нельзя. Shift дополняет выделение.
         */
        // На витрине массового выделения нет: действовать по её клеткам нечем.
        if ((e as any).button === 0 && e.altKey && !useShowcaseStore.getState().active) {
          const wp = screenToWorld(sx, sy);
          boxRef.current.active = true;
          boxRef.current.additive = e.shiftKey;
          boxRef.current.startWorldX = wp.x;
          boxRef.current.startWorldY = wp.y;
          boxRef.current.curWorldX = wp.x;
          boxRef.current.curWorldY = wp.y;
          panRef.current.candidate = false;
          panRef.current.active = false;
          useUiStore.getState().setBoxSelecting(true);
          (app.canvas as any).setPointerCapture?.(e.pointerId);
          return;
        }

        // Default behavior (viewport.md): left button starts a drag candidate.
        // If movement exceeds a threshold, we pan; otherwise we treat it as a click on pointerup.
        if ((e as any).button === 0) {
          panRef.current.candidate = true;
          panRef.current.active = false;
          panRef.current.startX = sx;
          panRef.current.startY = sy;
          panRef.current.lastX = sx;
          panRef.current.lastY = sy;
          (app.canvas as any).setPointerCapture?.(e.pointerId);
        }
      };

      /**
       * Палец поднят (или отобран системой) во время щипка. Оставшийся палец продолжает
       * перетаскивание с того места, где стоит, — и не превращается в нажатие на клетку, когда
       * его тоже поднимут.
       */
      const endTouch = (e: PointerEvent): boolean => {
        stopLongPress();
        if (e.pointerType !== 'touch') return false;
        touches.delete(e.pointerId);
        if (!pinch) return false;
        if (touches.size >= 2) {
          beginPinch();
          return true;
        }
        pinch = null;
        const rest = [...touches.values()][0];
        if (rest) {
          panRef.current.active = true;
          panRef.current.lastX = rest.x;
          panRef.current.lastY = rest.y;
        }
        saveCameraThrottled(camRef.current.x, camRef.current.y, camRef.current.zoom);
        return true;
      };

      /*
       * Жест отобрала система: шторка уведомлений, звонок, жест «назад». Раньше отмена шла через
       * onPointerUp и считалась нажатием — здание ставилось там, где палец прервали.
       */
      const onPointerCancel = (e: PointerEvent) => {
        if (endTouch(e)) return;
        panRef.current.active = false;
        panRef.current.candidate = false;
        if (boxRef.current.active) {
          boxRef.current.active = false;
          useUiStore.getState().setBoxSelecting(false);
        }
      };

      /*
       * Касание само по себе рождает ещё и мышиные события с `click` — и достаются они не карте, а
       * тому, что под пальцем В ЭТОТ МОМЕНТ, то есть панели, которую касание только что открыло:
       * «СНЕСТИ» срабатывало в 4 касаниях из 4 (аудит 12.2026, п. 114). Нажатие мы уже обработали
       * на pointerup, поэтому продолжение отменяем.
       */
      const onTouchEnd = (e: TouchEvent) => {
        if (e.cancelable) e.preventDefault();
        // Вместе с мышиными событиями отменилось и снятие фокуса: клавиатура осталась бы открытой.
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && focused !== document.body) focused.blur();
      };

      // Двойное нажатие: второе касание (или клик мыши) — настоящее, но уже по панели.
      const onWindowClickCapture = (e: MouseEvent) => {
        if (e.target === app.canvas) return;
        if (!isGhostClick(lastTap, { x: e.clientX, y: e.clientY, at: e.timeStamp, detail: e.detail })) return;
        e.preventDefault();
        e.stopImmediatePropagation();
      };

      const onPointerUp = (e: PointerEvent) => {
        if (endTouch(e)) return;

        // Завершение рамки выделения: считаем попавшие клетки и кладём в UI-стор.
        if (boxRef.current.active) {
          boxRef.current.active = false;
          (app.canvas as any).releasePointerCapture?.(e.pointerId);
          useUiStore.getState().setBoxSelecting(false);

          const keys = tilesInBox();
          const ui = useUiStore.getState();
          // Выделяют, чтобы сделать что-то с выделенным: здание в руке ждало бы другого нажатия.
          if (keys.length > 0) dropBuilding();
          if (boxRef.current.additive) ui.addSelectedTiles(keys);
          else ui.setSelectedTiles(keys);
          return;
        }

        const wasActive = panRef.current.active;
        const wasCandidate = panRef.current.candidate;

        if (wasActive || wasCandidate) {
          panRef.current.active = false;
          panRef.current.candidate = false;
          (app.canvas as any).releasePointerCapture?.(e.pointerId);
        }

        // If it was just a click (candidate but not active drag), execute click logic now.
        if (wasCandidate && !wasActive) {
          const { x: sx, y: sy } = toScene(e);

          /*
           * Shift+клик — добавить/убрать одну клетку в выделении, не трогая режим постройки.
           * Обычный клик по карте при непустом выделении его сбрасывает: иначе выделение
           * «залипает» и следующее массовое действие сработает не по тем клеткам.
           */
          if (e.shiftKey && !useShowcaseStore.getState().active) {
            const wp = screenToWorld(sx, sy);
            const gp = pixelToGrid(wp.x, wp.y);
            const s = useGameStore.getState();
            const g = s.galaxies.activePlatformId
              ? s.galaxies.platforms.find((p) => p.id === s.galaxies.activePlatformId)?.grid || s.grid
              : s.grid;
            // Мимо поля — мимо: прижатая к краю клетка попадала под массовый снос (п. 183).
            if (!isInsideField(gp.x, gp.y, g.width, g.height)) return;
            const key = `${gp.x},${gp.y}`;
            // Пустую клетку выделять нечего — массовые действия работают по зданиям.
            if (g.tiles[key]) {
              dropBuilding();
              useUiStore.getState().toggleSelectedTile(key);
            }
            return;
          }

          if (useUiStore.getState().selectedTiles.length > 0) {
            /*
             * Пальцем клавишу Shift не зажать: пока что-то выделено, касание здания добавляет его или
             * убирает (bigplan 73). Начинают выделение долгим касанием здания, из инспектора или списка
             * «Здания», снимают — крестиком полосы или касанием пустой клетки.
             */
            if (e.pointerType === 'touch') {
              const key = buildingAt(sx, sy);
              lastTap = { x: e.clientX, y: e.clientY, at: e.timeStamp };
              if (key) useUiStore.getState().toggleSelectedTile(key);
              else useUiStore.getState().clearSelectedTiles();
              return;
            }
            useUiStore.getState().clearSelectedTiles();
          }

          lastTap = { x: e.clientX, y: e.clientY, at: e.timeStamp };
          handlePrimaryClick(sx, sy);
        }
      };

      const onKeyDown = () => {
        // Key handling removed - no longer needed for link management
      };

      const onContextMenu = (e: MouseEvent) => {
        e.preventDefault();
        // Правая кнопка освобождает руку. Долгое касание тоже шлёт contextmenu — его не трогаем.
        if ((e as PointerEvent).pointerType !== 'touch') dropBuilding();
      };

      const onPointerMove = (e: PointerEvent) => {
        const { x: sx, y: sy } = toScene(e);

        if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
          touches.set(e.pointerId, { x: sx, y: sy });
          if (pinch) {
            const [a, b] = [...touches.values()];
            Object.assign(camRef.current, pinchCamera(pinch, a, b, { min: ZOOM_MIN, max: ZOOM_MAX }));
            updateCameraClamp();
            saveCameraThrottled(camRef.current.x, camRef.current.y, camRef.current.zoom);
            return;
          }
        }

        // Протяжка рамки: только обновляем ref, отрисовка идёт в тикере Pixi.
        if (boxRef.current.active) {
          const wp = screenToWorld(sx, sy);
          boxRef.current.curWorldX = wp.x;
          boxRef.current.curWorldY = wp.y;
          return;
        }

        if (panRef.current.active) {
          const dx = sx - panRef.current.lastX;
          const dy = sy - panRef.current.lastY;
          camRef.current.x += dx;
          camRef.current.y += dy;
          panRef.current.lastX = sx;
          panRef.current.lastY = sy;
          updateCameraClamp();
          // Сохраняем позицию камеры в БД (throttled)
          saveCameraThrottled(camRef.current.x, camRef.current.y, camRef.current.zoom);
          return;
        }

        if (panRef.current.candidate) {
          const dx = sx - panRef.current.startX;
          const dy = sy - panRef.current.startY;
          if (Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
            stopLongPress();
            showMapTip(null);
            camRef.current.interacted = true;
            panRef.current.active = true;
            panRef.current.lastX = sx;
            panRef.current.lastY = sy;
          }
          return;
        }

        // Кнопка не нажата — мышь просто ведут над картой. У пальца наведения нет, а витрина подписана сама.
        if (e.pointerType !== 'touch' && !useShowcaseStore.getState().active) {
          const wp = screenToWorld(sx, sy);
          const cell = pixelToGrid(wp.x, wp.y);
          const key = `${cell.x},${cell.y}`;
          const { zoom, x, y } = camRef.current;
          const { px, py } = cellCenter(cell.x, cell.y);
          const { grid: shownGrid } = activeGridOf(useGameStore.getState());
          const vein = shownGrid.deposits?.[key] && !shownGrid.tiles[key];
          showMapTip(vein ? { key, x: px * zoom + x, y: (py - HEX_HEIGHT / 2) * zoom + y } : null);
        }
      };

      const onWheel = (e: WheelEvent) => {
        e.preventDefault();

        camRef.current.interacted = true;
        showMapTip(null);

        const { x: sx, y: sy } = toScene(e);

        const cam = camRef.current;
        const before = screenToWorld(sx, sy);

        const dir = e.deltaY > 0 ? 1 : -1;
        const factor = dir > 0 ? 0.92 : 1.08;
        const nextZoom = clamp(cam.zoom * factor, ZOOM_MIN, ZOOM_MAX);
        if (Math.abs(nextZoom - cam.zoom) < 0.0001) return;

        cam.zoom = nextZoom;
        // Keep world point under cursor stable
        cam.x = sx - before.x * cam.zoom;
        cam.y = sy - before.y * cam.zoom;
        updateCameraClamp();
        // Сохраняем позицию камеры в БД (throttled)
        saveCameraThrottled(cam.x, cam.y, cam.zoom);
        /*
         * Здесь сетка сама дорастала до размера видимой области при отдалении колесом
         * (expandGrid) — с новой случайной полосой месторождений. Размер поля меняет только
         * покупка «Расширить поле» (Ядро ИКАРа → Производство).
         */
      };

      const onKeyDownLocal = (e: KeyboardEvent) => {
        if (e.key === ' ') spaceRef.current = true;
      };
      const onKeyUpLocal = (e: KeyboardEvent) => {
        if (e.key === ' ') spaceRef.current = false;
      };

      const ro = new ResizeObserver(() => {
        if (!containerRef.current) return;
        const r = containerRef.current.getBoundingClientRect();
        // Карту спрятали, а не сжали: камеру, прижатую к полю в один пиксель, назад не вернуть.
        if (r.width < 1 || r.height < 1) return;
        const before = { w: app.renderer.width, h: app.renderer.height };
        // Плотность — тоже здесь: окно переносят на другой монитор, а страницу масштабируют.
        app.renderer.resize(Math.floor(r.width), Math.floor(r.height), canvasDensity());
        if (!camRef.current.interacted) fitCamera();
        else {
          Object.assign(camRef.current, keepCenter(camRef.current, before, { w: app.renderer.width, h: app.renderer.height }));
          updateCameraClamp();
        }
        // Экран повернули — панель встала на другое место.
        nextFrame(revealSelected);
      });
      ro.observe(containerEl);

      const onPointerLeave = () => showMapTip(null);

      /*
       * ПОТЕРЯ ВИДЕОКОНТЕКСТА (аудит 12.2026, п. 182): сон, обновление драйвера, нехватка
       * видеопамяти, фоновая вкладка на телефоне. Pixi восстанавливает сцену сам, кроме надписей:
       * картинку текста он рисует на временном холсте и сразу отдаёт холст в общий пул, так что
       * перезагрузить её в видеокарту не из чего — вместо уровней зданий оставались пустые
       * плашки. Пулы надписей собираем заново. Слушатель добавлен после pixi (его ставит
       * app.init), поэтому к этому моменту рендерер уже жив.
       */
      const onContextRestored = () => {
        for (const pool of [textPoolRef, badgePoolRef]) {
          for (const text of pool.current) text.destroy();
          pool.current = [];
        }
        redraw.invalidate();
      };
      app.canvas.addEventListener('webglcontextrestored', onContextRestored);

      app.canvas.addEventListener('pointerdown', onPointerDown);
      app.canvas.addEventListener('pointermove', onPointerMove);
      app.canvas.addEventListener('pointerup', onPointerUp);
      app.canvas.addEventListener('pointercancel', onPointerCancel);
      // passive: false — без этого браузер не даст отменить рождение `click`.
      app.canvas.addEventListener('touchend', onTouchEnd, { passive: false });
      window.addEventListener('click', onWindowClickCapture, true);
      app.canvas.addEventListener('pointerleave', onPointerLeave);
      app.canvas.addEventListener('contextmenu', onContextMenu);
      app.canvas.addEventListener('wheel', onWheel, { passive: false });
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keydown', onKeyDownLocal);
      window.addEventListener('keyup', onKeyUpLocal);

      cleanupRef.current = () => {
        app.canvas.removeEventListener('webglcontextrestored', onContextRestored);
        app.canvas.removeEventListener('pointerdown', onPointerDown);
        app.canvas.removeEventListener('pointermove', onPointerMove);
        app.canvas.removeEventListener('pointerup', onPointerUp);
        app.canvas.removeEventListener('pointercancel', onPointerCancel);
        app.canvas.removeEventListener('touchend', onTouchEnd);
        window.removeEventListener('click', onWindowClickCapture, true);
        app.canvas.removeEventListener('pointerleave', onPointerLeave);
        app.canvas.removeEventListener('contextmenu', onContextMenu);
        app.canvas.removeEventListener('wheel', onWheel as any);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keydown', onKeyDownLocal);
        window.removeEventListener('keyup', onKeyUpLocal);
        ro.disconnect();
        stopLongPress();
        showMapTip(null);
      };

      // Подписка на событие перехода к базе
      const unsubscribeGoToBase = gameEvents.on(GAME_EVENTS.GO_TO_BASE, () => {
        const cam = camRef.current;
        // На витрине «к базе» значит «в начало витрины», на платформе — «к платформе»: ядра базы
        // на этих полях нет. Камеру базы не трогаем и не сохраняем.
        if (useShowcaseStore.getState().active || useGameStore.getState().galaxies.activePlatformId) {
          cam.interacted = false;
          fitCameraRef.current?.();
          return;
        }
        const basePos = getBasePos(useGameStore.getState().grid);

        // Устанавливаем удобный zoom
        cam.zoom = clamp(1.2, ZOOM_MIN, ZOOM_MAX);

        // База — в середине свободной части карты: на планшете середина экрана лежит под панелью
        // (bigplan 71). Панель во весь экран свободной части не оставляет — тогда по середине поля.
        Object.assign(cam, centerIn(cellCenter(basePos.x, basePos.y), cam.zoom, freeOrWhole()));
        cam.interacted = true;
        
        updateCameraClampRef.current?.();
        saveCameraThrottled(cam.x, cam.y, cam.zoom);
      });

      // Нажатие на мини-карту: масштаб не трогаем, точка — в середину свободной части.
      const moveTo = (px: number, py: number) => {
        const cam = camRef.current;
        Object.assign(cam, centerIn({ px, py }, cam.zoom, freeOrWhole()));
        cam.interacted = true;
        updateCameraClamp();
        saveCameraThrottled(cam.x, cam.y, cam.zoom);
      };
      // Полоса выделения и панель к следующему кадру уже встали на место или ушли.
      const releaseCamera = provideCamera({ moveTo, reveal: (keys, anchor) => nextFrame(() => revealCells(keys, anchor)) });

      // Добавляем отписку в cleanup
      const originalCleanup = cleanupRef.current;
      cleanupRef.current = () => {
        originalCleanup?.();
        releaseCamera();
        unsubscribeGoToBase();
        unwatchView();
        // Недописанное не дописываем: слот к этому моменту мог смениться, и камера ушла бы в чужую партию.
        clearTimeout(cameraSaveRef.current.timer);
        cameraSaveRef.current.timer = undefined;
      };
    })();

    return () => {
      destroyed = true;
      const app = appRef.current;
      if (app) {
        cleanupRef.current?.();
        cleanupRef.current = null;

        // If init hasn't finished yet, it will self-destroy in the async init block.
        if (initializedRef.current) {
          try {
            // Удаляем canvas вручную перед destroy
            if (app.canvas && app.canvas.parentNode) {
              app.canvas.parentNode.removeChild(app.canvas);
            }
            // Destroy без параметров или с одним объектом опций
            app.destroy(true, {
              children: true,
              texture: true,
              textureSource: true,
            });
          } catch (e) {
            console.warn('Error destroying PixiJS app:', e);
          }
        }
      }
      appRef.current = null;
      graphicsRef.current = null;
      starsRef.current = null;
      textLayerRef.current = null;
      badgeLayerRef.current = null;
      badgeGfxRef.current = null;
      worldRef.current = null;
      layersRef.current = null;
      /*
       * Пулы обнуляем вместе со сценой: app.destroy(children) уже уничтожил сами объекты, и
       * попытка переиспользовать их после пересоздания канваса (StrictMode, смена карты)
       * кончилась бы addChild уничтоженного текста.
       */
      textPoolRef.current = [];
      badgePoolRef.current = [];
      initializedRef.current = false;
      updateCameraClampRef.current = null;
      fitCameraRef.current = null;

      if (containerRef.current) {
        // In case canvas wasn't removed for any reason
        containerRef.current.innerHTML = '';
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * СЦЕНА: поле, здания, жилы, подписи. Всё, что не движется само по себе; движущееся и полосы
   * эффективности рисуют функции ниже по клеткам, которые она собрала в cellsRef.
   *
   * Возвращает нарисованный диапазон клеток, null — карта ещё не создана.
   */
  const drawScene = useCallback((): CellRange | null => {
    const app = appRef.current;
    const g = graphicsRef.current;
    const layers = layersRef.current;
    const textLayer = textLayerRef.current;
    const badgeLayer = badgeLayerRef.current;
    const badgeGfx = badgeGfxRef.current;
    if (!app || !g || !layers) return null;

    // Правка палитры карты: подписи захватили цвет при создании (см. syncTextStyleColors).
    // Фон канваса прозрачный — его цвет CSS обёртки, перекрашивать в pixi нечего.
    syncTextStyleColors();
    // Сеттер tint сам выходит, если цвет тот же, — присваивать каждую отрисовку дёшево.
    if (starsRef.current) {
      starsRef.current.blue.tint = THEME_COLORS.cyberBlue;
      starsRef.current.text.tint = THEME_COLORS.cyberText;
    }

    // Apply camera transform
    const world = worldRef.current;
    if (world) {
      world.position.set(camRef.current.x, camRef.current.y);
      world.scale.set(camRef.current.zoom);
    }

    g.clear();
    badgeGfx?.clear();
    layers.unpowered.clear();
    layers.icons.used = 0;
    layers.cells.used = 0;

    // НЕ удаляем детей - пул текстов управляется через visible

    /*
     * Фон поля и грунт под клетками переехали в отдельный статический слой (terrainTexture.ts).
     * Здесь только проверка ключа: пересобираем слой, если сменился размер карты или доехала
     * текстура подложки. Сам `g` фон больше не рисует — он бы закрыл грунт.
     */
    const terrainLayer = terrainLayerRef.current;
    if (terrainLayer) {
      const terrainOpts = { width: grid.width, height: grid.height };
      // Цвет фона поля — в ключе: слой рисуется один раз, и правка палитры карты иначе не дошла бы
      // до него до смены размера поля.
      const key = `${terrainLayerKey(terrainOpts)}|${THEME_COLORS.cyberDark}`;
      if (key !== terrainKeyRef.current) {
        buildTerrainLayer(terrainLayer, terrainOpts);
        terrainKeyRef.current = key;
      }
    }

    // Рисуем только клетки под экраном с запасом (culling); камера ушла за запас — рисуем снова.
    const cam = camRef.current;
    const drawnCells = visibleCells(
      cam,
      { w: app.renderer.width, h: app.renderer.height },
      { w: grid.width, h: grid.height },
      DRAW_MARGIN,
    );
    const { minX, maxX, minY, maxY } = drawnCells;

    // Что показывать на этом масштабе. Новый порог по zoom — только через mapDetail: смена
    // ступени обязана перерисовать сцену.
    const detail = mapDetail(cam.zoom);
    const { text: showText, fine: showDetailedText } = detail;
    // Со зданием в руке граница сети видна с любого расстояния: по ней выбирают клетку (телефон боком — всегда издалека).
    layers.zone.visible = detail.power || Boolean(grid.selectedBuildId);

    const cells = emptySceneCells(detail);
    cellsRef.current = cells;
    const { depositReserves } = readLive();

    // ПУЛ ТЕКСТОВЫХ ОБЪЕКТОВ: переиспользуем существующие объекты
    const textPool = textPoolRef.current;
    let textPoolIndex = 0;
    
    const getTextFromPool = (text: string, style: PIXI.TextStyle): PIXI.Text => {
      let t: PIXI.Text;
      if (textPoolIndex < textPool.length) {
        // Переиспользуем существующий объект
        t = textPool[textPoolIndex];
        t.text = text;
        /*
         * Стиль присваиваем ТОЛЬКО при смене: сеттер `style` в pixi 8 всегда вызывает
         * onViewUpdate(), то есть помечает текст грязным и заставляет пересчитать его текстуру.
         * Пока в пуле было два-три текста, это не замечалось, но бейдж уровня есть у каждого
         * здания.
         */
        if (t.style !== style) t.style = style;
        t.visible = true;
        // Прозрачность сбрасываем: слот мог достаться от вызывающего, который её приглушал.
        t.alpha = 1;
        // Подписи держим над иконками: слой отсортирован, а иконка может быть больше клетки.
        t.zIndex = TEXT_Z_INDEX;
        // Добавляем на слой если еще не добавлен
        if (textLayer && t.parent !== textLayer) {
          textLayer.addChild(t);
        }
      } else {
        // Создаем новый только если пул пуст
        t = new PIXI.Text({ text, style });
        t.zIndex = TEXT_Z_INDEX;
        textPool.push(t);
        if (textLayer) textLayer.addChild(t);
      }
      textPoolIndex++;
      return t;
    };

    /*
     * ПУЛ БЕЙДЖЕЙ УРОВНЯ. Отдельный от textPool, потому что живёт в другом слое (badgeLayer),
     * и заодно не делит слоты со штрафом логистики: тот двигает anchor и перекрашивает стиль.
     */
    const badgePool = badgePoolRef.current;
    let badgePoolIndex = 0;

    const getBadgeFromPool = (text: string, style: PIXI.TextStyle): PIXI.Text | null => {
      if (!badgeLayer) return null;
      let t: PIXI.Text;
      if (badgePoolIndex < badgePool.length) {
        t = badgePool[badgePoolIndex];
        t.text = text;
        // Стиль — только при смене: сеттер в pixi 8 всегда помечает текст грязным.
        if (t.style !== style) t.style = style;
        t.visible = true;
        if (t.parent !== badgeLayer) badgeLayer.addChild(t);
      } else {
        t = new PIXI.Text({ text, style });
        // Правый нижний угол клетки: привязка ставится один раз, все бейджи её не меняют.
        t.anchor.set(1, 1);
        badgePool.push(t);
        badgeLayer.addChild(t);
      }
      badgePoolIndex++;
      return t;
    };

    const drawIcon = (key: string, glyph: string, x: number, y: number, alpha = 1, tint?: number) =>
      drawTileIcon(layers.icons, key, glyph, x, y, alpha, tint);
    /** Залить клетку (или обвести: `ring`). `size` — доля клетки. */
    const paintCell = (shape: CellShape, px: number, py: number, color: number, alpha: number, size = 1) => {
      const sp = takeSprite(layers.cells, getCellTexture(shape));
      sp.anchor.set(0.5);
      sp.scale.set(CELL_TEXTURE_SCALE * size);
      sp.position.set(px, py);
      sp.tint = color;
      sp.alpha = alpha;
    };
    /*
     * Нарисовано ли это картинкой: ей ни подложка, ни цвет не нужны. Спрашиваем раз на вид, а не на клетку.
     */
    const visuals = getTileVisuals();
    const artByKey = new Map<string, boolean>();
    const hasArt = (key: string): boolean => {
      let art = artByKey.get(key);
      if (art === undefined) artByKey.set(key, (art = resolveTileVisual(key, visuals).art !== null));
      return art;
    };

    // Cells - рисуем только видимые
    const basePos = getBasePos(grid);

    // OPTIMIZATION: Prepare styles outside loop to avoid repeated object access
    // Радиус, в который вписана иконка клетки.
    const iconSpan = HEX_SIZE;

    // Low zoom optimization flags
    const isZoomVeryLow = detail.far;
    /*
     * Есть ли под клетками грунт. От этого зависит заливка ПУСТОЙ клетки: без подложки она
     * рисовалась `cyberDark` с альфой 0.4 (иначе пустая клетка ничем не отличалась бы от фона),
     * а поверх песка та же заливка просто гасит его в грязь. Заливки базы и зданий остаются:
     * они полупрозрачные, грунт сквозь них виден, и без них не отличить занятую клетку.
     */
    const hasTerrain = !!getTerrainTile();
    const buildingAlphaBoost = isZoomVeryLow ? 0.5 : 0.35;
    // Белый значок на светлом песке давал контраст 1,5 (bigplan 77): под ним тёмная плитка, а голубая у неё — грань.
    const plateColor = THEME_COLORS.cyberDark;
    const outlined: Array<CellPoint & { mark: VeinMark }> = [];
    const lowZoomStrokeAlpha = 0.9;
    
    // Кэшируем цвета чтобы не обращаться к THEME_COLORS в цикле
    const COLOR_BASE_FILL = THEME_COLORS.cyberGreen;
    const COLOR_HIGHLIGHT_FILL = THEME_COLORS.cyberYellow;
    const COLOR_BUILDING_FILL = THEME_COLORS.cyberBlue;
    const COLOR_DEFAULT_FILL = THEME_COLORS.cyberDark;
    
    // Отдельной COLOR_BASE_STROKE нет: у базы обводка совпадает с обычной (cyberGray).
    const COLOR_HIGHLIGHT_STROKE = THEME_COLORS.cyberYellow;
    const COLOR_BUILDING_STROKE = THEME_COLORS.cyberBlue;
    const COLOR_DEFAULT_STROKE = THEME_COLORS.cyberGray;

    // Выбран потребитель (не источник) энергии — покрытие рисуется ярче (Scens/19, этап 3.3).
    const selectedBuildDef = grid.selectedBuildId ? buildingsById[grid.selectedBuildId] : undefined;
    // Добытчику сеть не красим: зелёным были залиты и клетки, где он не встанет, — его жилы выделены сами (bigplan 77).
    const minerInHand = focus?.inHand === true;
    const coverageEmphasis = Boolean(selectedBuildDef) && !minerInHand && !((selectedBuildDef?.powerGridRadius ?? 0) > 0);
    /*
     * Логистическая эффективность клетки. В игре — расстояние до базы и зон складов; на витрине
     * штраф стоит только там, где его показывают, иначе рамки «-N%» легли бы на весь каталог.
     *
     * Как в шаге: штраф режет только выпуск, который везут, и только на базе. «−45 %» у солнечных
     * панелей, турелей и на платформе звало чинить то, что исправно (bigplan 73).
     */
    const logisticsAt = (x: number, y: number, buildingId: string) => {
      if (showcase) return showcase.logistics[`${x},${y}`] ?? 1;
      if (onPlatform || !buildingInfo[buildingId]?.delivers) return 1;
      return calculateLogisticsEfficiency({ x, y }, basePos, activeLogisticsHubs, buildingId, penaltyReduction);
    };

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const k = `${x},${y}`;
        // Access directly for speed (avoid Boolean wrap if possible in hot loop)
        const buildingId = grid.tiles[k];
        const hasBuilding = !!buildingId;
        // px, py — ЦЕНТР клетки в обеих геометриях.
        const { px, py } = cellCenter(x, y);

        const isBase = x === basePos.x && y === basePos.y;
        
        // Аннотация `number` осталась с тех пор, как THEME_COLORS был `as const` (литеральные типы
        // не давали перекрашивать ниже); теперь это геттеры параметров, и она просто явная.
        let fill: number = COLOR_DEFAULT_FILL;
        let alpha = hasTerrain ? 0 : 0.4;
        let strokeColor: number = COLOR_DEFAULT_STROKE;
        let strokeAlpha = 0.6;
        let strokeWidth = 1;

        // Плитка — пока на ней виден значок: издалека и под картинкой здание остаётся цветным пятном.
        const onPlate = showText && (isBase || (hasBuilding && !hasArt(tileVisualKey('building', buildingId))));
        if (isBase) {
             fill = onPlate ? plateColor : COLOR_BASE_FILL;
             alpha = onPlate ? PLATE_ALPHA : 0.3;
             if (onPlate) {
                 strokeColor = COLOR_BASE_FILL;
                 strokeAlpha = 1;
                 strokeWidth = 2;
             }
        } else if (hasBuilding) {
             const isHighlighted = showcase
               ? Boolean(showcase.highlighted[k])
               : grid.highlightedBuildingId && buildingId === grid.highlightedBuildingId;
             fill = onPlate ? plateColor : COLOR_BUILDING_FILL;
             alpha = onPlate ? PLATE_ALPHA : buildingAlphaBoost;
             if (isHighlighted) {
                 /*
                  * Подсветка — гранью, а не заливкой (Scens/17, §5.3): заливка 60 % закрывала
                  * арт здания ровно тогда, когда игрок его ищет. Лёгкий тон оставлен, чтобы
                  * клетка выделялась и на низком зуме, где рамки тонкие.
                  */
                 if (!onPlate) {
                     fill = COLOR_HIGHLIGHT_FILL;
                     alpha = 0.1;
                 }
                 strokeColor = COLOR_HIGHLIGHT_STROKE;
                 strokeAlpha = 1.0;
                 strokeWidth = 3;
             } else if (onPlate || isZoomVeryLow) {
                 strokeColor = COLOR_BUILDING_STROKE;
                 strokeAlpha = lowZoomStrokeAlpha;
                 strokeWidth = onPlate ? 1.5 : 2;
             }
        }
        
        // Полностью прозрачную заливку не выдаём: пустых клеток на карте подавляющее большинство.
        if (alpha > 0) paintCell('fill', px, py, fill, alpha);

        /*
         * Draw Stroke (Conditional).
         * Серая рамка вокруг ПУСТОЙ клетки была вторым способом обозначить границу; с грунтом
         * границу задаёт зазор между плитками, а рамка поверх песка читается как грязная обводка.
         * У базы и зданий обводка остаётся: она несёт статус (подсветка, низкий зум), а не сетку.
         */
        const outlinesEmptyCell = !isBase && !hasBuilding;
        const shouldDrawStroke =
          (showText || (hasBuilding && isZoomVeryLow)) && !(hasTerrain && outlinesEmptyCell);
        if (onPlate && strokeWidth < 2) {
           paintCell('ring', px, py, strokeColor, strokeAlpha);
        } else if (shouldDrawStroke) {
           const finalAlpha = strokeAlpha * (showText ? 0.5 : 1);
           traceCell(g, px, py);
           g.stroke({ color: strokeColor, width: strokeWidth, alpha: finalAlpha });
        }

        // --- OPTIMIZATION: Merged Power Overlay & Warnings ---
        if (detail.power) {
             const isPowered = poweredTiles.has(k);
             
             /*
              * 1. Зона энергосети. Выбран потребитель — покрытие ярче (Scens/19, этап 3.3): игрок выбирает клетку и
              * должен видеть, где здание будет запитано, а где встанет молча (ловушка радиуса из Scens/18, §7). Вне
              * сети — редкая штриховка: одного оттенка мало тому, кто не отличает зелёный от песка (bigplan 77).
              * Добытчику зону не красим вовсе: клетки, куда ставить, выделены сами.
              */
             if (!onPlate && !minerInHand) {
                 if (isPowered) paintCell('fill', px, py, THEME_COLORS.cyberGreen, coverageEmphasis ? 0.22 : 0.08);
                 else if (coverageEmphasis && !hasBuilding) paintCell('hatch', px, py, THEME_COLORS.cyberBlack, 0.35);
             }

             // 2. Logic for buildings (Source icons, Warnings)
             if (hasBuilding) {
                  const bRef = buildingsById[buildingId];
                  if (bRef) {
                      const isSource = bRef.powerGridRadius && bRef.powerGridRadius > 0;

                      // Source Icon (Lightning)
                      if (isSource && showDetailedText) {
                          drawIcon('special:power_source', '⚡', px, py - iconSpan / 4, 0.75);
                      }

                      // Warning Frame (Red) - Unpowered
                      if (!isSource && !isPowered) {
                           // Прозрачность мигает у всего слоя сразу, см. drawLive.
                           traceCell(layers.unpowered, px, py, 2);
                           layers.unpowered.stroke({ color: THEME_COLORS.cyberRed, width: 2 });
                           cells.unpowered++;

                           // Warning Icon — в левом верхнем углу клетки, но внутри её формы.
                           if (showDetailedText) {
                               drawIcon('special:warning', '⚠', px - iconSpan / 4, py - iconSpan / 4);
                            }
                      }
                  }
             }
        }


        if (showText) {
          if (isBase) {
            const icon = drawIcon('special:base', '🏠', px, py);
            // Рамка тревоги и красный домик под ударом — в drawLive.
            cells.base = { px, py, icon, tint: icon?.tint ?? 0xffffff };
          } else if (hasBuilding) {
            const evolutionLevel = grid.tileEvolutionLevels?.[k] || 0;
            // Optimization: Only compute if needed
            const currentEvolution = evolutionLevel > 0 ? getCurrentEvolution(buildingId, evolutionLevel) : null;
            
            // Используем visualUpgrade emoji если есть эволюция, иначе базовую эмодзи здания
            const emoji = currentEvolution?.visualUpgrade || getBuildingEmoji(buildingId);
            
            // Проверяем, отключено ли здание вручную
            const isDisabled = grid.tileDisabled?.[k] || false;

            /*
             * Стройка/улучшение в процессе (bigplan.md, пункты 18–19). Здание уже стоит на
             * клетке и оплачено, но не работает — показываем это явно, иначе игрок решит,
             * что постройка сломалась.
             */
            const job = grid.tileJobs?.[k];

            /*
             * Здание на выработанной жиле РАЗРУШЕНО (bigplan 38): оно ничего не добывает и
             * годится только на снос. Гасим иконку и кладём поверх трещины — иначе вставшая
             * шахта выглядит точно так же, как работающая, и игрок ищет причину в энергосети.
             */
            const mined = requiredDepositForBuilding(buildingId) !== null;
            const isRuined = mined && isDepositExhausted(depositReserves, k);
            if (mined) cells.deposits.push({ key: k, mined });

            const centerX = px;
            const centerY = py;
            /*
             * Прозрачность считаем ДО отрисовки: настройка тайла её домножает, и выставлять
             * альфу после вызова значило бы затирать заданную администратором.
             */
            const stateAlpha = isRuined ? 0.35 : job ? 0.45 : isDisabled ? 0.7 : 1;
            const t = drawIcon(
              tileVisualKey('building', buildingId),
              emoji,
              centerX,
              centerY - (isDisabled ? 6 : 0),
              stateAlpha,
            );
            if (t) {
              // Отключённое здание красим в красный, как раньше делал стиль текста.
              if (isDisabled) t.tint = THEME_COLORS.cyberRed;
              if (isRuined) t.tint = THEME_COLORS.cyberGray;
            }

            if (isRuined) {
              // Рамка руины и трещины поверх иконки. Пульсации нет намеренно: это не авария,
              // требующая реакции сейчас, а состояние — оно должно быть заметным, но спокойным.
              traceCell(g, px, py, 2);
              g.stroke({ color: THEME_COLORS.cyberRed, width: 2, alpha: 0.55 });

              if (showDetailedText) {
                const crack = drawIcon('special:ruin', RUIN_ICON, centerX, centerY, 0.85);
                if (crack) crack.tint = THEME_COLORS.cyberRed;
              }
            }

            // Недостроенная, выключенная и разрушенная оборона в бою не участвует: подсветка на ней
            // означала бы обратное.
            if (!isDisabled && !job && !isRuined) {
              if (buildingId === BASE_TURRET_ID) cells.turrets.push({ px, py });
              else if (buildingId === BASE_SHIELD_ID) cells.shields.push({ px, py });
            }
            if (job) cells.jobs.push({ px, py, job });

            /*
             * ЭФФЕКТИВНОСТЬ — ПОЛОСА У НИЖНЕЙ ГРАНИ (Scens/17, §5.3).
             *
             * Здесь была вращающаяся зелёная дуга — одинаковая у здания на 100 % и на 20 %.
             * Полоса считается из тех же множителей, что режут выпуск в тике (энергосеть,
             * загрязнение, логистика), плюс «нет питания» и «пусто на входе»
             * (core/systems/tileEfficiency). Длина — доля эффективности, цвет — зелёный,
             * жёлтый или красный. Левее бейджа уровня: правый нижний угол занят им. Рисует её
             * drawBars: полосы меняются чаще остальной сцены.
             */
            if (!isDisabled && !job && !isRuined && showDetailedText) {
              const info = buildingInfo[buildingId];
              if (info?.hasBar) {
                cells.bars.push({
                  key: k,
                  px,
                  py,
                  powered: poweredTiles.has(k),
                  logistics: logisticsAt(x, y, buildingId),
                  info,
                });
              }
            }

            // Добавляем звездочку для эволюционированных зданий
            if (evolutionLevel > 0 && showDetailedText) {
              drawIcon(
                'special:evolution',
                '⭐',
                centerX + 12,
                centerY - 8,
              );
            }

            // Иконка паузы когда здание отключено
            if (isDisabled && showDetailedText) {
              drawIcon('special:paused', '⏸️', centerX - 10, centerY - 6);
            }

            /*
             * УРОВЕНЬ ЗДАНИЯ В ПРАВОМ НИЖНЕМ УГЛУ КЛЕТКИ.
             *
             * Уровень (Фаза 8.5) множит и производство, и потребление, но до этого его было
             * видно только в инспекторе одной выделенной клетки: по карте нельзя было понять,
             * где ряд шахт первого уровня, а где уже прокачанные. Показываем у ВСЕХ зданий,
             * включая первый уровень, — иначе пустой угол читается как «бейдж не нарисовался».
             *
             * Правый нижний угол — единственный свободный: сверху справа звезда эволюции и
             * процент логистического штрафа, сверху слева значок «нет питания», снизу слева
             * молния голодной турели.
             *
             * Тёмная подложка обязательна: цифра ложится на иконку здания, и без неё белое
             * на белом (например, на ⚙️ или 🏭) не читается. И подложка, и цифра идут в
             * badgeLayer — поверх слоя иконок, иначе непрозрачный угол иконки съедал бы бейдж.
             */
            if (showDetailedText && badgeGfx) {
              const level: number = grid.tileLevels?.[k] || 1;
              const label = String(level);

              // Правый нижний угол ВНУТРИ формы клетки: у гекса низ уже верхнего края,
              // поэтому бейдж прижимаем ближе к центру, иначе он вылезает за соту.
              const badgeRight = centerX + HEX_SIZE * 0.62;
              const badgeBottom = centerY + HEX_SIZE * 0.6;

              // Ширина по числу цифр: уровень доходит до 500, и на трёхзначном фиксированная
              // подложка обрезала бы цифру.
              const badgeW = 7 * label.length + 6;
              const badgeH = 13;
              // Приглушаем ровно так же, как саму иконку: у стройки, руины и паузы бейдж не
              // должен быть ярче здания, к которому он относится.
              const badgeAlpha = isRuined ? 0.4 : job ? 0.55 : isDisabled ? 0.7 : 1;

              badgeGfx.roundRect(badgeRight - badgeW, badgeBottom - badgeH, badgeW, badgeH, 3)
                .fill({ color: THEME_COLORS.cyberBlack, alpha: 0.75 * badgeAlpha });

              const levelText = getBadgeFromPool(
                label,
                level > 1 ? TEXT_STYLES.levelUpgraded : TEXT_STYLES.level,
              );
              if (levelText) {
                levelText.x = badgeRight - 3;
                // +1: у строки снизу остаётся место под выносные элементы, которых у цифр нет,
                // и без сдвига число смотрится приподнятым над подложкой.
                levelText.y = badgeBottom + 1;
                levelText.alpha = badgeAlpha;
              }
            }
          } else {
            /*
             * Порог 0,4, а не 0,7 мелких подписей (аудит 12.2026, п. 202): на телефоне карта сразу
             * вписывается мельче 0,7, и новичок видел пустое поле — жилы в двух клетках от базы
             * появлялись, только если догадаться приблизить.
             */
            const dep = grid.deposits?.[k];
            if (dep && showText) {
              /*
               * Насыщенность иконки — это остаток жилы (bigplan 38). Полная жила видна как
               * раньше, выработанная показывается трещинами: на неё нельзя ставить шахту, и
               * узнать об этом до клика игрок должен по самой карте.
               */
              const { exhausted, left } = depositView(depositReserves, k);
              cells.deposits.push({ key: k, mined: false });
              const mark = veinMark(focus, dep, onPlatform || poweredTiles.has(k));
              const quiet = mark === 'muted' ? MUTED_VEIN_ALPHA : 1;
              if (exhausted) {
                // Тёмным: выработанная жила не должна спорить с живыми.
                drawIcon('special:deposit_exhausted', RUIN_ICON, px, py, 0.55 * quiet, THEME_COLORS.cyberBlack);
              } else {
                /*
                 * Насыщенность = остаток жилы. Картинке хватает её самой, а значку нужны тёмная подложка и свой цвет:
                 * белые на песке не читались и не отличались одна от другой (bigplan 77). Приглушённая жила — без
                 * подложки, иначе тёмные пятна спорили бы с той, о которой речь.
                 */
                const key = tileVisualKey('deposit', dep);
                const art = hasArt(key);
                if (!art && mark !== 'muted') paintCell('fill', px, py, plateColor, 0.62, 0.72);
                const fade = mark === 'plain' || mark === 'muted' ? (art ? 0.7 + left * 0.3 : 0.6 + left * 0.4) : 1;
                drawIcon(key, getDepositEmoji(dep), px, py, fade * quiet, veinColor(dep as DepositType));
                if (mark !== 'plain' && mark !== 'muted') outlined.push({ px, py, mark });
              }
            }
          }
        }
      }
    }

    /*
     * Жилы, о которых сейчас речь: светлая черта по тёмной, как у «Показать где», — одноцветная терялась на песке.
     * Под током — зелёным и с заливкой, без тока — жёлтым и со значком: одного цвета и тут мало.
     */
    for (const { px, py, mark } of outlined) {
      const color =
        mark === 'place' ? THEME_COLORS.cyberGreen : mark === 'unpowered' ? THEME_COLORS.cyberYellow : THEME_COLORS.cyberText;
      if (mark === 'place') paintCell('fill', px, py, color, 0.35);
      traceCell(g, px, py, 1);
      g.stroke({ color: THEME_COLORS.cyberBlack, width: 5, alpha: 0.85 });
      traceCell(g, px, py, 1);
      g.stroke({ color, width: 2.5 });
      if (mark === 'unpowered' && showDetailedText) {
        drawIcon('special:warning', '⚠', px - iconSpan * 0.42, py - iconSpan * 0.5, 1, THEME_COLORS.cyberYellow);
      }
    }

    /*
     * Заголовки секций витрины. Стоят на пустых строках (их обеспечивает showcaseGrid), по
     * высоте — посередине между чётной и нечётной клеткой строки: на гексах нечётные столбцы
     * сдвинуты на полклетки вниз, и по центру чётной клетки текст задевал бы ряд выше.
     */
    if (showcase && textLayer && showText) {
      for (const { y, text } of showcase.titles) {
        const a = cellCenter(0, y);
        const b = cellCenter(1, y);
        const t = getTextFromPool(text, TEXT_STYLES.showcaseTitle);
        // Якорь задаём всегда: слот пула мог достаться от штрафа логистики с якорем (1, 0).
        t.anchor.set(0, 0.5);
        t.x = a.px - iconSpan / 2 + 4;
        t.y = (a.py + b.py) / 2;
      }
    }

    // Скрываем неиспользуемые текстовые объекты из пула
    // Скрываем неиспользованные тексты из пула
    for (let i = textPoolIndex; i < textPool.length; i++) {
      if (textPool[i].visible) {
        textPool[i].visible = false;
      }
    }

    // То же для пула бейджей уровня.
    for (let i = badgePoolIndex; i < badgePool.length; i++) {
      if (badgePool[i].visible) {
        badgePool[i].visible = false;
      }
    }

    // ФАЗА 8.3: ВИЗУАЛИЗАЦИЯ ЛОГИСТИЧЕСКОЙ СЕТИ
    // Отображаем зоны покрытия логистики (склады и логистические центры)
    if (detail.logistics) {
      // Use memoized list
      const logisticsHubs = activeLogisticsHubs;
      
      // OPTIMIZATION: Grid Painting approach to avoid overdraw
      const coveredTiles = new Set<string>();

      // Рисуем зоны покрытия логистической сети
      for (const { x: cx, y: cy, radius } of logisticsHubs) {
        
        // Рисуем только видимые клетки для оптимизации
        const rangeMinX = Math.max(minX, cx - radius);
        const rangeMaxX = Math.min(maxX, cx + radius);
        const rangeMinY = Math.max(minY, cy - radius);
        const rangeMaxY = Math.min(maxY, cy + radius);
        
        // Если источник не пересекает видимую область - пропускаем
        if (rangeMinX > rangeMaxX || rangeMinY > rangeMaxY) continue;

        // Заполняем Set. Расстояние — в шагах по сотам, тем же правилом, что и
        // в logisticsHelpers: раньше здесь стоял манхэттен, и нарисованная зона покрытия
        // не совпадала с той, по которой считается штраф.
        for (let x = rangeMinX; x <= rangeMaxX; x++) {
          for (let y = rangeMinY; y <= rangeMaxY; y++) {
             if (hexDistance(cx, cy, x, y) <= radius) {
                coveredTiles.add(`${x},${y}`);
             }
          }
        }

        // Иконка логистического узла
        if (showDetailedText) {
          const hubCenter = cellCenter(cx, cy);
          drawIcon('special:logistics', '📦', hubCenter.px, hubCenter.py - iconSpan / 4, 0.75);
        }
      }
      
      // Batch draw active logistics tiles
      for (const key of coveredTiles) {
         const [x, y] = key.split(',').map(Number);
         const { px, py } = cellCenter(x, y);
         paintCell('fill', px, py, THEME_COLORS.cyberBlue, 0.06);
      }

      // Подсвечиваем здания с логистическим штрафом оранжевой рамкой
      // ВАЖНО: Добывающие здания (привязаны к месторождениям) НЕ получают штраф
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const k = `${x},${y}`;
          const buildingId = grid.tiles[k];
          if (!buildingId) continue;

          const building = buildingsById[buildingId];
          if (!building) continue;

          // Пропускаем логистические узлы
          if (building.logisticsRadius && building.logisticsRadius > 0) continue;

          // Проверяем логистическую эффективность (передаём buildingId для добывающих зданий)
          const logisticsEfficiency = logisticsAt(x, y, buildingId);
          
          if (logisticsEfficiency < 1.0 && showDetailedText) {
            const { px, py } = cellCenter(x, y);
            const penalty = Math.round((1 - logisticsEfficiency) * 100);

            // Оранжевая рамка для зданий с штрафом
            traceCell(g, px, py, 1);
            g.stroke({ color: THEME_COLORS.cyberYellow, width: 1.5, alpha: 0.5 });

            // Текст со штрафом — в правом верхнем углу клетки, внутри её формы.
            if (textLayer) {
              const penaltyText = getTextFromPool(`−${penalty}%`, TEXT_STYLES.missing);
              penaltyText.anchor.set(1, 0);
              penaltyText.x = px + iconSpan / 2 - 4;
              penaltyText.y = py - iconSpan / 2 + 4;
              penaltyText.style.fill = THEME_COLORS.cyberYellow;
            }
          }
        }
      }
    }



    // Base marker (target) - центр карты
    const baseMarkerPos = getBasePos(grid);
    const baseMarkerCenter = cellCenter(baseMarkerPos.x, baseMarkerPos.y);
    g.circle(baseMarkerCenter.px, baseMarkerCenter.py, 8).fill({ color: THEME_COLORS.cyberGreen, alpha: 0.8 });

    hideUnusedSprites(layers.icons);
    hideUnusedSprites(layers.cells);
    return drawnCells;
  }, [grid, showcase, readLive, buildingsById, buildingInfo, activeLogisticsHubs, poweredTiles, onPlatform, penaltyReduction, focus]);

  /** Полосы эффективности. Дешевле всей сцены: сменился один вход — здания и значки на месте. */
  const drawBars = useCallback(() => {
    const layers = layersRef.current;
    if (!layers) return;
    const g = layers.bars;
    g.clear();
    const live = readLive();
    for (const cell of cellsRef.current.bars) {
      const { tone, length } = barView(cell, live);
      const color =
        tone === 'ok' ? THEME_COLORS.cyberGreen : tone === 'warn' ? THEME_COLORS.cyberYellow : THEME_COLORS.cyberRed;
      // Нижняя грань — нижнее ребро плоского гекса.
      const left = cell.px - HEX_SIZE / 2;
      const right = cell.px + HEX_SIZE * 0.15;
      const barY = cell.py + HEX_HEIGHT / 2 - 3;
      g.moveTo(left, barY).lineTo(right, barY).stroke({ color: THEME_COLORS.cyberBlack, width: 3, alpha: 0.55 });
      const filled = Math.max(2, (right - left) * length);
      g.moveTo(left, barY).lineTo(left + filled, barY).stroke({ color, width: 2, alpha: 0.95 });
    }
  }, [readLive]);

  /**
   * ЖИВОЙ СЛОЙ: всё, что движется само, — бой, дуги стройки, мигание зданий без питания. Клетки
   * берёт готовыми у сцены, поэтому сами здания в бою не перерисовываются.
   */
  const drawLive = useCallback(() => {
    const layers = layersRef.current;
    if (!layers) return;
    const g = layers.live;
    const cells = cellsRef.current;
    const nowMs = Date.now();

    // «Меньше движения»: вместо мигания — ровная яркость (utils/motion.ts, bigplan 77).
    const still = motionReduced();
    if (cells.unpowered > 0) layers.unpowered.alpha = still ? 0.85 : Math.sin(nowMs / 500) * 0.2 + 0.6;

    /*
     * БОЕВАЯ ИНДИКАЦИЯ (bigplan 39).
     *
     * До этого волна выглядела так: где-то по краю карты ползут точки-враги, база молча теряет
     * HP, а турели и щиты на сетке ничем не отличаются от обычных зданий. Понять, работает ли
     * оборона вообще, можно было только открыв раздел «Оборона».
     *
     * Правила («что считается беззащитной базой») живут в core/systems/baseDefenseStatus.ts,
     * чтобы карта и плашка тревоги не разошлись в трактовке.
     */
    const { combat } = useGameStore.getState();
    const defense = showcase
      ? computeBaseDefenseStatus(showcaseCombat, baseDefenseCounts, nowMs, false)
      : computeBaseDefenseStatus(combat, baseDefenseCounts, nowMs, isPeacefulMap);
    // state.combat описывает только главную базу, у платформ бой свой (galaxies.platforms[].combat):
    // на чужой сетке ни подсветки обороны, ни врагов. У витрины бой выдуманный, врагов в нём нет.
    const alarm = defense.alarm && (showcase !== null || !onPlatform);
    const enemies = !showcase && !onPlatform && cells.detail.text ? combat.enemies : [];

    if (cells.base?.icon) {
      /*
       * Красный дом, пока по базе действительно идёт урон (bigplan 39). Раньше единственным
       * следом попадания была просевшая полоса HP в разделе «Оборона» — на карте не менялось
       * вообще ничего.
       */
      cells.base.icon.tint = alarm && defense.takingDamage ? THEME_COLORS.cyberRed : cells.base.tint;
    }

    // Клетка из «Показать где»: мигает, пока на ней ничего не поставили.
    const hint = showcase ? null : useUiStore.getState().mapHint;
    const hinted =
      hint !== null &&
      nowMs - hint.at < HINT_MS &&
      // Здание из списка «Здания» — рамка вокруг него; место под постройку — пока его не заняли.
      (hint.building ? true : !onPlatform && !grid.tiles[`${hint.x},${hint.y}`]);

    const shown = alarm || cells.jobs.length > 0 || enemies.length > 0 || hinted;
    if (!shown && !liveShownRef.current) return;
    liveShownRef.current = shown;
    frameGate.sceneChanged();
    g.clear();
    layers.liveIcons.used = 0;

    if (hinted) {
      const { px, py } = cellCenter(hint.x, hint.y);
      const wave = still ? 0 : (nowMs % 900) / 900;
      // Вторая рамка расходится от клетки: неподвижную среди цветных жил не заметить.
      for (const [inset, alpha] of [[-3, 1], [-3 - wave * 22, 1 - wave]] as const) {
        // Светлая по тёмной: одноцветная терялась на песке того же оранжевого (bigplan 73).
        traceCell(g, px, py, inset);
        g.stroke({ color: THEME_COLORS.cyberBlack, width: 8, alpha: alpha * 0.85 });
        traceCell(g, px, py, inset);
        g.stroke({ color: THEME_COLORS.cyberText, width: 3.5, alpha });
      }
    }

    if (alarm) {
      // Общий пульс тревоги: одна фаза на все индикаторы, иначе рамки мигают вразнобой и рябят.
      const pulse = still ? 0.8 : 0.55 + Math.sin(nowMs / 220) * 0.35;
      /*
       * Радиус больше, чем у дуги стройки (0.78): разводим их, иначе две дуги идут по одному
       * следу и сливаются.
       */
      const ringRadius = HEX_SIZE * 0.85;
      const cornerIcon = (cell: CellPoint, key: string, glyph: string) => {
        // Левый нижний угол: правый верхний занят звездой эволюции и процентом логистического
        // штрафа, левый верхний — значком «нет питания».
        const icon = drawTileIcon(layers.liveIcons, key, glyph, cell.px - HEX_SIZE / 4, cell.py + HEX_SIZE / 4, 0.9);
        if (icon) icon.tint = THEME_COLORS.cyberRed;
      };

      if (cells.base) {
        traceCell(g, cells.base.px, cells.base.py, -2);
        g.stroke({
          color: defense.takingDamage ? THEME_COLORS.cyberRed : THEME_COLORS.cyberYellow,
          width: defense.takingDamage ? 3.5 : 2,
          alpha: 0.4 + pulse * 0.55,
        });
      }

      /*
       * ТУРЕЛИ И ЩИТЫ ВО ВРЕМЯ АТАКИ. Индикатор различает ТРИ состояния, потому что игроку нужно
       * разное действие в каждом: работает (ничего), нет энергии (чинить энергосеть), щит пробит
       * (уходить в оборону/чинить базу).
       */
      for (const cell of cells.turrets) {
        const { px, py } = cell;
        /*
         * Красный цвет оставлен ровно на один случай — «энергии на залп не хватило».
         * Турель, у которой просто ещё нет целей (между спавнами карта пустеет),
         * красной быть не должна: это не авария, и лечить её нечем.
         */
        const color = defense.turretsStarved ? THEME_COLORS.cyberRed : THEME_COLORS.cyberYellow;
        traceCell(g, px, py);
        g.fill({ color, alpha: 0.12 + pulse * 0.12 });
        traceCell(g, px, py, 1);
        g.stroke({ color, width: 2.5, alpha: 0.45 + pulse * 0.5 });

        if (defense.firing) {
          /*
           * Прицельная рамка: две дуги, бегущие по кругу навстречу друг другу. Именно
           * ДВИЖЕНИЕ отличает стреляющую турель от просто подсвеченной клетки —
           * статичную рамку глаз принимает за очередное предупреждение.
           */
          const spin = still ? 0 : (nowMs / 320) % (Math.PI * 2);
          const arc = Math.PI * 0.35;
          for (const dir of [0, Math.PI]) {
            const a0 = spin + dir;
            g.moveTo(px + Math.cos(a0) * ringRadius, py + Math.sin(a0) * ringRadius);
            g.arc(px, py, ringRadius, a0, a0 + arc)
              .stroke({ color: THEME_COLORS.cyberYellow, width: 3, alpha: 0.95 });
          }
        } else if (defense.turretsStarved && cells.detail.fine) {
          // Молния = «цели есть, а стрелять нечем»: причина в энергосети, не в обороне.
          cornerIcon(cell, 'special:power_starved', '⚡');
        }
      }

      const broken = defense.shieldRatio <= 0;
      for (const cell of cells.shields) {
        const { px, py } = cell;
        const color = broken ? THEME_COLORS.cyberRed : THEME_COLORS.cyberBlue;
        traceCell(g, px, py);
        g.fill({ color, alpha: 0.1 + pulse * 0.1 });
        traceCell(g, px, py, 1);
        g.stroke({ color, width: 2, alpha: 0.4 + pulse * 0.45 });

        if (!broken) {
          /*
           * Дуга по кругу клетки = ЗАРЯД щита базы. Щит один на всю базу, поэтому все
           * модули показывают одно и то же число — так и задумано: это состояние базы,
           * а не отдельного здания, и увидеть его нужно с любого края карты.
           */
          const start = -Math.PI / 2;
          g.moveTo(px + Math.cos(start) * ringRadius, py + Math.sin(start) * ringRadius);
          g.arc(px, py, ringRadius, start, start + Math.PI * 2 * defense.shieldRatio)
            .stroke({ color: THEME_COLORS.cyberBlue, width: 3, alpha: 0.95 });
        } else if (cells.detail.fine) {
          cornerIcon(cell, 'special:warning', '⚠');
        }
      }
    }

    for (const { px, py, job } of cells.jobs) {
      // Дуга заполнения по прогрессу: считается от абсолютного времени, поэтому
      // не «замирает», если вкладка была свёрнута.
      const progress = jobProgress(job, nowMs);
      const radius = HEX_SIZE * 0.78;
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + Math.PI * 2 * progress;
      const color = job.kind === 'build' ? THEME_COLORS.cyberBlue : THEME_COLORS.cyberYellow;

      // Фоновое кольцо
      g.moveTo(px + radius, py);
      g.arc(px, py, radius, 0, Math.PI * 2).stroke({ color, width: 1, alpha: 0.2 });

      if (progress > 0) {
        g.moveTo(px + Math.cos(startAngle) * radius, py + Math.sin(startAngle) * radius);
        g.arc(px, py, radius, startAngle, endAngle).stroke({ color, width: 2.5, alpha: 0.95 });
      }
    }

    // Враги: ограничиваем количество, особенно при слабом зуме.
    if (enemies.length > 0) {
      const { zoom } = camRef.current;
      const laneCount = Math.min(8, enemies.length);
      const maxEnemies = zoom > 0.8 ? 16 : zoom > 0.5 ? 8 : 4;
      const displayCount = Math.min(enemies.length, maxEnemies);

      for (let i = 0; i < displayCount; i++) {
        const e = enemies[i];
        const lane = i % laneCount;
        const t = Math.max(0, Math.min(1, e.distance));

        // distance: 1 -> far (left/top), 0 -> base
        const x = (1 - t) * worldSize.w;
        const y = (lane + 0.5) * (worldSize.h / laneCount);

        const color = e.type === 'brute'
          ? THEME_COLORS.cyberRed
          : e.type === 'swarmer'
            ? THEME_COLORS.cyberBlue
            : THEME_COLORS.cyberText;

        const r = e.type === 'brute' ? 4.5 : e.type === 'swarmer' ? 3.5 : 3.0;
        g.circle(x, y, r).fill({ color, alpha: 0.85 });
      }

      // faint line to base
      const basePos = getBasePos(grid);
      const baseLineY = cellCenter(basePos.x, basePos.y).py;
      g.moveTo(0, baseLineY).lineTo(worldSize.w, baseLineY).stroke({ color: THEME_COLORS.cyberGray, width: 1, alpha: 0.25 });
    }

    hideUnusedSprites(layers.liveIcons);
  }, [showcase, showcaseCombat, baseDefenseCounts, isPeacefulMap, onPlatform, worldSize, grid, frameGate]);

  /** Докуда дотянется ток от источника в руке. */
  const handRadius = buildingsById[grid.selectedBuildId ?? '']?.powerGridRadius ?? 0;
  /**
   * ГРАНИЦА ЭНЕРГОСЕТИ (bigplan 77): «здесь ток есть, здесь нет» держалось на одном оттенке зелёного. Отдельным слоем и
   * на всё поле сразу: меняется она вместе с сетью, а не с каждой перерисовкой сцены.
   */
  const drawZone = useCallback(() => {
    const layers = layersRef.current;
    if (!layers) return;
    const g = layers.zone;
    g.clear();
    const line = (edges: readonly number[], color: number, width: number, alpha: number) => {
      if (edges.length === 0) return;
      for (const [w, c, a] of [[width + 2.5, THEME_COLORS.cyberBlack, alpha * 0.7], [width, color, alpha]] as const) {
        for (let i = 0; i < edges.length; i += 4) g.moveTo(edges[i], edges[i + 1]).lineTo(edges[i + 2], edges[i + 3]);
        g.stroke({ color: c, width: w, alpha: a, cap: 'round' });
      }
    };
    // Со зданием в руке границу ищут глазами, без него она лишь напоминает о себе.
    const armed = grid.selectedBuildId !== null && grid.selectedBuildId !== undefined;
    line(border, THEME_COLORS.cyberGreen, armed ? 2.5 : 1.5, armed ? 1 : 0.55);

    const frame = ({ x, y }: { x: number; y: number }) => {
      const { px, py } = cellCenter(x, y);
      traceCell(g, px, py, 1);
      g.stroke({ color: THEME_COLORS.cyberBlack, width: 5, alpha: 0.85 });
      traceCell(g, px, py, 1);
      g.stroke({ color: THEME_COLORS.cyberYellow, width: 2.5 });
    };
    // Какое из десяти одинаковых зданий переезжает (bigplan 80).
    if (moving && armed && grid.selectedBuildId === moving.buildingId && onPlatform === (moving.platformId !== null)) frame(moving);

    // Генератор «сначала»: куда его поставить, чтобы ток дошёл до клетки, ради которой за ним пошли.
    if (!handReturn || onPlatform || handRadius <= 0) return;
    line(zoneBorder(cellsAround(handReturn.x, handReturn.y, handRadius), grid.width, grid.height), THEME_COLORS.cyberText, 3, 1);
    frame(handReturn);
  }, [border, grid.width, grid.height, grid.selectedBuildId, handRadius, handReturn, moving, onPlatform]);

  /** Рамки выбранной клетки и массового выделения. */
  const drawSelection = useCallback(() => {
    const layers = layersRef.current;
    if (!layers) return;
    const g = layers.selection;
    g.clear();

    if (selected) {
      const selPos = cellCenter(selected.x, selected.y);
      // Отрицательный inset — рамка чуть ШИРЕ клетки, чтобы не сливаться с её обводкой. Светлая по
      // тёмной: одна зелёная черта на светлом песке терялась (bigplan 77).
      traceCell(g, selPos.px, selPos.py, -2);
      g.stroke({ color: THEME_COLORS.cyberBlack, width: 6.5, alpha: 0.85 });
      traceCell(g, selPos.px, selPos.py, -2);
      g.stroke({ color: THEME_COLORS.cyberGreen, width: 3.5 });
    }

    /*
     * Массовое выделение (bigplan.md, пункты 10 и 28). Рисуем ПОСЛЕ одиночного выделения,
     * чтобы жёлтая рамка выделенных клеток была видна поверх зелёной рамки активной клетки.
     */
    for (const key of showcase ? showcase.massSelected : selectedTiles) {
      const comma = key.indexOf(',');
      const gx = Number(key.slice(0, comma));
      const gy = Number(key.slice(comma + 1));
      if (!Number.isFinite(gx) || !Number.isFinite(gy)) continue;

      const p = cellCenter(gx, gy);
      // Только грань, без заливки (Scens/17, §5.3): выделенные клетки должны оставаться видны.
      traceCell(g, p.px, p.py, -1);
      g.stroke({ color: THEME_COLORS.cyberBlack, width: 5.5, alpha: 0.8 });
      traceCell(g, p.px, p.py, -1);
      g.stroke({ color: THEME_COLORS.cyberYellow, width: 2.5 });
    }
  }, [selected, selectedTiles, showcase]);

  /*
   * КОГДА РИСОВАТЬ. Данные сменились — функция отрисовки новая, и сцену пора рисовать заново;
   * список зависимостей проверяет линтер. Правка вида тайлов и палитры (tileVisualRevision) едет
   * мимо React, поэтому стоит отдельно. Остальные поводы решает createMapRedraw.
   */
  useEffect(() => {
    redraw.invalidate();
  }, [redraw, drawScene, tileVisualRevision]);
  useEffect(() => {
    selectionDirtyRef.current = true;
  }, [drawSelection, tileVisualRevision]);
  useEffect(() => {
    zoneDirtyRef.current = true;
  }, [drawZone, tileVisualRevision]);
  // Предел чёткости правит администратор: новое значение видно сразу, без перезагрузки страницы.
  useEffect(() => {
    const renderer = appRef.current?.renderer;
    if (renderer && renderer.resolution !== canvasDensity()) {
      renderer.resize(renderer.width, renderer.height, canvasDensity());
    }
  }, [tileVisualRevision]);

  useEffect(() => {
    frameRef.current = () => {
      const app = appRef.current;
      if (!app) return;
      const frame = {
        now: performance.now(),
        cam: camRef.current,
        viewport: { w: app.renderer.width, h: app.renderer.height },
        field: { w: grid.width, h: grid.height },
        textures: texturesReady(),
      };
      const readSignatures = () => {
        const live = readLive();
        const cells = cellsRef.current;
        return {
          deposits: depositsSignature(cells.deposits, live.depositReserves),
          bars: barsSignature(cells.bars, live),
        };
      };

      const what = redraw.next(frame, readSignatures);
      if (what === 'scene') {
        const drawn = drawScene();
        if (!drawn) return;
        drawBars();
        redraw.sceneDrawn(frame, drawn, readSignatures());
      } else if (what === 'bars') {
        drawBars();
      }
      if (what) frameGate.sceneChanged();

      if (selectionDirtyRef.current) {
        selectionDirtyRef.current = false;
        drawSelection();
        frameGate.sceneChanged();
      }
      if (zoneDirtyRef.current) {
        zoneDirtyRef.current = false;
        drawZone();
        frameGate.sceneChanged();
      }

      // Запас в 4 мс: кадры приходят не ровно, и без него 20 раз в секунду превращались бы в 15.
      if (what === 'scene' || frame.now - liveDrawnAtRef.current >= 1000 / MAP_FX_FPS.get() - 4) {
        liveDrawnAtRef.current = frame.now;
        drawLive();
      }
    };
  }, [redraw, frameGate, readLive, drawScene, drawBars, drawLive, drawSelection, drawZone, grid]);

  const placementQuestion = useMemo(() => (pendingPlacement ? placementCheckAt(pendingPlacement) : null), [pendingPlacement]);

  return (
    <div
      className="hud-map-canvas relative h-full w-full"
      style={{ '--map-backdrop': cssColor(MAP_COLOR.backdrop) } as CSSProperties}
    >
      {/* hud-map-surface — только канвас: рамку стиля обрезает он, а не плашки и модалки ниже. */}
      <div ref={containerRef} className="hud-map-surface h-full w-full" />
      
      {/*
        Плашка платформы (имя, кнопка «На базу» и срок до разрушения) живёт отдельным
        компонентом: платформа пересобирается каждым тиком, и подписка на неё здесь
        перерисовывала бы всю сцену 20 раз в секунду.
        На витрине администратора плашку платформы заменяет плашка витрины: под ней не платформа.
      */}
      {showcase ? (
        <ShowcaseBanner />
      ) : (
        // В свободной части карты: на планшете плашка наполовину уходила под панель (bigplan 71).
        <div className="hud-free [&>*]:pointer-events-auto" data-map-notice="">
          <PlatformBanner />
        </div>
      )}

      {/* Телефон и планшет: «к базе» и плашка «ставим здание» (аудит 12.2026, п. 100 и 159). */}
      {!showcase && (
        <div className="hud-free">
          <MapControls />
        </div>
      )}

      {!showcase && <MapTip />}

      {/* Модальное окно предупреждений */}
      {placementQuestion && (
        <ProximityWarningModal
          warnings={placementQuestion.check.warnings}
          multiplier={placementQuestion.check.multiplier}
          quality={placementQuestion.check.quality}
          buildingName={placementQuestion.building.name}
          moving={placementQuestion.moving}
          onConfirm={confirmPlacement}
          onCancel={cancelPlacement}
          onTakeGenerator={
            placementQuestion.check.quality === 'unpowered' && !onPlatform
              ? takeGeneratorFirst
              : undefined
          }
        />
      )}
    </div>
  );
}
