/**
 * СЕТКА БАЗЫ: размер поля, клетка базы, раскладка жил, начальная сетка.
 *
 * Вынесено из `gameStore.ts` (аудит 12.2026, п. 112). Веса и запасы жил — `deposits.ts`, выбор между
 * базой и платформой — `activeGrid.ts`.
 */

import type Decimal from 'break_eternity.js';
import type { Building, DepositType, GridCoord, ResearchState, ResourceType, TradeResourceType } from '../gameTypes';
import { getTunedBuildingCatalog } from '../constants/buildings';
import type { DepositReserves } from './deposits';
import {
  EXTRACTABLE_DEPOSITS,
  STARTER_MAP_DEPOSITS,
  ensureReserves,
  generateDepositField,
  isDepositExhausted,
  requiredDepositForBuilding,
} from './deposits';
import { balanceDecimal, balanceNumber } from '../tuning/balance';
import type { MapId } from '../gameTypes.maps';
import { getMapDefinition } from '../constants/maps';
import { INITIAL_RESOURCES } from '../constants/initialState';

interface BaseGridPos {
  width: number;
  height: number;
  basePos?: GridCoord | null;
}

/**
 * Клетка базы. На свежем поле — центр карты; после расширения сектора — там, где база стояла.
 *
 * Поле растёт вправо и вниз, и центр при каждом уровне «Расширить поле» уезжал на клетку
 * по диагонали — база переезжала на место, где уже могло стоять здание, а радиусы энергосети
 * и логистики сдвигались вместе с ней. Поэтому расширение закрепляет прежнюю клетку
 * (`grid.basePos`, см. ensureGridSize), а центр — только значение по умолчанию.
 *
 * Сетка без поля `basePos` в типе не проходит проверку: инспектор собирал свою копию без него, и карточка
 * базы молча уезжала в центр поля (bigplan 77). Базы нет намеренно — пишите `basePos: null`.
 */
export const getBasePos = <G extends BaseGridPos>(
  grid: G & ('basePos' extends keyof G ? unknown : { basePos: GridCoord | null }),
): GridCoord => {
  const pinned = grid.basePos;
  if (
    pinned &&
    Number.isInteger(pinned.x) &&
    Number.isInteger(pinned.y) &&
    pinned.x >= 0 &&
    pinned.y >= 0 &&
    pinned.x < grid.width &&
    pinned.y < grid.height
  ) {
    return { x: pinned.x, y: pinned.y };
  }
  return { x: Math.floor(grid.width / 2), y: Math.floor(grid.height / 2) };
};

/**
 * Ставка добычи на первом уровне по типу месторождения (bigplan.md, пункт 38).
 *
 * Запас клетки задаётся В ЧАСАХ работы добытчика, а не абсолютным числом единиц: ставки
 * разные (руда 0.6/с, уран 0.18/с), и одинаковые «50 000 единиц» означали бы, что урановая
 * клетка живёт втрое дольше рудной без всякой причины. Таблица собирается из каталога,
 * поэтому правка ставки здания автоматически переоценивает и жилы под него.
 */
let depositRateCache: { catalog: readonly Building[]; rates: Partial<Record<DepositType, number>> } | null = null;

/*
 * Считается по каталогу С ПРАВКАМИ: админ, поднявший ставку шахты, получает и жилы, которых
 * хватает на те же часы, — иначе «запас в часах» молча превратился бы в меньшее число часов.
 * Действует на новые раскладки: разложенные клетки хранят запас в единицах (см. deposits.ts).
 */
const depositBaseRates = (): Partial<Record<DepositType, number>> => {
  const catalog = getTunedBuildingCatalog();
  if (depositRateCache && depositRateCache.catalog === catalog) return depositRateCache.rates;
  const out: Partial<Record<DepositType, number>> = {};
  for (const b of catalog) {
    const deposit = requiredDepositForBuilding(b.id);
    if (!deposit || out[deposit] !== undefined) continue;
    const rate = (b.production as Partial<Record<string, Decimal>>)?.[deposit];
    if (rate) out[deposit] = Number(rate.toString());
  }
  depositRateCache = { catalog, rates: out };
  return out;
};

