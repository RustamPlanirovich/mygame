/**
 * Производство на платформе (bigplan.md, пункт 45).
 *
 * Проверяется ровно то, чего раньше не было вообще: платформа не выдаёт продукцию без
 * входного сырья и без энергии, а причина простоя называется. Плюс регресс на «апгрейд
 * клетки должен что-то менять» — до этого уровень не читался нигде.
 */

import { describe, expect, it } from 'vitest';
import { computePlatformTick, type PlatformTickInput } from './platformProduction';
import { D } from '../math/format';
import type { Building, ResourceState, ResourceType } from '../gameTypes';

function building(id: string, extra: Partial<Building> = {}): Building {
  return { id, name: id, description: '', baseCost: {}, costFactor: 1, production: {}, count: 1, ...extra } as Building;
}

/** Генератор, шахта на жиле, завод с входом — минимальный набор для всех веток. */
const GENERATOR = building('gen', { production: { energy: D(10) } });
const MINER = building('miner_mk1', { production: { ore: D(1) }, energyConsumption: D(2) });
const FACTORY = building('steel_smelter', {
  production: { steel: D(1) },
  consumption: { ore: D(2) },
  energyConsumption: D(1),
});

const CATALOG = new Map<string, Building>([
  [GENERATOR.id, GENERATOR],
  [MINER.id, MINER],
  [FACTORY.id, FACTORY],
]);

function resources(over: Partial<Record<ResourceType, number>> = {}): Record<ResourceType, ResourceState> {
  const keys: ResourceType[] = ['energy', 'ore', 'steel'];
  const out = {} as Record<ResourceType, ResourceState>;
  for (const key of keys) {
    out[key] = { amount: D(over[key] ?? 0), max: D(1000), production: D(0) };
  }
  return out;
}

function input(over: Partial<PlatformTickInput> = {}): PlatformTickInput {
  return {
    tiles: {},
    buildingsById: CATALOG,
    resources: resources(),
    dt: 1,
    miningBonus: 1,
    underAttack: false,
    ...over,
  };
}

