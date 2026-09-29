/**
 * Сеть складов (bigplan.md, пункт 48).
 *
 * Игрок видел, что склады «не работают»: стрелки слоя «Потоки» вели в базу даже от шахты
 * вплотную к складу, а инспектор склада не показывал содержимого. Тесты проверяют две вещи,
 * на которые опираются и тик, и карта, и инспектор: КУДА здание сдаёт груз и КАКАЯ доля общего
 * запаса приходится на склад — числами, а не формой.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import type Decimal from 'break_eternity.js';
import {
  createStorageRouter,
  expandWarehouseProductionMultipliers,
  isStorageBuilding,
  nearestStorage,
  storageClients,
  storageShare,
  totalCapacityAdds,
  type StorageNode,
  type StorageTarget,
} from './storageNetwork';
import { scanGrid } from './gridScan';
import { D } from '../math/format';
import { setActiveGridGeometry } from '../math/hexGeometry';
import type { Building, ResourceType } from '../gameTypes';

function building(id: string, extra: Partial<Building> = {}): Building {
  return { id, name: id, description: '', baseCost: {}, production: {}, count: 1, ...extra } as unknown as Building;
}

const WAREHOUSE = building('warehouse_mk1', { logisticsRadius: 2, productionMultipliers: { ore: D(500) } });
const BATTERY = building('battery_mk1', { productionMultipliers: { energy: D(50) } });
const HUB = building('logistics_hub_mk1', { logisticsRadius: 10 });
const MINER = building('miner_mk1', { production: { ore: D(1) } });
const SMELTER = building('steel_smelter_mk1', {
  production: { steel: D(0.4) },
  consumption: { ore: D(0.8), energy: D(1) },
});
const GENERATOR = building('generator_mk1', { production: { energy: D(5) }, powerGridRadius: 3 });

const catalog = new Map<string, Building>(
  [WAREHOUSE, BATTERY, HUB, MINER, SMELTER, GENERATOR].map((b) => [b.id, b]),
);

const BASE: StorageTarget = { key: '10,10', pos: { x: 10, y: 10 } };
const node = (x: number, y: number, radius = 2): StorageNode => ({ key: `${x},${y}`, x, y, radius });

beforeEach(() => {
  setActiveGridGeometry('square');
});

describe('какое здание считается складом', () => {
  it('склад с зоной и вместимостью — да', () => {
    expect(isStorageBuilding(WAREHOUSE)).toBe(true);
  });

  it('конденсатор (только энергия) и логистический центр (нечего хранить) — нет', () => {
    expect(isStorageBuilding(BATTERY)).toBe(false);
    expect(isStorageBuilding(building('cap', { logisticsRadius: 3, productionMultipliers: { energy: D(50) } }))).toBe(false);
    expect(isStorageBuilding(HUB)).toBe(false);
    expect(isStorageBuilding(undefined)).toBe(false);
  });
});

describe('куда здание сдаёт груз', () => {
  it('без складов — всегда в базу', () => {
    expect(nearestStorage({ x: 3, y: 10 }, BASE, [])).toBe(BASE);
  });

  it('в зоне склада, и склад ближе базы — в склад', () => {
    const target = nearestStorage({ x: 3, y: 10 }, BASE, [node(4, 10)]);
    expect(target.key).toBe('4,10');
    expect(target.pos).toEqual({ x: 4, y: 10 });
  });

  it('в зоне склада, но база ближе — в базу', () => {
    expect(nearestStorage({ x: 11, y: 10 }, BASE, [node(13, 10)]).key).toBe(BASE.key);
  });

  it('при равенстве расстояний — в базу: стрелка не должна переезжать без причины', () => {
    expect(nearestStorage({ x: 11, y: 10 }, BASE, [node(12, 10)]).key).toBe(BASE.key);
  });

  it('вне зоны склада — в базу, даже если склад ближе', () => {
    // До склада 3 шага, до базы 6, но зона ромбом: |0| + |3| > 2.
    expect(nearestStorage({ x: 4, y: 13 }, BASE, [node(4, 10)]).key).toBe(BASE.key);
  });

  it('из двух складов — ближайший, при равенстве — меньший ключ', () => {
    const nodes = [node(4, 14), node(4, 10)];
    expect(nearestStorage({ x: 4, y: 13 }, BASE, nodes).key).toBe('4,14');
    expect(nearestStorage({ x: 4, y: 12 }, BASE, nodes).key).toBe('4,10');
    expect(nearestStorage({ x: 4, y: 12 }, BASE, [...nodes].reverse()).key).toBe('4,10');
  });

  it('маршрутизатор отвечает так же, как прямой расчёт', () => {
    const nodes = [node(4, 10), node(4, 14)];
    const route = createStorageRouter(BASE, nodes);
    for (const pos of [{ x: 3, y: 10 }, { x: 4, y: 13 }, { x: 11, y: 10 }, { x: 4, y: 12 }]) {
      const key = `${pos.x},${pos.y}`;
      expect(route(key, pos).key).toBe(nearestStorage(pos, BASE, nodes).key);
      // Второй вызов — из памяти, ответ тот же.
      expect(route(key, pos).key).toBe(nearestStorage(pos, BASE, nodes).key);
    }
  });
});

describe('вместимость складов', () => {
  const baseCaps = { energy: D(100), ore: D(1000), ice: D(800) } as Record<ResourceType, Decimal>;

  it('Складской Модуль добирает непрописанные ресурсы половиной базового лимита, кроме энергии', () => {
    const adds = expandWarehouseProductionMultipliers('warehouse_mk1', { ore: D(500) }, baseCaps);
    expect(adds.ore?.toNumber()).toBe(500);
    expect(adds.ice?.toNumber()).toBe(400);
    expect(adds.energy).toBeUndefined();
  });

  it('Продвинутое Хранилище добирает целым лимитом, прочие здания — ровно паспорт', () => {
    expect(expandWarehouseProductionMultipliers('advanced_warehouse_mk1', { ore: D(1000) }, baseCaps).ice?.toNumber()).toBe(800);
    expect(expandWarehouseProductionMultipliers('battery_mk1', { energy: D(50) }, baseCaps)).toEqual({ energy: D(50) });
  });

  it('сумма прибавок — паспорт × уровень по всем клеткам', () => {
    const total = totalCapacityAdds(
      { '4,10': 'warehouse_mk1', '4,14': 'warehouse_mk1', '1,1': 'battery_mk1', '2,2': 'miner_mk1' },
      { '4,14': 2 },
      catalog,
      baseCaps,
    );
    expect(total.ore?.toNumber()).toBe(1500);
    expect(total.ice?.toNumber()).toBe(1200);
    expect(total.energy?.toNumber()).toBe(50);
  });
});

describe('доля склада в общем запасе', () => {
  // База 1000 руды, склад А +500, склад Б (ур. 2) +1000: всего 2500 мест, ×2 от апгрейда.
  const baseCaps = { ore: D(1000) };
  const total = { ore: D(1500) };
  const stock = (amount: number) => (r: ResourceType) =>
    r === 'ore' ? { amount: D(amount), max: D(5000) } : undefined;

  it('доля — прибавка склада к сумме мест, множитель вместимости сокращается', () => {
    const [a] = storageShare({ own: { ore: D(500) }, total, baseCaps, stock: stock(2500) });
    expect(a.resource).toBe('ore');
    expect(a.capacity.toNumber()).toBe(1000);
    expect(a.amount.toNumber()).toBe(500);

    const [b] = storageShare({ own: { ore: D(1000) }, total, baseCaps, stock: stock(2500) });
    expect(b.capacity.toNumber()).toBe(2000);
    expect(b.amount.toNumber()).toBe(1000);
  });

  it('доли складов и базы в сумме дают весь запас', () => {
    const shareOf = (own: number) =>
      storageShare({ own: { ore: D(own) }, total, baseCaps, stock: stock(2500) })[0].amount.toNumber();
    // Доля базы — её паспортный лимит, считается той же формулой.
    expect(shareOf(500) + shareOf(1000) + shareOf(1000)).toBeCloseTo(2500, 9);
  });

  it('энергию склады не держат, переполненный запас не раздувает долю', () => {
    const rows = storageShare({
      own: { ore: D(500), energy: D(50) },
      total,
      baseCaps,
      stock: (r) => (r === 'ore' ? { amount: D(9000), max: D(5000) } : { amount: D(10), max: D(100) }),
    });
    expect(rows.map((r) => r.resource)).toEqual(['ore']);
    expect(rows[0].amount.toNumber()).toBe(1000);
  });
});

describe('кого обслуживает склад', () => {
  it('считает здания, которым этот склад ближайший; энергию не возят', () => {
    const tiles = {
      '4,10': 'warehouse_mk1',
      '3,10': 'miner_mk1', // сдаёт руду
      '5,10': 'steel_smelter_mk1', // сдаёт сталь и берёт руду
      '4,11': 'generator_mk1', // только энергия — не клиент
      '20,20': 'miner_mk1', // далеко — возит в базу
    };
    const route = createStorageRouter(BASE, [node(4, 10)]);
    expect(storageClients('4,10', tiles, catalog, route)).toEqual({ producers: 2, consumers: 1 });
    expect(storageClients(BASE.key, tiles, catalog, route)).toEqual({ producers: 1, consumers: 0 });
  });
});

describe('скан сетки находит склады', () => {
  const scan = (tiles: Record<string, string>, tileDisabled: Record<string, boolean> = {}) =>
    scanGrid({ tiles, buildingsById: catalog, tileDisabled, width: 30, height: 30 });

  it('работающий склад — узел сети, логистический центр — нет', () => {
    const result = scan({ '4,10': 'warehouse_mk1', '8,8': 'logistics_hub_mk1' });
    expect(result.activeStorageNodes).toEqual([{ key: '4,10', x: 4, y: 10, radius: 2 }]);
    expect(result.activeLogisticsHubs).toHaveLength(2);
  });

  it('остановленный или строящийся склад груз не принимает', () => {
    expect(scan({ '4,10': 'warehouse_mk1' }, { '4,10': true }).activeStorageNodes).toEqual([]);
  });
});