export const depositRateOf = (deposit: DepositType): number => depositBaseRates()[deposit] ?? 0.3;

/**
 * Разложить месторождения по свежей сетке.
 *
 * Сама раскладка — в core/systems/deposits.ts: там же её тесты на покрытие, кластерность и
 * гарантию стартового сырья у базы. Здесь остаётся только связь с игрой — геометрия текущей
 * карты и ставки добычи из каталога.
 */
export const generateDeposits = (
  width: number,
  height: number,
  options: { types?: DepositType[]; coverage?: number; richness?: number } = {},
) =>
  generateDepositField({
    width,
    height,
    base: getBasePos({ width, height, basePos: null }),
    ratePerSecond: depositRateOf,
    types: options.types,
    coverage: options.coverage,
    richness: options.richness,
  });

/**
 * Дописать разрушенные добытчики в набор неработающих клеток (bigplan.md, пункт 38).
 *
 * Дело не только в производстве — его и так обнуляет пустая жила. Энергобаланс считает СПРОС
 * по всем НЕотключённым зданиям, и руина, которая на самом деле не потребляет ни ватта,
 * иначе завышала бы спрос и роняла КПД всей базы: одна выработанная шахта замедляла бы
 * работающие. Возвращает исходный набор, когда руин нет.
 */
export const withRuinedTiles = (
  disabled: Record<string, boolean>,
  grid: { tiles: Record<string, string>; depositReserves?: DepositReserves },
): Record<string, boolean> => {
  if (!grid.depositReserves) return disabled;

  let next: Record<string, boolean> | null = null;
  for (const key in grid.tiles) {
    if (disabled[key]) continue;
    if (!requiredDepositForBuilding(grid.tiles[key])) continue;
    if (!isDepositExhausted(grid.depositReserves, key)) continue;
    if (!next) next = { ...disabled };
    next[key] = true;
  }
  return next ?? disabled;
};

/**
 * Досоздать запасы месторождений после загрузки сейва (bigplan.md, пункт 38).
 *
 * Сейвы, сделанные до истощения, содержат `deposits` и не содержат `depositReserves`. Без
 * этого шага каждая такая клетка читалась бы как «запас неизвестен», и любая попытка
 * трактовать пустоту как ноль превратила бы все шахты старого игрока в руины при первой же
 * загрузке. Возвращает исходный объект, когда добавлять нечего.
 */
export const withDepositReserves = <T extends {
  deposits?: Record<string, DepositType>;
  depositReserves?: DepositReserves;
}>(grid: T): T => {
  const reserves = ensureReserves(grid.deposits, grid.depositReserves, depositRateOf);
  return reserves === grid.depositReserves ? grid : { ...grid, depositReserves: reserves };
};

/*
 * Размер стартового поля остаётся константой, а не параметром: настоящий размер карты задаёт
 * паспорт карты (constants/maps.ts, `gridDimensions`), и стартовая «Место крушения» — тоже
 * 18×18 там. Параметр здесь разошёлся бы с паспортом: поле росло бы сверх карты, и первые
 * уровни «Расширить поле» (они растят до карта + 2×уровень, но никогда не уменьшают) не
 * давали бы ничего. Править размер — в паспорте карты.
 */
const BASE_GRID_SIZE = 18;
const SECTOR_EXPAND_STEP = balanceNumber({
  key: 'field.sector_expand_step',
  group: 'Поле',
  label: 'Прирост поля за уровень «Расширить поле»',
  hint: 'Рядов и столбцов за уровень; поле только растёт, купленное не отнимается',
  unit: 'клеток',
  default: 2,
  min: 0,
  // Предел уровней «Расширить поле» — 12 (constants/progression.ts): 12 × 4 сверх карты
  // даёт поле ~66×66, дальше рендер сот и скан сетки начинают заметно тяжелеть.
  max: 4,
  int: true,
});

/** Паспортный размер карты забега; без карты — стартовое поле. */
const mapGridSize = (mapId: MapId | null | undefined): { width: number; height: number } => {
  const def = mapId ? getMapDefinition(mapId) : null;
  return def ? { ...def.gridDimensions } : { width: BASE_GRID_SIZE, height: BASE_GRID_SIZE };
};