describe('производство платформы', () => {
  it('пустая сетка ничего не меняет', () => {
    const before = resources({ ore: 5 });
    const result = computePlatformTick(input({ resources: before }));
    expect(result.resources).toBe(before);
    expect(result.status.working).toBe(0);
  });

  it('без энергии добытчик не производит и причина названа', () => {
    const result = computePlatformTick(
      input({
        tiles: { '1,1': MINER.id },
        deposits: { '1,1': 'ore' },
      }),
    );

    expect(result.resources.ore.amount.toNumber()).toBe(0);
    expect(result.status.noPower).toBe(1);
    expect(result.status.tileStates['1,1']).toBe('no_power');
  });

  it('с генератором добытчик работает', () => {
    const result = computePlatformTick(
      input({
        tiles: { '0,0': GENERATOR.id, '1,1': MINER.id },
        deposits: { '1,1': 'ore' },
      }),
    );

    expect(result.resources.ore.amount.toNumber()).toBeCloseTo(1);
    // Генератор тоже «работает»: он производит энергию. Простаивающих нет ни одного.
    expect(result.status.working).toBe(2);
    // Приход энергии минус расход добытчика: 10 − 2.
    expect(result.resources.energy.amount.toNumber()).toBeCloseTo(8);
  });

  it('добытчик не на своей жиле не работает', () => {
    const result = computePlatformTick(
      input({
        tiles: { '0,0': GENERATOR.id, '1,1': MINER.id },
        deposits: {},
      }),
    );

    expect(result.resources.ore.amount.toNumber()).toBe(0);
    expect(result.status.noDeposit).toBe(1);
  });

  it('ЗАВОД БЕЗ ВХОДНОГО СЫРЬЯ НИЧЕГО НЕ ДЕЛАЕТ — главный сломанный случай', () => {
    const result = computePlatformTick(
      input({
        tiles: { '0,0': GENERATOR.id, '2,2': FACTORY.id },
        resources: resources({ ore: 0 }),
      }),
    );

    expect(result.resources.steel.amount.toNumber()).toBe(0);
    expect(result.status.noInput).toBe(1);
    expect(result.status.missingInputs).toContain('ore');
  });

  it('завод с сырьём производит и тратит вход', () => {
    const result = computePlatformTick(
      input({
        tiles: { '0,0': GENERATOR.id, '2,2': FACTORY.id },
        resources: resources({ ore: 10 }),
      }),
    );

    expect(result.resources.steel.amount.toNumber()).toBeCloseTo(1);
    expect(result.resources.ore.amount.toNumber()).toBeCloseTo(8);
    expect(result.status.working).toBe(2);
  });

  it('сырья хватает на половину шага — выпуск ровно половинный', () => {
    const result = computePlatformTick(
      input({
        tiles: { '0,0': GENERATOR.id, '2,2': FACTORY.id },
        resources: resources({ ore: 1 }),
      }),
    );

    expect(result.resources.steel.amount.toNumber()).toBeCloseTo(0.5);
    expect(result.resources.ore.amount.toNumber()).toBeCloseTo(0);
  });

  it('уровень клетки увеличивает выпуск: за апгрейд теперь есть что показать', () => {
    const result = computePlatformTick(
      input({
        tiles: { '0,0': GENERATOR.id, '1,1': MINER.id },
        deposits: { '1,1': 'ore' },
        tileLevels: { '1,1': 3 },
      }),
    );

    expect(result.resources.ore.amount.toNumber()).toBeCloseTo(3);
  });

  it('апгрейд «Добыча» и бонус галактики умножаются', () => {
    const result = computePlatformTick(
      input({
        tiles: { '0,0': GENERATOR.id, '1,1': MINER.id },
        deposits: { '1,1': 'ore' },
        miningBonus: 1.5,
        galaxyBonuses: { ore: 2 },
      }),
    );

    expect(result.resources.ore.amount.toNumber()).toBeCloseTo(3);
  });

  it('бонус галактики на энергию поднимает выработку станций платформы (аудит 12.2026, п. 170)', () => {
    const tiles = { '0,0': GENERATOR.id };
    const plain = computePlatformTick(input({ tiles }));
    const nebula = computePlatformTick(input({ tiles, galaxyBonuses: { energy: 2.5 } }));

    expect(plain.status.energyProduction).toBe(10);
    expect(nebula.status.energyProduction).toBe(25);
    expect(nebula.resources.energy.amount.toNumber()).toBe(25);
  });

  it('строящееся здание не производит и не ест энергию', () => {
    const result = computePlatformTick(
      input({
        tiles: { '0,0': GENERATOR.id, '1,1': MINER.id },
        deposits: { '1,1': 'ore' },
        tileJobs: { '1,1': { kind: 'build' } },
      }),
    );

    expect(result.resources.ore.amount.toNumber()).toBe(0);
    expect(result.status.building).toBe(1);
    // Расхода нет вовсе: в запас ушла вся выработка генератора.
    expect(result.resources.energy.amount.toNumber()).toBeCloseTo(10);
  });

  it('полный склад отмечается отдельной причиной', () => {
    const full = resources();
    full.ore = { amount: D(1000), max: D(1000), production: D(0) };
    const result = computePlatformTick(
      input({
        tiles: { '0,0': GENERATOR.id, '1,1': MINER.id },
        deposits: { '1,1': 'ore' },
        resources: full,
      }),
    );

    expect(result.status.storageFull).toBe(1);
    expect(result.resources.ore.amount.toNumber()).toBe(1000);
  });

  it('дефицит энергии режет выпуск, но не выработку самой энергии', () => {
    // Генератор 10 ⚡/с против двадцати добытчиков по 2 ⚡/с: покрыта четверть потребности.
    const tiles: Record<string, string> = { '0,0': GENERATOR.id };
    const deposits: Record<string, 'ore'> = {};
    for (let i = 0; i < 20; i++) {
      tiles[`1,${i}`] = MINER.id;
      deposits[`1,${i}`] = 'ore';
    }

    const result = computePlatformTick(input({ tiles, deposits }));

    expect(result.status.energyEfficiency).toBeCloseTo(0.25);
    // 20 добытчиков × 1 ед./с × 0.25 эффективности.
    expect(result.resources.ore.amount.toNumber()).toBeCloseTo(5);
  });

  it('при дефиците падает и расход сырья: одно наказание, а не два (аудит 12.2026, п. 57)', () => {
    // Генератор 10 ⚡/с, двадцать заводов по 1 ⚡/с: сеть оплачивает половину.
    const tiles: Record<string, string> = { '0,0': GENERATOR.id };
    for (let i = 0; i < 20; i++) tiles[`1,${i}`] = FACTORY.id;
    const ore = 500;
    const full = computePlatformTick(input({ tiles, resources: resources({ ore, energy: 1000 }) }));
    const half = computePlatformTick(input({ tiles, resources: resources({ ore }) }));

    expect(full.status.energyEfficiency).toBe(1);
    expect(half.status.energyEfficiency).toBeCloseTo(0.5);
    const spent = (r: typeof full) => ore - r.resources.ore.amount.toNumber();
    const made = (r: typeof full) => r.resources.steel.amount.toNumber();
    expect(made(half) / made(full)).toBeCloseTo(0.5, 6);
    expect(spent(half) / spent(full)).toBeCloseTo(0.5, 6);
    // Запас энергии пуст и в минус не уходит: списано ровно выработанное.
    expect(half.resources.energy.amount.toNumber()).toBeCloseTo(0, 9);
    expect(full.resources.energy.amount.toNumber()).toBeCloseTo(1000 + 10 - 20, 6);
  });

  it('исходный склад не мутируется', () => {
    const before = resources({ ore: 10 });
    computePlatformTick(
      input({
        tiles: { '0,0': GENERATOR.id, '2,2': FACTORY.id },
        resources: before,
      }),
    );

    expect(before.ore.amount.toNumber()).toBe(10);
    expect(before.steel.amount.toNumber()).toBe(0);
  });
});

