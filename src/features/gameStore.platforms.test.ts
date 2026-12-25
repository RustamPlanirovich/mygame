/**
 * Платформы и топливо перевозок в живом сторе (bigplan.md, пункт 45).
 *
 * Чистые модули проверяются рядом с собой (`core/systems/platformProduction.test.ts`,
 * `transportFuel.test.ts`). Здесь — ровно те два противоречия, на которые указал игрок, но в
 * том виде, в каком он с ними сталкивается:
 *
 *   1. на карте без нефти караван не выезжал НИКОГДА, потому что топлива взять негде;
 *   2. здания на платформе работали без энергии и без сырья.
 *
 * Плюс регресс на списание через буфер базы: без него груз и топливо возвращались игроку при
 * каждой перезагрузке — `syncResourcesFromBase` перетирает `amount` значением из буфера.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { D } from '../core/math/format';
import type { GridState, ResourceType, SpacePlatform } from '../core/gameTypes';
import { createPlatformEnemy } from '../core/constants/enemies';
import { platformRepairCost } from '../core/systems/platformCost';
import { deserializeGame, serializeGame } from './gameSave';

beforeEach(() => {
  useGameStore.getState().resetGame();
});

/** Сколько ресурса лежит в буфере базы — единственный источник правды по складу. */
function baseBuffer(res: ResourceType) {
  const raw = useGameStore.getState().grid.buffers.base?.[res];
  return D(raw ?? 0);
}

function makePlatform() {
  useGameStore.setState((s) => ({
    currency: { ...s.currency, credits: D(1_000_000), influence: D(10_000) },
    // Без турели платформы платформа не строится (bigplan 58).
    research: { ...s.research, technologies: { ...s.research.technologies, defense_systems: true } },
  }));
  const galaxyId = useGameStore.getState().galaxies.currentGalaxyId;
  useGameStore.getState().createPlatform(galaxyId, 'Тестовая');
  return useGameStore.getState().galaxies.platforms[0];
}

/** Точечно поправить платформу в сторе, не переписывая всё дерево galaxies руками. */
function patchPlatform(id: string, patch: (p: SpacePlatform) => Partial<SpacePlatform>) {
  useGameStore.setState((s) => ({
    galaxies: {
      ...s.galaxies,
      platforms: s.galaxies.platforms.map((p) => (p.id === id ? { ...p, ...patch(p) } : p)),
    },
  }));
}

const platformGrid = (p: SpacePlatform, tiles: Record<string, string>): { grid: GridState } => ({
  grid: { ...p.grid, tiles },
});

describe('платформа: постройка', () => {
  it('без «Защитных систем» платформа не строится и ресурсы не списываются', () => {
    useGameStore.setState((s) => ({
      currency: { ...s.currency, credits: D(1_000_000), influence: D(10_000) },
    }));
    expect(useGameStore.getState().research.technologies.defense_systems).toBeFalsy();
    const galaxyId = useGameStore.getState().galaxies.currentGalaxyId;

    useGameStore.getState().createPlatform(galaxyId, 'Беззащитная');

    const s = useGameStore.getState();
    expect(s.galaxies.platforms).toHaveLength(0);
    expect(s.currency.credits.eq(1_000_000)).toBe(true);
    expect(s.currency.influence.eq(10_000)).toBe(true);
  });

  it('с «Защитными системами» строится и списывает цену', () => {
    const platform = makePlatform();
    expect(platform).toBeDefined();
    const s = useGameStore.getState();
    expect(s.galaxies.platforms).toHaveLength(1);
    expect(s.currency.credits.lt(1_000_000)).toBe(true);
  });
});