/**
 * Размер поля забега: паспортный размер карты плюс купленные уровни «Расширить поле».
 *
 * ПОЧЕМУ ОТ КАРТЫ, А НЕ ОТ 18
 * Формула была `18 + 2×уровень` для любой карты, и загрузка сейва растила сетку до неё.
 * На «Бесплодной Луне» (12×12) каждая перезагрузка страницы давала 18×18 — с новой
 * случайной полосой месторождений, — хотя игрок ничего не покупал; а первый купленный
 * уровень прыгал сразу на 20×20 вместо обещанных «+2×2». Теперь поле меняет только покупка
 * уровня, и ровно на два ряда.
 */
export const sectorGridSize = (
  mapSize: { width: number; height: number },
  level: number,
): { width: number; height: number } => {
  const extra = Math.max(0, Math.floor(level || 0)) * SECTOR_EXPAND_STEP.get();
  return { width: mapSize.width + extra, height: mapSize.height + extra };
};

/** Размер поля для карты `mapId` при уровне расширения из `levels`. */
export const runGridSize = (mapId: MapId | null | undefined, levels: ResearchState['levels']) =>
  sectorGridSize(mapGridSize(mapId), levels.sector_expansion ?? 0);

/**
 * Какие жилы и какой густоты у карты: одно правило на первую раскладку (mapRunPatch) и на
 * полосу, добавленную расширением. Раньше полоса раскладывалась по всему списку добываемых
 * жил — на «Бесплодной Луне» расширение приносило уран и титан, которых на этой карте нет.
 */
export const mapDepositOptions = (
  mapId: MapId | null | undefined,
): { types: DepositType[]; coverage?: number; richness?: number } => {
  const def = mapId ? getMapDefinition(mapId) : null;
  if (!def) return { types: STARTER_MAP_DEPOSITS };
  const types = def.availableDeposits.filter((d) =>
    (EXTRACTABLE_DEPOSITS as string[]).includes(d),
  ) as DepositType[];
  // Модификаторы карты богатят или обедняют жилы — подписи для игрока — в MODIFIER_LABEL.
  const richness = def.modifiers.includes('rich_deposits')
    ? 1.5
    : def.modifiers.includes('poor_deposits')
      ? 0.7
      : 1;
  // Пустой список генератор понимает как «все добываемые» — так было и до выноса сюда.
  return { types, coverage: def.depositDensity, richness };
};

/**
 * Досыпать месторождения в новую полосу клеток при расширении сектора.
 *
 * Раньше здесь жила ВТОРАЯ реализация раскладки — и другая: только руда, лёд и углерод,
 * независимым броском по клетке. То есть купленное расширение приносило карту, устроенную
 * не так, как исходная: ни редких металлов, ни жил. Теперь это тот же генератор, просто
 * ограниченный прямоугольником новой полосы и уже занятыми клетками.
 */
const scatterDepositsInto = (
  deposits: Record<string, DepositType>,
  reserves: DepositReserves,
  area: { x0: number; y0: number; x1: number; y1: number },
  grid: { width: number; height: number; basePos?: GridCoord | null },
  mapId: MapId | null | undefined,
) => {
  const options = mapDepositOptions(mapId);
  const generated = generateDepositField({
    width: grid.width,
    height: grid.height,
    base: getBasePos(grid),
    ratePerSecond: depositRateOf,
    types: options.types,
    coverage: options.coverage,
    richness: options.richness,
    taken: (key) => deposits[key] !== undefined,
    area,
  });

  Object.assign(deposits, generated.deposits);
  Object.assign(reserves, generated.reserves);
};

