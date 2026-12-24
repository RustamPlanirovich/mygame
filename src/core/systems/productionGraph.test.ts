/**
 * Граф производства с поля (вкладка «Цепочки», пункт 5 от Rustam).
 *
 * Прежний граф брал «потребление» как 1% цены постройки зданий каталога и показывал
 * «Энергия 40%, дефицит» при полном накопителе. Поэтому здесь проверяется не форма, а
 * числа: что ставки идут с клеток поля, умножаются на уровень, не учитывают выключенные
 * клетки, а узел энергии совпадает с верхней строкой вместе с арендой подпрограмм.
 */

import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import type { Building } from '../gameTypes';
import {
  applyLiveData,
  buildFieldGraph,
  FLOW_KEY_DEMON_RENT,
  FLOW_KEY_ENERGY_BONUS,
  FLOW_KEY_ENERGY_COMBAT,
  FLOW_KEY_ENERGY_OTHER,
  isOverflowing,
  starvedText,
  stockRunwaySeconds,
  type FieldInput,
  type LiveInput,
  type LiveResource,
} from './productionGraph';
import { energyByBuilding } from './energyBalance';

function building(id: string, name: string, extra: Partial<Building> = {}): Building {
  return { id, name, description: '', baseCost: {}, costFactor: 1.15, production: {}, count: 1, ...extra } as Building;
}

/*
 * Паспорта как в каталоге, включая baseCost: именно цена постройки раньше превращалась в
 * «потребление», и тест должен видеть, что она больше ни на что не влияет.
 */
const GENERATOR = building('generator', 'Генератор', {
  baseCost: { energy: D(10) },
  production: { energy: D(5) },
});
const MINER = building('miner_mk1', 'Авто-Майнер v1', {
  baseCost: { energy: D(100) },
  production: { ore: D(0.6) },
  energyConsumption: D(1.8),
});
const SMELTER = building('steel_smelter_mk1', 'Плавильня: Сталь', {
  baseCost: { energy: D(400), ore: D(120), carbon: D(60) },
  consumption: { energy: D(1.2), ore: D(0.8), carbon: D(0.4) },
  production: { steel: D(0.4) },
});

/** Генератор, две шахты на рудной жиле и плавильня. */
function smallField(over: Partial<FieldInput> = {}): FieldInput {
  return {
    tiles: {
      '0,0': 'generator',
      '1,0': 'miner_mk1',
      '2,0': 'miner_mk1',
      '3,0': 'steel_smelter_mk1',
    },
    buildings: [GENERATOR, MINER, SMELTER],
    deposits: { '1,0': 'ore', '2,0': 'ore' },
    ...over,
  };
}

const num = (d: { toNumber(): number }) => d.toNumber();

function res(amount: number, max: number, production: number): LiveResource {
  return { amount: D(amount), max: D(max), production: D(production) };
}

const FLOWS = { '0,0': 5, '1,0': -1.8, '2,0': -1.8, '3,0': -1.2 };

function live(over: Partial<LiveInput> = {}): LiveInput {
  return {
    resources: {},
    energyProduction: D(0),
    energyConsumption: D(0),
    energyDemonRent: D(0),
    energyOther: D(0),
    // Вклад клеток, каким его посчитал тик: генератор, две шахты и плавильня из smallField.
    energyRows: energyByBuilding(smallField().tiles, FLOWS, smallField().buildings),
    ...over,
  };
}