describe('платформа: производство', () => {
  it('без энергии и без сырья завод на платформе не производит ничего', () => {
    const platform = makePlatform();

    // Сталеплавильня требует руду и энергию — на новой платформе нет ни того, ни другого.
    useGameStore.setState((s) => ({
      galaxies: {
        ...s.galaxies,
        platforms: s.galaxies.platforms.map((p) =>
          p.id === platform.id
            ? { ...p, grid: { ...p.grid, tiles: { '3,3': 'steel_smelter_mk1' } } }
            : p,
        ),
      },
    }));

    useGameStore.getState().tick(1);

    const after = useGameStore.getState().galaxies.platforms[0];
    expect(after.resources.steel.amount.toNumber()).toBe(0);
    // Причина названа: либо нет энергии, либо нет входа — но клетка точно не «работает».
    expect((after.status?.noPower ?? 0) + (after.status?.noInput ?? 0)).toBe(1);
    expect(after.status?.working).toBe(0);
  });

  it('добытчик на жиле с генератором работает, и панель знает, что он работает', () => {
    const platform = makePlatform();

    useGameStore.setState((s) => ({
      galaxies: {
        ...s.galaxies,
        platforms: s.galaxies.platforms.map((p) =>
          p.id === platform.id
            ? {
                ...p,
                grid: {
                  ...p.grid,
                  tiles: { '0,0': 'solar_panel_mk1', '1,1': 'miner_mk1' },
                  deposits: { ...p.grid.deposits, '1,1': 'ore' as const },
                },
              }
            : p,
        ),
      },
    }));

    useGameStore.getState().tick(1);

    const after = useGameStore.getState().galaxies.platforms[0];
    expect(after.resources.ore.amount.toNumber()).toBeGreaterThan(0);
    expect(after.status?.working).toBe(2);
    expect(after.status?.noPower).toBe(0);
  });

  it('апгрейд «Хранилище» реально поднимает лимит склада', () => {
    const platform = makePlatform();
    const before = platform.resources.ore.max;

    useGameStore.getState().upgradePlatform(platform.id, 'storage');

    const after = useGameStore.getState().galaxies.platforms[0];
    expect(after.resources.ore.max.toNumber()).toBeCloseTo(before.mul(1.5).toNumber());
  });

  it('бензиновая станция с пустым баком не питает платформу, с полным — питает (bigplan 73)', () => {
    const platform = makePlatform();
    const energyWith = (gasoline: number) => {
      patchPlatform(platform.id, (p) => ({
        ...platformGrid(p, { '0,0': 'fuel_power_plant_mk1' }),
        resources: { ...p.resources, gasoline: { ...p.resources.gasoline, amount: D(gasoline) } },
      }));
      useGameStore.getState().tick(1);
      return useGameStore.getState().galaxies.platforms[0].status!;
    };
    expect(energyWith(0)).toMatchObject({ energyProduction: 0, noFuel: 1 });
    expect(energyWith(100).energyProduction).toBeGreaterThan(0);
  });

  it('платформа из прежнего сохранения получает отсрочку, из нового — ровно свой остаток', () => {
    const platform = makePlatform();
    patchPlatform(platform.id, () => ({ fuelGrace: 42 }));
    const saved = JSON.parse(JSON.stringify(serializeGame(useGameStore.getState())));
    expect(deserializeGame(saved).galaxies.platforms[0].fuelGrace).toBe(42);

    delete saved.galaxies.platforms[0].fuelGrace;
    expect(deserializeGame(saved).galaxies.platforms[0].fuelGrace).toBe(15 * 60);
  });
});

/*
 * ОБОРОНА: КТО КОГО ЗАЩИЩАЕТ.
 *
 * Жалоба игрока: «турели с основной базы охраняют и платформу, хотя платформа в космосе».
 * Разбор показал склейку в обе стороны — бой базы считал турели по глобальному счётчику
 * каталога (а тот растёт и от построек на платформе), а собственные турели платформы не
 * стреляли вообще, потому что их считало действие, которое никто не вызывал.
 */