/**
 * Размер сетки после загрузки сейва на карте с известными размерами.
 *
 * ПОЧЕМУ ТОЛЬКО РАСШИРЕНИЕ
 * Здесь стояло безусловное `width = mapWidth; height = mapHeight`, и это молча съедало
 * половину базы при перезагрузке страницы. Сетка растёт ВЫШЕ размеров карты законным
 * образом: buyUpgrade('sector_expansion') зовёт ensureGridSize на размер карты + 2×уровень
 * (runGridSize). На карте 16×16 с третьим уровнем исследования сетка — 24×24,
 * ровно это уходило в сейв, а загрузка обрезала её обратно до 16×16.
 *
 * Симптом ровно такой, каким его видел игрок: после перезагрузки видна не вся карта, а
 * покупка следующего уровня «Расширить поле» возвращает её целиком (тот же
 * ensureGridSize снова растит сетку) и сверх того добавляет свои клетки.
 *
 * Обрезка была вдвойне разрушительной: getBasePos — это ЦЕНТР сетки (width/2, height/2),
 * поэтому вместе с шириной уезжала и база — на клетку, где уже могло стоять здание.
 *
 * Расширение вверх оставлено: сейв, сделанный на сетке меньше карты, должен получить всю
 * площадь карты — ради этого синхронизация и появилась.
 */
export const gridSizeForLoadedMap = (
  current: { width: number; height: number },
  mapDimensions: { width: number; height: number },
): { width: number; height: number } => ({
  width: Math.max(current.width, mapDimensions.width),
  height: Math.max(current.height, mapDimensions.height),
});

/**
 * Дорастить сетку до размера (никогда не уменьшает).
 *
 * Нижнего порога в 18 клеток здесь больше нет: он превращал любую маленькую карту в 18×18
 * при первом же вызове, то есть при загрузке сейва и при покупке расширения. База остаётся
 * на своей клетке (`basePos`), новые полосы получают жилы этой карты.
 */
export const ensureGridSize = (
  grid: typeof DEFAULT_GRID & { basePos?: GridCoord | null },
  targetWidth: number,
  targetHeight: number,
  mapId: MapId | null | undefined,
) => {
  const nextW = Math.max(grid.width, Math.max(1, Math.floor(targetWidth)));
  const nextH = Math.max(grid.height, Math.max(1, Math.floor(targetHeight)));
  if (nextW === grid.width && nextH === grid.height) return grid;

  const deposits: Record<string, DepositType> = { ...(grid.deposits ?? {}) };
  const reserves: DepositReserves = { ...(grid.depositReserves ?? {}) };
  const basePos = getBasePos(grid);
  const nextGrid = { width: nextW, height: nextH, basePos };

  // New columns for existing rows.
  if (nextW > grid.width) {
    scatterDepositsInto(deposits, reserves, { x0: grid.width, y0: 0, x1: nextW, y1: grid.height }, nextGrid, mapId);
  }
  // New rows for full width (including new columns).
  if (nextH > grid.height) {
    scatterDepositsInto(deposits, reserves, { x0: 0, y0: grid.height, x1: nextW, y1: nextH }, nextGrid, mapId);
  }

  /*
   * База никогда не стоит на месторождении. Здесь чистилась клетка (nextW-1, nextH-1) —
   * правый нижний угол, — тогда как база это отдельная клетка (getBasePos). То есть страховка
   * стирала случайную жилу на краю и не защищала настоящую клетку базы.
   */
  const nextBase = getBasePos(nextGrid);
  const baseKey = `${nextBase.x},${nextBase.y}`;
  delete deposits[baseKey];
  delete reserves[baseKey];

  // If the selection fell out of bounds somehow, clear it.
  const selected = grid.selected && (grid.selected.x >= nextW || grid.selected.y >= nextH) ? null : grid.selected;

  return {
    ...grid,
    width: nextW,
    height: nextH,
    basePos,
    selected,
    deposits,
    depositReserves: reserves,
  };
};

/*
 * Стартовое поле раскладывается НЕ всеми типами: редких металлов и урана на этой планете
 * не бывает (Scens/15, §4). Это не обеднение старта, а причина, по которой в игре вообще
 * появляется торговля: первая постройка, которой нужен титан, упирается в то, что добыть
 * его здесь нельзя ни при каком развитии.
 */
const INITIAL_DEPOSIT_FIELD = generateDeposits(BASE_GRID_SIZE, BASE_GRID_SIZE, {
  types: STARTER_MAP_DEPOSITS,
});