describe('buildFieldGraph: ставки с клеток поля', () => {
  it('шахта + плавильня + генератор: производство и потребление по паспорту зданий на поле', () => {
    const g = buildFieldGraph(smallField());

    const ore = g.get('ore')!;
    expect(num(ore.production)).toBeCloseTo(1.2); // 2 шахты × 0.6
    expect(num(ore.consumption)).toBeCloseTo(0.8); // плавильня, а НЕ 1% от цены постройки
    expect(ore.producers).toEqual([
      expect.objectContaining({ key: 'miner_mk1', label: 'Авто-Майнер v1', tiles: 2 }),
    ]);
    expect(ore.consumers).toEqual([
      expect.objectContaining({ key: 'steel_smelter_mk1', label: 'Плавильня: Сталь', tiles: 1 }),
    ]);
    expect(ore.efficiency).toBe(1);

    const steel = g.get('steel')!;
    expect(num(steel.production)).toBeCloseTo(0.4);
    expect(steel.consumers).toHaveLength(0);

    // Углерод никто не добывает — потребность не закрыта вовсе.
    const carbon = g.get('carbon')!;
    expect(num(carbon.production)).toBe(0);
    expect(num(carbon.consumption)).toBeCloseTo(0.4);
    expect(carbon.efficiency).toBe(0);
  });

  it('здание каталога без клеток на поле ни на что не влияет', () => {
    const g = buildFieldGraph(smallField({ tiles: { '0,0': 'generator' } }));
    expect(g.has('ore')).toBe(false);
    expect(g.has('steel')).toBe(false);
    expect(g.has('energy')).toBe(false);
  });

  it('уровень клетки умножает и выпуск, и расход', () => {
    const g = buildFieldGraph(smallField({ tileLevels: { '1,0': 3, '3,0': 2 } }));
    expect(num(g.get('ore')!.production)).toBeCloseTo(0.6 * 3 + 0.6);
    expect(num(g.get('ore')!.consumption)).toBeCloseTo(0.8 * 2);
    expect(num(g.get('steel')!.production)).toBeCloseTo(0.4 * 2);
  });

  it('выключенная клетка не производит и не потребляет', () => {
    const g = buildFieldGraph(smallField({ tileDisabled: { '1,0': true, '3,0': true } }));
    const ore = g.get('ore')!;
    expect(num(ore.production)).toBeCloseTo(0.6);
    expect(ore.producers[0].tiles).toBe(1);
    expect(num(ore.consumption)).toBe(0);
    expect(g.has('steel')).toBe(false);
  });

  it('устаревший tileSettings.enabled = false и стройка тоже останавливают клетку', () => {
    const g = buildFieldGraph(
      smallField({
        tileSettings: { '1,0': { enabled: false } },
        tileJobs: { '2,0': { kind: 'build', buildingId: 'miner_mk1', startedAt: 0, duration: 1000 } as never },
      }),
    );
    expect(g.get('ore')!.producers).toHaveLength(0);
    expect(num(g.get('ore')!.production)).toBe(0);
  });

  it('режим клетки меняет ставки: экономия режет и выпуск, и расход', () => {
    const g = buildFieldGraph(smallField({ tileSettings: { '3,0': { mode: 'economy' } } }));
    expect(num(g.get('ore')!.consumption)).toBeCloseTo(0.8 * 0.5);
    expect(num(g.get('steel')!.production)).toBeCloseTo(0.4 * 0.7);
  });

  it('множитель близости здания умножает выпуск', () => {
    const boosted = { ...MINER, proximityMultiplier: 1.5 };
    const g = buildFieldGraph(smallField({ buildings: [GENERATOR, boosted, SMELTER] }));
    expect(num(g.get('ore')!.production)).toBeCloseTo(1.2 * 1.5);
  });

  it('шахта на выработанной жиле — руина: не добывает (withRuinedTiles в тике)', () => {
    const g = buildFieldGraph(smallField({ exhaustedTiles: new Set(['1,0']) }));
    expect(num(g.get('ore')!.production)).toBeCloseTo(0.6);
  });

  it('шахта не на своей жиле не добывает', () => {
    const g = buildFieldGraph(smallField({ deposits: { '1,0': 'ore', '2,0': 'ice' } }));
    expect(num(g.get('ore')!.production)).toBeCloseTo(0.6);
  });

  it('здание вне энергосети в ставки не входит и показывается отдельно', () => {
    const gen = { ...GENERATOR, powerGridRadius: 1 };
    const g = buildFieldGraph(
      smallField({
        buildings: [gen, MINER, SMELTER],
        tiles: { '0,0': 'generator', '1,0': 'miner_mk1', '6,0': 'miner_mk1', '7,0': 'steel_smelter_mk1' },
        deposits: { '1,0': 'ore', '6,0': 'ore' },
        width: 10,
        height: 10,
      }),
    );
    const ore = g.get('ore')!;
    expect(num(ore.production)).toBeCloseTo(0.6);
    expect(num(ore.consumption)).toBe(0);
    expect(ore.unpowered).toEqual([
      { key: 'miner_mk1', label: 'Авто-Майнер v1', tiles: 1 },
      { key: 'steel_smelter_mk1', label: 'Плавильня: Сталь', tiles: 1 },
    ]);
  });
});