describe('платформа: оборона', () => {
  /** Немирная карта: на «Тренировочном полигоне» волн не бывает вовсе. */
  function hostileMap() {
    useGameStore.setState((s) => ({ maps: { ...s.maps, currentMapId: 'map_barren_moon' } }));
  }

  it('турель, построенная на платформе, не защищает базу', () => {
    hostileMap();
    const platform = makePlatform();

    // Ровно то, что делает placeSelectedBuildAt на платформе: клетка платформы + счётчик
    // каталога (счётчик общий на базу и платформы, и именно он раньше шёл в бой базы).
    patchPlatform(platform.id, (p) => platformGrid(p, { '2,2': 'turret_mk1' }));
    useGameStore.setState((s) => ({
      buildings: s.buildings.map((b) => (b.id === 'turret_mk1' ? { ...b, count: b.count + 3 } : b)),
      combat: {
        ...s.combat,
        enemies: [{ id: 'e1', type: 'scout' as const, maxHp: D(50), hp: D(50), distance: 0.9, speed: 0.01 }],
        waveEndsAt: Date.now() + 30_000,
      },
    }));

    useGameStore.getState().tick(1);

    const combat = useGameStore.getState().combat;
    /*
     * Турели на базе нет: стрелять нечем, значит и энергии оборона не просит. Проверяем
     * именно расход и долю залпа — HP врага трогает ещё и нанорой, он работает бесплатно и
     * к турелям отношения не имеет.
     */
    expect(combat.defenseEnergyNeedPerSecond.toNumber()).toBe(0);
    expect(combat.defenseEnergyUsedPerSecond.toNumber()).toBe(0);
    expect(combat.defenseFireRatio.toNumber()).toBe(0);
  });

  it('турель на платформе стреляет по врагам платформы', () => {
    const platform = makePlatform();

    patchPlatform(platform.id, (p) => ({
      ...platformGrid(p, { '0,0': 'solar_panel_mk1', '1,1': 'defense_turret_mk1' }),
      combat: { ...p.combat, enemies: [createPlatformEnemy('pirate_raider', 1)] },
    }));
    const hpBefore = useGameStore.getState().galaxies.platforms[0].combat.enemies[0].hp;

    useGameStore.getState().tick(1);

    const after = useGameStore.getState().galaxies.platforms[0];
    // Панель наконец показывает реальное число стволов, а враг получает урон.
    expect(after.combat.turretCount).toBe(1);
    const enemy = after.combat.enemies[0];
    expect(enemy === undefined || enemy.hp.lt(hpBefore)).toBe(true);
  });

  it('без энергии турель платформы не стреляет', () => {
    const platform = makePlatform();

    // Та же турель, но без электростанции: энергобаланс платформы в нуле.
    patchPlatform(platform.id, (p) => ({
      ...platformGrid(p, { '1,1': 'defense_turret_mk1' }),
      combat: { ...p.combat, enemies: [createPlatformEnemy('pirate_raider', 1)] },
    }));
    const hpBefore = useGameStore.getState().galaxies.platforms[0].combat.enemies[0].hp;

    useGameStore.getState().tick(1);

    const after = useGameStore.getState().galaxies.platforms[0];
    expect(after.combat.turretCount).toBe(1);
    expect(after.combat.enemies[0].hp.toNumber()).toBe(hpBefore.toNumber());
  });

  it('строящаяся турель платформы в бою не участвует', () => {
    const platform = makePlatform();

    patchPlatform(platform.id, (p) => ({
      grid: {
        ...p.grid,
        tiles: { '0,0': 'solar_panel_mk1', '1,1': 'defense_turret_mk1' },
        tileJobs: {
          '1,1': { kind: 'build', buildingId: 'defense_turret_mk1', startedAt: Date.now(), duration: 60_000 },
        },
      },
      combat: { ...p.combat, enemies: [createPlatformEnemy('pirate_raider', 1)] },
    }));
    const hpBefore = useGameStore.getState().galaxies.platforms[0].combat.enemies[0].hp;

    useGameStore.getState().tick(1);

    const after = useGameStore.getState().galaxies.platforms[0];
    expect(after.combat.turretCount).toBe(0);
    expect(after.combat.enemies[0].hp.toNumber()).toBe(hpBefore.toNumber());
  });
});

describe('тревога о платформе — только когда она гибнет (bigplan 73)', () => {
  const arrive = (tiles: Record<string, string>, hp: number) => {
    const platform = makePlatform();
    patchPlatform(platform.id, (p) => ({
      ...platformGrid(p, tiles),
      hp: D(hp), maxHp: D(hp), armor: D(0), shieldHp: D(0),
      combat: { ...p.combat, enemies: [], nextWaveAt: Date.now() - 1 },
    }));
    useGameStore.getState().tick(0.1);
    const s = useGameStore.getState();
    expect(s.galaxies.platforms[0].combat.enemies.length).toBeGreaterThan(0);
    return s.galaxies.notifications.filter((n) => n.platformId === platform.id && n.type === 'attack');
  };

  it('турели успевают — тревоги нет; стрелять нечем — есть, со сроком', () => {
    const guns = Object.fromEntries([
      ...Array.from({ length: 8 }, (_, i) => [`${i},0`, 'solar_panel_mk1']),
      ...Array.from({ length: 8 }, (_, i) => [`${i},2`, 'defense_turret_mk1']),
    ]);
    expect(arrive(guns, 1e6)).toEqual([]);
    useGameStore.getState().resetGame();
    const [alarm] = arrive({}, 500);
    expect(alarm.message).toMatch(/«Тестовая»\. До разрушения около \d+ с\. Стрелять нечем/);
    expect(alarm.section).toBe('platforms');
  });
});

