/**
 * МАРШРУТЫ ДОСТАВКИ: откуда завод берёт сырьё — чистая часть тика.
 *
 * Для каждого потребителя и каждого его ресурса — источники по возрастанию расстояния. Список
 * дорогой (потребители × производители), поэтому живёт между шагами и строится заново, только
 * когда поменялось то, из чего он посчитан.
 *
 * ЧТО БЫЛО СЛОМАНО (аудит 12.2026, п. 203). Ключом служили одни координаты: здания снесли и на те
 * же клетки поставили другие между двумя шагами — список оставался от прежних. Новый завод
 * маршрутов не имел вовсе и стоял без сырья при полном складе, пока игрок не построит что-нибудь
 * ещё. То же после правки рецепта в редакторе игры. Теперь ключ — что где стоит, рецепты каталога
 * и клетка базы.
 *
 * СРАВНЕНИЕ ВЫПОЛНЯЕТСЯ КАЖДЫЙ ШАГ, поэтому сначала ссылки: стор меняет их только вместе с
 * содержимым, и обычный шаг стоит трёх сравнений. Прежний ключ (все координаты, отсортированные и
 * склеенные в строку) собирался двадцать раз в секунду, чтобы убедиться, что ничего не изменилось.
 */

import type { Building, GridCoord, ResourceType } from '../gameTypes';
import { hexDistance } from '../math/hexGeometry';

/** Клетка потребителя → ресурс → клетки-источники, ближние первыми. */
export type LogisticsRoutes = Record<string, Partial<Record<ResourceType, string[]>>>;

type Recipe = Pick<Building, 'id' | 'production' | 'consumption'>;

export interface RouteInputs {
  tiles: Record<string, string>;
  /** Каталог с правками редактора: рецепты решают, кто производитель, а кто потребитель. */
  buildings: readonly Recipe[];
  /** Все ресурсы игры: склад базы — источник любого из них. */
  resources: Readonly<Record<string, unknown>>;
  /** Ключ буфера базы. */
  baseKey: string;
  basePos: GridCoord;
}

export function buildLogisticsRoutes({ tiles, buildings, resources, baseKey, basePos }: RouteInputs): LogisticsRoutes {
  const recipes = new Map(buildings.map((b) => [b.id, b]));

  const placed: Array<{ key: string; x: number; y: number; recipe: Recipe }> = [];
  for (const key in tiles) {
    const recipe = recipes.get(tiles[key]);
    const pos = recipe ? parseKey(key) : null;
    if (recipe && pos) placed.push({ key, x: pos.x, y: pos.y, recipe });
  }

  // 1. Источники каждого ресурса. База — первой: при равном расстоянии берут с неё.
  const sources: Record<string, Array<{ key: string; x: number; y: number }>> = {};
  for (const res of Object.keys(resources)) sources[res] = [{ key: baseKey, x: basePos.x, y: basePos.y }];
  for (const { key, x, y, recipe } of placed) {
    for (const res in recipe.production) (sources[res] ??= []).push({ key, x, y });
  }

  // 2. Потребителю — те же источники по расстоянию.
  const routes: LogisticsRoutes = {};
  for (const { key, x, y, recipe } of placed) {
    if (!recipe.consumption) continue;
    const own: Partial<Record<ResourceType, string[]>> = {};
    for (const res in recipe.consumption) {
      if (res === 'energy') continue; // Энергию раздаёт сеть, а не перевозки.
      own[res as ResourceType] = (sources[res] ?? [])
        .filter((s) => s.key !== key) // Сам себя не снабжает
        .map((s) => ({ key: s.key, dist: hexDistance(s.x, s.y, x, y) }))
        .sort((a, b) => a.dist - b.dist)
        .map((s) => s.key);
    }
    routes[key] = own;
  }
  return routes;
}

export interface LogisticsRouteCache {
  /** Маршруты для этого поля. Пока на нём ничего не поменялось — тот же объект. */
  routesFor(inputs: RouteInputs): LogisticsRoutes;
  /** Забыть всё: открыли другую базу. */
  reset(): void;
}

export function createLogisticsRouteCache(): LogisticsRouteCache {
  let known: RouteInputs | null = null;
  let routes: LogisticsRoutes = {};

  return {
    routesFor(inputs) {
      if (!known || !sameInputs(known, inputs)) routes = buildLogisticsRoutes(inputs);
      /*
       * Запоминаем и тогда, когда содержимое совпало, а ссылки новые: иначе полное сравнение
       * повторялось бы на каждом шаге до следующей постройки.
       */
      known = inputs;
      return routes;
    },
    reset() {
      known = null;
    },
  };
}

function sameInputs(a: RouteInputs, b: RouteInputs): boolean {
  return (
    a.basePos.x === b.basePos.x &&
    a.basePos.y === b.basePos.y &&
    sameTiles(a.tiles, b.tiles) &&
    sameRecipes(a.buildings, b.buildings)
  );
}

function sameTiles(a: Record<string, string>, b: Record<string, string>): boolean {
  if (a === b) return true;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/**
 * Рецепты, а не весь каталог: тик подменяет массив зданий при каждой покупке (счётчик, уровень),
 * а выпуск и потребление при этом остаются теми же объектами.
 */
function sameRecipes(a: readonly Recipe[], b: readonly Recipe[]): boolean {
  if (a === b) return true;
  return (
    a.length === b.length &&
    a.every((r, i) => r.id === b[i].id && r.production === b[i].production && r.consumption === b[i].consumption)
  );
}

/** Разбор ключа клетки. Локальный, чтобы модуль не зависел от стора. */
function parseKey(key: string): GridCoord | null {
  const comma = key.indexOf(',');
  if (comma <= 0) return null;
  const x = +key.slice(0, comma);
  const y = +key.slice(comma + 1);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}