describe('applyLiveData: сверка с тиком', () => {
  it('узел энергии совпадает с верхней строкой, аренда подпрограмм — отдельный потребитель', () => {
    const g = applyLiveData(
      buildFieldGraph(smallField()),
      live({ energyProduction: D(5), energyConsumption: D(4.8), energyDemonRent: D(2) }),
    );
    const energy = g.get('energy')!;
    expect(num(energy.production)).toBeCloseTo(5);
    expect(num(energy.consumption)).toBeCloseTo(4.8 + 2);
    expect(num(energy.balance)).toBeCloseTo(5 - 6.8);

    const rent = energy.consumers.find((c) => c.key === FLOW_KEY_DEMON_RENT)!;
    expect(rent.label).toBe('Подпрограммы');
    expect(num(rent.rate)).toBeCloseTo(2);
    expect(rent.tiles).toBe(0);
  });

  it('без аренды строки «Подпрограммы» нет', () => {
    const g = applyLiveData(buildFieldGraph(smallField()), live({ energyProduction: D(5), energyConsumption: D(4.8) }));
    expect(g.get('energy')!.consumers.some((c) => c.key === FLOW_KEY_DEMON_RENT)).toBe(false);
  });

  it('строки зданий — вклад их клеток из тика, а не пересчёт по паспорту', () => {
    // Вторая шахта стоит (вклада нет), первая в режиме экономии: паспорт дал бы 3.6.
    const rows = energyByBuilding(smallField().tiles, { '0,0': 5, '1,0': -0.9, '3,0': -1.2 }, smallField().buildings);
    const g = applyLiveData(
      buildFieldGraph(smallField()),
      live({ energyProduction: D(5), energyConsumption: D(2.1), energyRows: rows }),
    );
    const energy = g.get('energy')!;
    expect(energy.consumers.map((c) => [c.label, c.tiles, num(c.rate)])).toEqual([
      ['Плавильня: Сталь', 1, 1.2],
      ['Авто-Майнер v1', 1, 0.9],
    ]);
    expect(num(energy.consumption)).toBeCloseTo(2.1);
    // Генератор стоит 10 энергии, но ничего не потребляет.
    expect(energy.consumers.some((c) => c.key === 'generator')).toBe(false);
  });

  it('бой и сдельные траты подпрограмм — свои строки, итог сходится с балансом шапки', () => {
    const g = applyLiveData(
      buildFieldGraph(smallField()),
      live({ energyProduction: D(5), energyConsumption: D(4.8 + 6), energyOther: D(1.5) }),
    );
    const energy = g.get('energy')!;
    expect(num(energy.consumers.find((c) => c.key === FLOW_KEY_ENERGY_COMBAT)!.rate)).toBeCloseTo(6);
    expect(num(energy.consumers.find((c) => c.key === FLOW_KEY_ENERGY_OTHER)!.rate)).toBeCloseTo(1.5);
    expect(num(energy.balance)).toBeCloseTo(5 - 10.8 - 1.5);

    // Экспорт за энергию приносит больше трат — это источник.
    const plus = applyLiveData(
      buildFieldGraph(smallField()),
      live({ energyProduction: D(5), energyConsumption: D(4.8), energyOther: D(-2) }),
    ).get('energy')!;
    expect(num(plus.producers.find((c) => c.key === FLOW_KEY_ENERGY_OTHER)!.rate)).toBeCloseTo(2);
    expect(num(plus.balance)).toBeCloseTo(5 - 4.8 + 2);
  });

  it('выработка сверх зданий поля — отдельной строкой, а не приписана генераторам', () => {
    const g = applyLiveData(buildFieldGraph(smallField()), live({ energyProduction: D(105), energyConsumption: D(4.8) }));
    const energy = g.get('energy')!;
    expect(num(energy.production)).toBeCloseTo(105);
    expect(num(energy.producers.find((p) => p.key === 'generator')!.rate)).toBeCloseTo(5);
    expect(num(energy.producers.find((p) => p.key === FLOW_KEY_ENERGY_BONUS)!.rate)).toBeCloseTo(100);
  });

  it('исходная жалоба: полный накопитель и профицит — ни дефицита, ни «40%»', () => {
    const g = applyLiveData(
      buildFieldGraph(smallField()),
      live({
        resources: { energy: res(1000, 1000, 0) },
        energyProduction: D(8),
        energyConsumption: D(4.8),
        energyDemonRent: D(1),
      }),
    );
    const energy = g.get('energy')!;
    expect(energy.efficiency).toBe(1);
    expect(energy.balance.gt(0)).toBe(true);
    expect(energy.stock).toEqual({ amount: D(1000), max: D(1000), actual: D(0) });
    expect(isOverflowing(energy)).toBe(true);
  });

  it('склад подмешивается к каждому узлу, входной граф не меняется', () => {
    const field = buildFieldGraph(smallField());
    const g = applyLiveData(field, live({ resources: { ore: res(10, 500, -0.3) } }));
    expect(num(g.get('ore')!.stock!.actual)).toBeCloseTo(-0.3);
    expect(field.get('ore')!.stock).toBeNull();
  });
});