describe('платформа: гибель и ремонт (bigplan 71)', () => {
  it('погибшая платформа остаётся записью, а не только плашкой на пять секунд', () => {
    const platform = makePlatform();
    patchPlatform(platform.id, (p) => ({
      hp: D(1),
      armor: D(0),
      shieldHp: D(0),
      combat: { ...p.combat, enemies: [{ ...createPlatformEnemy('pirate_raider', 1), dps: D(1000) }] },
    }));
    useGameStore.getState().tick(1);

    const s = useGameStore.getState();
    expect(s.galaxies.platforms).toHaveLength(0);
    expect(s.galaxies.lostPlatforms).toMatchObject([{ id: platform.id, name: 'Тестовая', turrets: 0 }]);
    // Журнал «События» и уведомление, которое ведёт в раздел платформ.
    expect(s.randomEvents.eventHistory[0]).toMatchObject({ type: 'platform_lost', details: expect.stringMatching(/^Враги уничтожили «.+»/) });
    expect(s.randomEvents.eventHistory[0].title).toContain('Тестовая');
    const notice = s.galaxies.notifications.find((n) => n.message.includes('Тестовая'));
    expect(notice).toMatchObject({ section: 'platforms' });
    expect(notice?.message).toContain('Турелей на ней не было');

    useGameStore.getState().dismissLostPlatforms();
    expect(useGameStore.getState().galaxies.lostPlatforms).toEqual([]);
  });

  it('ремонт списывает ровно ту сумму, что показана на кнопке', () => {
    const platform = makePlatform();
    patchPlatform(platform.id, () => ({ hp: D(58), armor: D(150) }));
    const damaged = useGameStore.getState().galaxies.platforms[0];
    const price = platformRepairCost(damaged, 'all');
    const before = useGameStore.getState().currency.credits;

    useGameStore.getState().repairPlatform(platform.id, 'all');

    const s = useGameStore.getState();
    expect(price.toNumber()).toBe(942 * 10 + 50 * 5);
    expect(before.sub(s.currency.credits).toNumber()).toBe(price.toNumber());
    expect(s.galaxies.platforms[0].hp.toNumber()).toBe(1000);
  });
});

describe('караван: топливо и списание', () => {
  it('КАРТА БЕЗ НЕФТИ: одного купленного резерва достаточно, чтобы отправить караван', () => {
    const platform = makePlatform();

    // Ни жидкого топлива, ни бензина — ровно ситуация «Бесплодной Луны».
    expect(baseBuffer('liquid_fuel').toNumber()).toBe(0);
    expect(baseBuffer('gasoline').toNumber()).toBe(0);

    useGameStore.getState().buyFuel(100);
    useGameStore.setState((s) => ({
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ore: '100' } } },
    }));
    const reserveBefore = useGameStore.getState().galaxies.fuelReserve;

    useGameStore.getState().sendCaravan('main_base', platform.id, { ore: D(50) });

    const state = useGameStore.getState();
    expect(state.intergalacticLogistics.caravans).toHaveLength(1);
    // Топливо ушло из резерва, а не из несуществующего жидкого топлива.
    expect(state.galaxies.fuelReserve.lt(reserveBefore)).toBe(true);
    expect(baseBuffer('liquid_fuel').toNumber()).toBe(0);
  });

  it('груз списывается ИЗ БУФЕРА базы, иначе перезагрузка его вернёт', () => {
    const platform = makePlatform();
    useGameStore.getState().buyFuel(100);
    useGameStore.setState((s) => ({
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ore: '100' } } },
    }));

    useGameStore.getState().sendCaravan('main_base', platform.id, { ore: D(40) });

    expect(baseBuffer('ore').toNumber()).toBe(60);
    expect(useGameStore.getState().resources.ore.amount.toNumber()).toBe(60);
    // Из этой записи форма складывает «Повторить» (bigplan 73).
    expect(useGameStore.getState().intergalacticLogistics.lastTrip).toMatchObject({ fromId: 'main_base', toId: platform.id, cargo: { ore: D(40) } });
  });

  it('без топлива вообще караван не уезжает и ничего не списывает', () => {
    const platform = makePlatform();
    useGameStore.setState((s) => ({
      galaxies: { ...s.galaxies, fuelReserve: D(0) },
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ore: '100' } } },
    }));

    useGameStore.getState().sendCaravan('main_base', platform.id, { ore: D(100) });

    expect(useGameStore.getState().intergalacticLogistics.caravans).toHaveLength(0);
    expect(baseBuffer('ore').toNumber()).toBe(100);
  });
});

