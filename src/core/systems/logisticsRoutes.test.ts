/**
 * Маршруты доставки: из чего строятся и когда строятся заново (аудит 12.2026, п. 203).
 *
 * Проверка в тике — features/gameStore.logisticsRoutes.test.ts. Здесь — обе стороны ключа: поменялись
 * здания или рецепты — список новый; не поменялось ничего — тот же объект, то есть работы не было.
 */

import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import type { Building } from '../gameTypes';
import { buildLogisticsRoutes, createLogisticsRouteCache, type RouteInputs } from './logisticsRoutes';

type Recipe = Pick<Building, 'id' | 'production' | 'consumption'>;

const MINE: Recipe = { id: 'mine', production: { ore: D(1) } };
const SMELTER: Recipe = { id: 'smelter', production: { steel: D(1) }, consumption: { energy: D(1), ore: D(2) } };
const BUILDINGS = [MINE, SMELTER];

const inputs = (over: Partial<RouteInputs> = {}): RouteInputs => ({
  tiles: { '1,1': 'mine', '9,9': 'mine', '2,1': 'smelter' },
  buildings: BUILDINGS,
  resources: { ore: 0, steel: 0, energy: 0 },
  baseKey: 'base',
  basePos: { x: 5, y: 5 },
  ...over,
});

describe('buildLogisticsRoutes', () => {
  it('источники — по расстоянию, база среди них, энергия перевозками не ходит', () => {
    expect(buildLogisticsRoutes(inputs())).toEqual({ '2,1': { ore: ['1,1', 'base', '9,9'] } });
  });

  it('завод не снабжает сам себя, а при равном расстоянии первой идёт база', () => {
    const recycler: Recipe = { id: 'recycler', production: { ore: D(1) }, consumption: { ore: D(1) } };
    const routes = buildLogisticsRoutes(
      inputs({ buildings: [recycler], tiles: { '4,5': 'recycler', '3,5': 'recycler' }, basePos: { x: 5, y: 5 } }),
    );
    expect(routes).toEqual({ '4,5': { ore: ['base', '3,5'] }, '3,5': { ore: ['4,5', 'base'] } });
  });
});

describe('createLogisticsRouteCache', () => {
  it('на том же поле отдаёт тот же список — и по тем же ссылкам, и по копиям', () => {
    const cache = createLogisticsRouteCache();
    const first = cache.routesFor(inputs());
    expect(cache.routesFor(inputs())).toBe(first);
    // Покупка подменяет здания копиями со счётчиком, рецепты внутри — прежние.
    expect(cache.routesFor(inputs({ buildings: BUILDINGS.map((b) => ({ ...b, count: 3 })) }))).toBe(first);
  });

  it('обычный шаг не перебирает клетки: ссылка та же — содержимое не читается', () => {
    const cache = createLogisticsRouteCache();
    let reads = 0;
    const tiles = new Proxy(inputs().tiles, {
      get: (target, key) => (reads++, Reflect.get(target, key)),
      ownKeys: (target) => (reads++, Reflect.ownKeys(target)),
    });
    cache.routesFor(inputs({ tiles }));
    reads = 0;
    for (let i = 0; i < 20; i++) cache.routesFor(inputs({ tiles }));
    expect(reads).toBe(0);
  });

  it.each<[string, Partial<RouteInputs>, unknown]>([
    ['другое здание на той же клетке', { tiles: { '1,1': 'smelter', '9,9': 'mine', '2,1': 'mine' } }, { '1,1': { ore: ['2,1', 'base', '9,9'] } }],
    ['здание переставили', { tiles: { '1,1': 'mine', '9,9': 'mine', '8,9': 'smelter' } }, { '8,9': { ore: ['9,9', 'base', '1,1'] } }],
    ['рецепт поправили в редакторе', { buildings: [MINE, { ...SMELTER, consumption: { steel: D(1) } }] }, { '2,1': { steel: ['base'] } }],
    ['база стоит в другом месте', { basePos: { x: 2, y: 1 } }, { '2,1': { ore: ['base', '1,1', '9,9'] } }],
  ])('%s — список новый', (_name, change, expected) => {
    const cache = createLogisticsRouteCache();
    cache.routesFor(inputs());
    expect(cache.routesFor(inputs(change))).toEqual(expected);
  });

  it('после открытия другой базы ничего прежнего не помнит', () => {
    const cache = createLogisticsRouteCache();
    const first = cache.routesFor(inputs());
    cache.reset();
    const second = cache.routesFor(inputs());
    expect(second).not.toBe(first);
    expect(second).toEqual(first);
  });
});