/**
 * Топливо электростанций (bigplan 73). Баланс считался до проверки входов, и бензиновая станция с
 * пустым баком давала полную мощность: платформа жила на нуле бензина, сколько угодно.
 */
describe('топливо электростанций платформы', () => {
  const PETROL = building('petrol', { production: { energy: D(40) }, consumption: { gasoline: D(0.5) } });
  const CHEMIST = building('chemist', { production: { steel: D(1) }, consumption: { gasoline: D(2) }, energyConsumption: D(1) });
  const catalog = new Map([...CATALOG, [PETROL.id, PETROL], [CHEMIST.id, CHEMIST]]);
  const tank = (gasoline: number, energy = 0, energyMax = 1000) => ({
    ...resources({ energy }),
    energy: { amount: D(energy), max: D(energyMax), production: D(0) },
    gasoline: { amount: D(gasoline), max: D(1000), production: D(0) },
  }) as Record<ResourceType, ResourceState>;
  const run = (over: Partial<PlatformTickInput>) => computePlatformTick(input({
    buildingsById: catalog,
    tiles: { '0,0': PETROL.id, '1,1': MINER.id },
    deposits: { '1,1': 'ore' },
    ...over,
  }));

  it('пустой бак — ни энергии, ни добычи, и причина названа топливом, а не «сырьём»', () => {
    const { resources: after, status } = run({ resources: tank(0) });
    expect(status.energyProduction).toBe(0);
    expect(after.energy.amount.toNumber()).toBe(0);
    expect(after.ore.amount.toNumber()).toBe(0);
    expect(status.tileStates).toEqual({ '0,0': 'no_fuel', '1,1': 'no_power' });
    expect([status.noFuel, status.noInput, status.noPower]).toEqual([1, 0, 1]);
    expect(status.fuel).toEqual([{ resource: 'gasoline', share: 0, left: 0, grace: false, fill: 0 }]);
  });

  it('топлива на половину шага — половина мощности; полный бак — полная, и видно, на сколько его хватит', () => {
    expect(run({ resources: tank(0.25) }).status.energyProduction).toBe(20);
    const full = run({ resources: tank(100) });
    expect(full.status.energyProduction).toBe(40);
    expect(full.resources.gasoline.amount.toNumber()).toBeCloseTo(99.5);
    expect(full.status.fuel[0].left).toBeCloseTo(199);
  });

  it('ставка у ресурса — разница склада, а не приход без сожжённого; выпуск целиком — отдельно (bigplan 77)', () => {
    const well = building('well', { production: { gasoline: D(1.5) } });
    const { status, resources: after } = computePlatformTick(input({
      tiles: { '0,0': PETROL.id, '0,1': PETROL.id, '5,5': well.id },
      buildingsById: new Map([[PETROL.id, PETROL], [well.id, well]]),
      resources: tank(100),
      dt: 0.2,
    }));
    expect(after.gasoline.production.toNumber()).toBeCloseTo(0.5);
    expect(status.made.gasoline).toBeCloseTo(1.5);
    // Встало всё — старая ставка не остаётся висеть.
    const idle = computePlatformTick(input({ tiles: { '1,1': MINER.id }, resources: after, dt: 0.2 }));
    expect(idle.resources.gasoline.production.toNumber()).toBe(0);
  });

  it('бак делят станции поровну, а завод берёт только то, что осталось', () => {
    const { status, resources: after } = run({
      tiles: { '3,3': CHEMIST.id, '0,0': PETROL.id, '0,1': PETROL.id },
      resources: tank(0.5),
    });
    expect(status.energyProduction).toBe(40);
    expect(status.tileStates['3,3']).toBe('no_input');
    expect(after.gasoline.amount.toNumber()).toBe(0);
  });

  it('полный накопитель топлива не жжёт сверх нужного', () => {
    // Добытчику нужно 2 ⚡ из 40: станция тратит двадцатую часть своих 0.5 в секунду.
    const { resources: after } = run({ resources: tank(100, 1000) });
    expect(after.energy.amount.toNumber()).toBeCloseTo(1000);
    expect(after.gasoline.amount.toNumber()).toBeCloseTo(100 - 0.5 * (2 / 40));
  });

  it('отсрочка держит станции без топлива, убывает только тогда и печатает не топливо, а время', () => {
    const dry = run({ resources: tank(0), fuelGrace: 60 });
    expect(dry.status.energyProduction).toBe(40);
    expect(dry.fuelGrace).toBe(59);
    expect(dry.status.fuel[0]).toMatchObject({ grace: true, left: 59 });
    expect(run({ resources: tank(100), fuelGrace: 60 }).fuelGrace).toBe(60);
    expect(run({ resources: tank(0), fuelGrace: 0 }).status.energyProduction).toBe(0);
  });

  it('за ту же минуту выработка и расход не зависят от длины шага', () => {
    const minute = (dt: number) => {
      let state = tank(20, 0, 1e6);
      let energy = 0;
      for (let t = 0; t < Math.round(60 / dt); t++) {
        const step = run({ resources: state, dt });
        state = step.resources;
        energy += step.status.energyProduction * dt;
      }
      return [energy, state.gasoline.amount.toNumber(), state.ore.amount.toNumber()];
    };
    const [fast, slow] = [minute(0.05), minute(0.2)];
    // 20 бензина — это 40 секунд полной мощности; потом станция стоит, и добыча живёт на накопленном.
    expect(fast[0]).toBeCloseTo(1600, 3);
    fast.forEach((value, i) => expect(slow[i]).toBeCloseTo(value, 3));
  });
});