/*
 * Авто-транспортировка возила на базу всё подряд: сталь и бензин, которые караван привёз заводу
 * платформы, уезжали обратно через три секунды, а топливо горело и у пустой платформы (bigplan 71, А9).
 */
describe('авто-транспортировка в живом сторе', () => {
  const put = (id: string, amounts: Partial<Record<ResourceType, number>>) =>
    patchPlatform(id, (p) => ({
      resources: Object.fromEntries(
        Object.entries(p.resources).map(([r, res]) => [r, { ...res, amount: D(amounts[r as ResourceType] ?? 0) }]),
      ) as SpacePlatform['resources'],
      combat: { ...p.combat, nextWaveAt: 9e15 },
    }));
  const onPlatform = (res: ResourceType) =>
    useGameStore.getState().galaxies.platforms[0].resources[res].amount.toNumber();
  const spin = (seconds: number) => {
    for (let i = 0; i < seconds * 5; i++) useGameStore.getState().tick(0.2);
  };
  const reserve = () => useGameStore.getState().galaxies.fuelReserve.toNumber();
  beforeEach(() => useGameStore.setState((s) => ({ galaxies: { ...s.galaxies, autoTransportEnabled: true, fuelReserve: D(100) } })));

  it('сырьё завода остаётся на платформе, топливо без груза не тратится', () => {
    const platform = makePlatform();
    // Без энергии плавильня стоит: сырьё не тронет никто, кроме авто-транспорта.
    patchPlatform(platform.id, (p) => platformGrid(p, { '3,3': 'steel_smelter_mk1' }));
    put(platform.id, { ore: 100, carbon: 100, copper: 50 });
    spin(10);
    expect(onPlatform('ore')).toBe(100);
    expect(onPlatform('carbon')).toBe(100);
    expect(onPlatform('copper')).toBe(50);
    expect(reserve()).toBe(100);
  });

  it('добытое платформой уезжает на базу за топливо', () => {
    const platform = makePlatform();
    patchPlatform(platform.id, (p) => platformGrid(p, { '1,1': 'miner_mk1' }));
    put(platform.id, { ore: 100 });
    const before = baseBuffer('ore').toNumber();
    spin(5);
    expect(onPlatform('ore')).toBeLessThan(65);
    expect(baseBuffer('ore').toNumber() - before).toBeCloseTo(100 - onPlatform('ore'), 6);
    expect(reserve()).toBeCloseTo(99.5, 6);
  });

  it('привезённый бензин доезжает до склада, даже если рейс оплачен бензином с базы', () => {
    const platform = makePlatform();
    patchPlatform(platform.id, (p) => platformGrid(p, { '1,1': 'oil_refinery_mk1' }));
    put(platform.id, { gasoline: 100 });
    useGameStore.setState((s) => ({
      galaxies: { ...s.galaxies, fuelReserve: D(0) },
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, gasoline: '10' } } },
    }));
    useGameStore.getState().tick(0.2);
    expect(onPlatform('gasoline')).toBeCloseTo(98, 6);
    expect(baseBuffer('gasoline').toNumber()).toBeCloseTo(10 + 2 - 0.02, 6);
  });

  it('обратным рейсом едет топливо станции — со склада базы и только по галочке (bigplan 77)', () => {
    const platform = makePlatform();
    patchPlatform(platform.id, (p) => platformGrid(p, { '1,1': 'fuel_power_plant_mk1' }));
    put(platform.id, {});
    useGameStore.setState((s) => ({
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, gasoline: '200' } } },
    }));
    spin(5);
    expect(onPlatform('gasoline')).toBe(0);
    expect(baseBuffer('gasoline').toNumber()).toBe(200);

    useGameStore.getState().toggleAutoFuel();
    spin(5);
    const gone = 200 - baseBuffer('gasoline').toNumber();
    expect(gone).toBeGreaterThan(10);
    // Часть привезённого станция уже сожгла, но ничего не взялось из воздуха.
    expect(onPlatform('gasoline')).toBeLessThanOrEqual(gone);
    expect(onPlatform('gasoline')).toBeGreaterThan(gone - 0.5 * 5 - 0.01);
    expect(useGameStore.getState().resources.gasoline.amount.toNumber()).toBeCloseTo(200 - gone, 6);
  });
});