export const DEFAULT_GRID = {
  width: BASE_GRID_SIZE,
  height: BASE_GRID_SIZE,
  selected: null as GridCoord | null,
  tiles: {} as Record<string, string>,
  deposits: INITIAL_DEPOSIT_FIELD.deposits,
  // Запасы месторождений (bigplan.md, пункт 38): источники иссякаемы, см. core/systems/deposits.
  depositReserves: INITIAL_DEPOSIT_FIELD.reserves as DepositReserves,
  buffers: {
    base: {
      energy: INITIAL_RESOURCES.energy.amount.toString(),
      ore: INITIAL_RESOURCES.ore.amount.toString(),
      ice: INITIAL_RESOURCES.ice.amount.toString(),
      carbon: INITIAL_RESOURCES.carbon.amount.toString(),
      steel: INITIAL_RESOURCES.steel.amount.toString(),
      dark_matter: INITIAL_RESOURCES.dark_matter.amount.toString(),
      // Фаза 2: Базовые новые ресурсы
      natural_gas: INITIAL_RESOURCES.natural_gas.amount.toString(),
      oil: INITIAL_RESOURCES.oil.amount.toString(),
      gasoline: INITIAL_RESOURCES.gasoline.amount.toString(),
      plastic: INITIAL_RESOURCES.plastic.amount.toString(),
      glass: INITIAL_RESOURCES.glass.amount.toString(),
      chemicals: INITIAL_RESOURCES.chemicals.amount.toString(),
      sand: INITIAL_RESOURCES.sand.amount.toString(),
      // Фаза 2.3: Металлические ресурсы
      uranium: INITIAL_RESOURCES.uranium.amount.toString(),
      chrome: INITIAL_RESOURCES.chrome.amount.toString(),
      titanium: INITIAL_RESOURCES.titanium.amount.toString(),
    },
  } as Record<string, Partial<Record<ResourceType, string>>>,
  activeTransports: [] as Array<{
    from: { x: number; y: number };
    to: { x: number; y: number };
    resource: ResourceType;
    amount: string;
  }>,
  lastDtSeconds: 0,
  selectedBuildId: null as string | null,
  highlightedBuildingId: null as string | null, // ID здания для подсветки на карте
  marketPolicy: {} as Record<string, Partial<Record<TradeResourceType, { import?: boolean; export?: boolean }>>>,
  tileLevels: {} as Record<string, number>,
  tileEvolutionLevels: {} as Record<string, number>,
  tileDisabled: {} as Record<string, boolean>,
  // Фаза 5: Продвинутые настройки зданий
  tileSettings: {} as Record<string, import('../gameTypes.buildings').TileBuildingSettings>,
};

/*
 * Стартовая энергия — параметр (группа «Старт игры»). Остальные ресурсы стартуют с нуля, а
 * стартовые ресурсы планет задаёт паспорт карты (constants/maps.ts, `startingResources`).
 * Буферы DEFAULT_GRID — значение из кода, снятое при загрузке модуля; сбросы берут
 * startingBaseBuffers(), который без правки возвращает ровно их.
 */
const START_ENERGY = balanceDecimal(
  {
    key: 'start.energy',
    group: 'Старт игры',
    section: 'Ресурсы',
    label: 'Стартовая энергия',
    hint: 'Больше вместимости аккумулятора не ляжет: лишнее срежет лимит склада',
    unit: '⚡',
    default: 50,
    min: 0,
    max: 1e12,
    step: 10,
  },
  INITIAL_RESOURCES.energy.amount,
);

/** Буферы базы нового забега с правкой стартовой энергии. Без правки — те же, что в DEFAULT_GRID. */
export function startingBaseBuffers(): typeof DEFAULT_GRID.buffers {
  const energy = START_ENERGY.dec();
  if (energy === INITIAL_RESOURCES.energy.amount) return DEFAULT_GRID.buffers;
  return { ...DEFAULT_GRID.buffers, base: { ...DEFAULT_GRID.buffers.base, energy: energy.toString() } };
}

/** Стартовое поле нового забега. Без правок — сам DEFAULT_GRID, как раньше. */
export function startingGrid(): typeof DEFAULT_GRID {
  const buffers = startingBaseBuffers();
  return buffers === DEFAULT_GRID.buffers ? DEFAULT_GRID : { ...DEFAULT_GRID, buffers };
}
