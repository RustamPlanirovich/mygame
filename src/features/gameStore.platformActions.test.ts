/**
 * Действия на платформе касаются платформы, а удалённая платформа ничего после себя не
 * оставляет (аудит 12.2026, п. 49, 67, 145, 146, 150, 151, 152).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { demolitionCostOf, demolitionOptionsOf, useGameStore } from './gameStore';
import { planDemolition } from '../core/systems/demolition';
import { D } from '../core/math/format';
import type { GridState, Caravan, ResourceType, SpacePlatform } from '../core/gameTypes';

const S = () => useGameStore.getState();
const AT = { x: 1, y: 1 };
const KEY = '1,1';
const stock = (res: ResourceType) => D(S().grid.buffers.base?.[res] ?? 0);
const platform = (i = 0): SpacePlatform => S().galaxies.platforms[i];
const count = (id: string) => S().buildings.find((b) => b.id === id)!.count;
const titles = () => S().galaxies.notifications.map((n) => n.title);

const patchBase = (patch: Partial<GridState>) => useGameStore.setState((s) => ({ grid: { ...s.grid, ...patch } }));
const patchPlatform = (patch: (p: SpacePlatform) => Partial<SpacePlatform>, i = 0) =>
  useGameStore.setState((s) => ({
    galaxies: { ...s.galaxies, platforms: s.galaxies.platforms.map((p, n) => (n === i ? { ...p, ...patch(p) } : p)) },
  }));
const patchTiles = (patch: Partial<GridState>, i = 0) => patchPlatform((p) => ({ grid: { ...p.grid, ...patch } }), i);
const setCount = (id: string, n: number) =>
  useGameStore.setState((s) => ({ buildings: s.buildings.map((b) => (b.id === id ? { ...b, count: n } : b)) }));

beforeEach(() => {
  S().resetGame();
  useGameStore.setState((s) => {
    const resources = { ...s.resources };
    const base: Partial<Record<ResourceType, string>> = {};
    for (const res of Object.keys(resources) as ResourceType[]) {
      resources[res] = { ...resources[res], max: resources[res].max.mul(1e7), amount: resources[res].max.mul(1e6) };
      base[res] = resources[res].amount.toString();
    }
    return {
      resources,
      grid: { ...s.grid, buffers: { base } },
      currency: { ...s.currency, credits: D(1e12), influence: D(1e9) },
      randomEvents: { ...s.randomEvents, eventsEnabled: false },
      combat: { ...s.combat, nextWaveAt: 9e15 },
      research: { ...s.research, levels: { ...s.research.levels, storage_caps: 2e7 }, technologies: { ...s.research.technologies, defense_systems: true } },
    };
  });
  S().createPlatform(S().galaxies.currentGalaxyId, 'Первая');
  S().createPlatform(S().galaxies.currentGalaxyId, 'Вторая');
  // Волны не нужны: проверяется хозяйство, а не бой.
  patchPlatform((p) => ({ combat: { ...p.combat, nextWaveAt: 9e15 } }), 0);
  patchPlatform((p) => ({ combat: { ...p.combat, nextWaveAt: 9e15 } }), 1);
  S().setActivePlatform(platform().id);
});

describe('действие касается той сетки, что на экране (п. 49)', () => {
  const same = { tiles: { [KEY]: 'steel_smelter_mk1' }, tileLevels: { [KEY]: 3 } };
  beforeEach(() => {
    patchBase(same);
    patchTiles(same);
    setCount('steel_smelter_mk1', 2);
  });

  it('снос убирает здание платформы, а здание базы на той же клетке стоит', () => {
    S().removeBuildingAt(AT);
    expect(platform().grid.tiles[KEY]).toBeUndefined();
    expect(S().grid.tiles[KEY]).toBe('steel_smelter_mk1');
    expect(count('steel_smelter_mk1')).toBe(1);
  });

  it('выключение останавливает платформу, а не базу', () => {
    S().toggleBuildingDisabled(AT);
    expect(platform().grid.tileDisabled?.[KEY]).toBe(true);
    expect(S().grid.tileDisabled?.[KEY]).toBeFalsy();
    S().toggleBuildingDisabled(AT);
    expect(platform().grid.tileDisabled?.[KEY]).toBeFalsy();
  });

  it('сумма возврата в панели выделения равна начисленной', () => {
    patchTiles({ tiles: { [KEY]: 'steel_smelter_mk1', '2,1': 'steel_smelter_mk1' } });
    setCount('steel_smelter_mk1', 3);
    useGameStore.setState((s) => ({ politics: { ...s.politics, activePolicies: ['energy_priority'] } }));
    // Ровно этот вызов делает SelectionActionBar.
    const shown = planDemolition([KEY, '2,1'], platform().grid.tiles, S().buildings, demolitionCostOf, demolitionOptionsOf(S()));
    const before = stock('ore');
    S().removeBuildingsAt([AT, { x: 2, y: 1 }]);
    expect(shown.refund.ore!.gt(0)).toBe(true);
    expect(stock('ore').sub(before).toNumber()).toBeCloseTo(shown.refund.ore!.toNumber(), 6);
  });

  it('понижение и улучшение меняют только платформу', () => {
    S().downgradeBuildingAt(AT);
    expect(platform().grid.tileLevels?.[KEY]).toBe(2);
    expect(S().grid.tileLevels?.[KEY]).toBe(3);
    S().upgradeBuildingAt(AT);
    expect(platform().grid.tileJobs?.[KEY]?.targetLevel).toBe(3);
    expect(S().grid.tileJobs?.[KEY]).toBeUndefined();
  });

  it('отмена стройки на платформе возвращает уплаченное на склад базы', () => {
    const before = stock('ore');
    S().selectBuild('steel_smelter_mk1');
    S().placeSelectedBuildAt({ x: 2, y: 2 });
    expect(stock('ore').lt(before)).toBe(true);
    S().cancelTileJob({ x: 2, y: 2 });
    expect(platform().grid.tiles['2,2']).toBeUndefined();
    expect(stock('ore').toString()).toBe(before.toString());
    expect(count('steel_smelter_mk1')).toBe(2);
  });

  it('выключенное здание платформы не производит', () => {
    const produced = (disabled: boolean) => {
      patchTiles({ tiles: { [KEY]: 'solar_panel_mk1' }, tileLevels: {}, tileDisabled: { [KEY]: disabled } });
      patchPlatform((p) => ({ resources: { ...p.resources, energy: { ...p.resources.energy, amount: D(0) } } }));
      S().tick(1);
      return platform().resources.energy.amount.toNumber();
    };
    expect(produced(false)).toBeGreaterThan(0);
    expect(produced(true)).toBe(0);
  });
});

describe('клетка забывает снесённое здание (п. 67)', () => {
  it('настройки, правила и содержимое клетки новому зданию не достаются', () => {
    S().setActivePlatform(null);
    patchBase({
      tiles: { [KEY]: 'steel_smelter_mk1' },
      tileSettings: { [KEY]: { mode: 'eco' } } as unknown as GridState['tileSettings'],
      marketPolicy: { [KEY]: { ore: { import: true } } } as GridState['marketPolicy'],
      buffers: { ...S().grid.buffers, [KEY]: { steel: '40' } },
    });
    setCount('steel_smelter_mk1', 1);
    const before = stock('steel');

    S().removeBuildingAt(AT);

    expect(S().grid.tileSettings?.[KEY]).toBeUndefined();
    expect(S().grid.marketPolicy?.[KEY]).toBeUndefined();
    expect(S().grid.buffers[KEY]).toBeUndefined();
    // Накопленное в клетке не пропало, а уехало на склад.
    expect(stock('steel').sub(before).toNumber()).toBeCloseTo(40, 6);
  });
});

describe('отказ в постройке объясняется (п. 145)', () => {
  it('возвращает причину и показывает её уведомлением, но не повторяет на каждый клик', () => {
    vi.useFakeTimers({ now: Date.now() + 60_000 });
    try {
      S().setActivePlatform(null);
      patchBase({ tiles: { [KEY]: 'steel_smelter_mk1' } });
      S().clearNotifications();
      S().selectBuild('steel_smelter_mk1');

      expect(S().placeSelectedBuildAt(AT)).toContain('Клетка уже занята');
      S().placeSelectedBuildAt(AT);
      expect(titles()).toEqual(['Построить нельзя']);

      vi.advanceTimersByTime(10_000);
      S().placeSelectedBuildAt(AT);
      expect(titles()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('удачная постройка и клик без выбранного здания — без причины и без уведомления', () => {
    S().clearNotifications();
    expect(S().placeSelectedBuildAt(AT)).toBeNull();
    S().selectBuild('steel_smelter_mk1');
    expect(S().placeSelectedBuildAt(AT)).toBeNull();
    expect(platform().grid.tiles[KEY]).toBe('steel_smelter_mk1');
    expect(titles()).toEqual([]);
  });

  it('хватает ли ресурсов, решает склад базы, а не его зеркало', () => {
    patchBase({ buffers: { base: {} } });
    S().selectBuild('steel_smelter_mk1');
    expect(S().placeSelectedBuildAt(AT)).toContain('Не хватает на складе базы');
    expect(platform().grid.tiles[KEY]).toBeUndefined();
  });
});

describe('удалённая платформа (п. 146)', () => {
  const ship = (assignedTo: string) => ({
    id: 'ship', type: 'fighter' as const, name: 'Проба', level: 1, maxHp: D(1), hp: D(1), dps: D(1), armor: D(1),
    speed: 1, status: 'defending' as const, experience: 0, upgradeLevel: 0, assignedTo,
  });

  it('открытую платформу удалили — база снова строится, корабли свободны, счётчик убавлен', () => {
    patchTiles({ tiles: { [KEY]: 'steel_smelter_mk1', '2,2': 'steel_smelter_mk1' } });
    setCount('steel_smelter_mk1', 3);
    useGameStore.setState((s) => ({ fleet: { ...s.fleet, ships: [ship(platform().id)] } }));

    S().removePlatform(platform().id);

    expect(S().galaxies.activePlatformId).toBeUndefined();
    expect(S().fleet.ships[0]).toMatchObject({ assignedTo: undefined, status: 'idle' });
    expect(count('steel_smelter_mk1')).toBe(1);
    S().selectBuild('steel_smelter_mk1');
    expect(S().placeSelectedBuildAt(AT)).toBeNull();
    expect(S().grid.tiles[KEY]).toBe('steel_smelter_mk1');
  });

  it('удаление другой платформы открытую не закрывает', () => {
    S().removePlatform(platform(1).id);
    expect(S().galaxies.activePlatformId).toBe(platform().id);
  });

  it('старый сейв со ссылкой на пропавшую платформу лечится первым шагом', () => {
    useGameStore.setState((s) => ({
      galaxies: { ...s.galaxies, activePlatformId: 'пропала' },
      fleet: { ...s.fleet, ships: [ship('пропала')] },
    }));
    S().tick(0.05);
    expect(S().galaxies.activePlatformId).toBeUndefined();
    expect(S().fleet.ships[0].status).toBe('idle');
  });

  it('корабль на живой платформе и у базы остаётся на месте', () => {
    useGameStore.setState((s) => ({ fleet: { ...s.fleet, ships: [ship(platform().id), ship('main_base')] } }));
    const before = S().fleet;
    S().tick(0.05);
    expect(S().fleet).toBe(before);
  });
});

describe('щит платформы (п. 150)', () => {
  it('генератор добавляет обещанный каталогом запас, снос его забирает', () => {
    patchTiles({ tiles: { [KEY]: 'shield_generator_mk1' } });
    S().tick(0.05);
    expect(platform().shieldMaxHp.toNumber()).toBe(1000);
    patchPlatform(() => ({ shieldHp: D(1000) }));
    patchTiles({ tiles: {} });
    S().tick(0.05);
    expect(platform().shieldMaxHp.toNumber()).toBe(500);
    expect(platform().shieldHp.toNumber()).toBe(500);
  });

  it('улучшение «Защита» умножает собственный щит и не теряется на следующем шаге', () => {
    S().upgradePlatform(platform().id, 'defense');
    const upgraded = platform().shieldMaxHp.toNumber();
    S().tick(0.05);
    expect(upgraded).toBe(750);
    expect(platform().shieldMaxHp.toNumber()).toBe(750);
  });
});

describe('улучшение, которое ничего не даёт (п. 151)', () => {
  it('за уровень турели деньги не берутся ни кнопкой, ни «МАКС»', () => {
    patchTiles({ tiles: { [KEY]: 'defense_turret_mk1' } });
    const before = { credits: S().currency.credits, steel: stock('steel') };
    S().upgradeBuildingAt(AT);
    S().maxUpgradeBuildingAt(AT);
    expect(platform().grid.tileJobs?.[KEY]).toBeUndefined();
    expect(S().currency.credits.eq(before.credits)).toBe(true);
    expect(stock('steel').eq(before.steel)).toBe(true);
  });
});

describe('прибытие каравана (п. 152)', () => {
  const arrive = (toId: string, cargo: Partial<Record<ResourceType, ReturnType<typeof D>>>) => {
    useGameStore.setState((s) => ({
      intergalacticLogistics: {
        ...s.intergalacticLogistics,
        caravans: [
          {
            id: 'caravan_1', fromId: 'main_base', toId, cargo, status: 'traveling', progress: 0,
            departureTime: Date.now() - 2000, arrivalTime: Date.now() - 1000, riskLevel: 0, defense: D(1),
          } as unknown as Caravan,
        ],
      },
    }));
    S().clearNotifications();
    for (let i = 0; i < 30; i++) S().tick(0.05);
    expect(S().intergalacticLogistics.caravans).toHaveLength(0);
  };

  it('платформы больше нет — груз возвращается на базу, доставка не засчитана', () => {
    const before = stock('uranium');
    arrive('пропала', { uranium: D(50) });
    expect(stock('uranium').sub(before).toNumber()).toBeCloseTo(50, 6);
    expect(titles()).toContain('Караван вернулся на базу');
    expect(titles()).not.toContain('✅ Караван доставлен');
    expect(S().stats.caravansDelivered).toBe(0);
  });

  it('склад платформы полон — о потере сказано, об «успехе» нет', () => {
    patchPlatform((p) => ({
      resources: { ...p.resources, uranium: { ...p.resources.uranium, amount: D(95), max: D(100) } },
    }));
    arrive(platform().id, { uranium: D(50) });
    expect(platform().resources.uranium.amount.toNumber()).toBe(100);
    expect(S().galaxies.notifications.find((n) => n.title === 'Груз не влез на склад')?.message).toContain('45');
    expect(titles()).not.toContain('✅ Караван доставлен');
    expect(S().stats.caravansDelivered).toBe(1);
  });

  it('всё влезло — обычное сообщение об успехе', () => {
    arrive(platform().id, { uranium: D(5) });
    expect(platform().resources.uranium.amount.toNumber()).toBe(5);
    expect(titles()).toContain('✅ Караван доставлен');
  });
});