/*
 * bigplan 71: бензин полон — нефтезавод встаёт целиком (в тике `outputsBlocked`), а «Цепочки» обещали
 * пластик по паспорту, пока его склад стоял на месте.
 */
describe('полный побочный продукт останавливает всё здание', () => {
  const REFINERY = building('refinery', 'Нефтезавод', {
    production: { gasoline: D(0.4), plastic: D(0.2) },
    consumption: { oil: D(1) },
  });
  const CAR = building('car', 'Потребитель бензина', { consumption: { gasoline: D(0.1) }, production: { steel: D(1) } });
  const at = (gasoline: number, tiles: Record<string, string> = { '0,0': 'refinery' }) =>
    applyLiveData(buildFieldGraph({ tiles, buildings: [REFINERY, CAR] }), {
      resources: {
        gasoline: { amount: D(gasoline), max: D(500), production: D(0) },
        plastic: { amount: D(10), max: D(500), production: D(0) },
      },
      energyProduction: D(0), energyConsumption: D(0), energyDemonRent: D(0), energyOther: D(0), energyRows: [],
    });

  it('бензин некуда девать — пластика нет, и сказано из-за чего', () => {
    const plastic = at(500).get('plastic')!;
    expect(plastic.production.toNumber()).toBe(0);
    expect(plastic.held).toEqual([{ key: 'refinery', label: 'Нефтезавод', tiles: 1, by: 'gasoline', share: 0 }]);
    expect(at(500).get('gasoline')!.held).toBeUndefined();
  });

  it('пусто сырьё — выпуска нет, причина названа, а мощность и нужда видны (bigplan 73)', () => {
    const dry = (oil: number) => applyLiveData(buildFieldGraph({ tiles: { '0,0': 'refinery' }, buildings: [REFINERY] }), {
      resources: { oil: { amount: D(oil), max: D(500), production: D(0) }, plastic: { amount: D(10), max: D(500), production: D(0) } },
      energyProduction: D(0), energyConsumption: D(0), energyDemonRent: D(0), energyOther: D(0), energyRows: [],
    });
    const plastic = dry(0).get('plastic')!;
    expect(plastic.production.toNumber()).toBe(0);
    expect(plastic.capacity.toNumber()).toBe(0.2);
    expect(plastic.efficiency).toBe(0);
    expect(starvedText(plastic)).toBe('«Нефтезавод» простаивает: нет «Нефть»');
    // Сколько сырья нужно, чтобы завод пошёл, — видно по-прежнему.
    expect(dry(0).get('oil')!.consumption.toNumber()).toBe(1);
    expect(dry(50).get('plastic')).toMatchObject({ efficiency: 1 });
    expect(starvedText(dry(50).get('plastic')!)).toBeNull();
  });

  it('место есть — ставка по паспорту', () => {
    expect(at(100).get('plastic')!.production.toNumber()).toBe(0.2);
    expect(at(100).get('plastic')!.held).toBeUndefined();
  });

  it('бензин понемногу тратят — завод работает ровно на эту долю', () => {
    const plastic = at(500, { '0,0': 'refinery', '1,0': 'car' }).get('plastic')!;
    expect(plastic.production.toNumber()).toBeCloseTo(0.05, 9);
  });
});

describe('подсказки по складу', () => {
  const node = (amount: number, max: number, actual: number, production: number, consumption: number) => {
    const g = applyLiveData(buildFieldGraph(smallField()), live({ resources: { ore: res(amount, max, actual) } }));
    const n = g.get('ore')!;
    return { ...n, production: D(production), consumption: D(consumption), balance: D(production - consumption) };
  };

  it('«склад полон» — только при заполнении от 99% и положительном балансе', () => {
    expect(isOverflowing(node(1000, 1000, 0, 2, 1))).toBe(true);
    expect(isOverflowing(node(990, 1000, 0, 2, 1))).toBe(true);
    expect(isOverflowing(node(980, 1000, 0, 2, 1))).toBe(false);
    expect(isOverflowing(node(1000, 1000, 0, 1, 2))).toBe(false);
  });

  it('запаса хватит на N секунд — по факту убывания, а не по расчёту', () => {
    expect(stockRunwaySeconds(node(100, 1000, -2, 1, 5))).toBeCloseTo(50);
    // Расчёт даёт минус, а склад не тает — потребители простаивают, «хватит на» не бывает.
    expect(stockRunwaySeconds(node(100, 1000, 0, 1, 5))).toBeNull();
    expect(stockRunwaySeconds(node(100, 1000, 0.5, 1, 5))).toBeNull();
    expect(stockRunwaySeconds(node(0, 1000, -2, 1, 5))).toBeNull();
  });
});
