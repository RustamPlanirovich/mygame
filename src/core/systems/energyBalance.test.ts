/**
 * Энергобаланс (bigplan.md, пункт 22).
 *
 * Главное здесь — `efficiency`: множитель, на который дальше умножается выпуск КАЖДОГО
 * здания. Ошибка в нём ничего не роняет и нигде не логируется, она просто делает базу
 * медленнее на несколько процентов — поэтому каждая ветка дефицита проверяется отдельно.
 */

import { describe, expect, it } from 'vitest';
import {
  beginEnergyStep,
  computeEnergyBalance,
  createEnergyMeter,
  noteTileWork,
  drainEnergy,
  noteRent,
  settleEnergy,
  withUnpoweredTiles,
  workOfTile,
  type EnergyBalanceInput,
} from './energyBalance';
import { BUILDING_MODES } from '../gameTypes.buildings';
import { D } from '../math/format';
import type { Building } from '../gameTypes';

function building(id: string, extra: Partial<Building> = {}): Building {
  return { id, name: id, description: '', baseCost: {}, count: 1, ...extra } as unknown as Building;
}

const GENERATOR = building('gen', { production: { energy: D(10) } });
const CONSUMER = building('mine', { energyConsumption: D(4) });

function input(over: Partial<EnergyBalanceInput> = {}): EnergyBalanceInput {
  return {
    buildings: [],
    tilesByBuildingId: new Map(),
    tileDisabled: {},
    tileLevels: {},
    tileEvolutionLevels: {},
    autoStoppedBuildingIds: null,
    buildingTypeMultipliers: {},
    waveActive: false,
    repeatableEnergyEfficiency: 1,
    policyEnergyConsumption: 1,
    policyEnergyProduction: 1,
    specialConsumption: 1,
    energyDeficitRelief: 0,
    storedEnergy: D(0),
    dtFacilities: 1,
    ...over,
  };
}

const oneOfEach = () =>
  input({
    buildings: [GENERATOR, CONSUMER],
    tilesByBuildingId: new Map([
      ['gen', ['0,0']],
      ['mine', ['1,0']],
    ]),
  });

describe('суммирование', () => {
  it('считает выработку и расход по размещённым клеткам', () => {
    const r = computeEnergyBalance(oneOfEach());
    expect(r.production.toString()).toBe('10');
    expect(r.consumption.toString()).toBe('4');
    expect(r.efficiency).toBe(1);
  });

  it('здание из каталога без клеток на карте не влияет ни на что', () => {
    const r = computeEnergyBalance(input({ buildings: [GENERATOR, CONSUMER] }));
    expect(r.production.toString()).toBe('0');
    expect(r.consumption.toString()).toBe('0');
  });

  it('уровень здания умножает и выработку, и расход', () => {
    const r = computeEnergyBalance(
      input({
        buildings: [GENERATOR, CONSUMER],
        tilesByBuildingId: new Map([
          ['gen', ['0,0']],
          ['mine', ['1,0']],
        ]),
        tileLevels: { '0,0': 3, '1,0': 2 },
      }),
    );
    expect(r.production.toString()).toBe('30');
    expect(r.consumption.toString()).toBe('8');
  });

  it('отключённая клетка не считается', () => {
    const r = computeEnergyBalance({ ...oneOfEach(), tileDisabled: { '0,0': true } });
    expect(r.production.toString()).toBe('0');
    expect(r.consumption.toString()).toBe('4');
  });

  it('клетка, выключенная из панели настроек, не считается', () => {
    /*
     * Флаг остановки ОДИН — tileDisabled (bigplan 42). Раньше панель настроек писала своё
     * `tileSettings.enabled`, и энергобаланс читал оба; кнопка «ОТКЛЮЧИТЬ» в инспекторе при
     * этом писала только tileDisabled, поэтому источники расходились.
     */
    const r = computeEnergyBalance({ ...oneOfEach(), tileDisabled: { '1,0': true } });
    expect(r.consumption.toString()).toBe('0');
  });

  it('здание, заглушенное политикой, выпадает из итогов целиком', () => {
    const r = computeEnergyBalance({
      ...oneOfEach(),
      autoStoppedBuildingIds: new Set(['mine']),
    });
    expect(r.consumption.toString()).toBe('0');
    expect(r.production.toString()).toBe('10');
  });

  it('доля солнечной выработки: выключенная панель не в счёт, сфера Дайсона — в счёт (bigplan 76)', () => {
    const solar = building('solar_panel_mk1', { production: { energy: D(5) } });
    const both = input({
      buildings: [GENERATOR, solar],
      tilesByBuildingId: new Map([['gen', ['0,0']], ['solar_panel_mk1', ['1,0', '1,1']]]),
    });
    expect(computeEnergyBalance(both).cleanShare).toBe(0.5);
    expect(computeEnergyBalance({ ...both, tileDisabled: { '1,1': true } }).cleanShare).toBeCloseTo(1 / 3, 9);
    expect(computeEnergyBalance({ ...both, tileDisabled: { '1,0': true, '1,1': true }, bonusOutput: 30 }).cleanShare).toBe(0.75);
    expect(computeEnergyBalance(oneOfEach()).cleanShare).toBe(0);
    expect(computeEnergyBalance(input()).cleanShare).toBe(0);
  });

  it('активный расход суммируется поверх пассивного', () => {
    const both = building('both', { energyConsumption: D(4), consumption: { energy: D(6) } });
    const r = computeEnergyBalance(
      input({ buildings: [both], tilesByBuildingId: new Map([['both', ['0,0']]]) }),
    );
    expect(r.consumption.toString()).toBe('10');
  });
});

describe('боевые здания', () => {
  const turret = building('turret', { defense: { energyPerSecond: D(5) } as never });
  const withTurret = (waveActive: boolean) =>
    computeEnergyBalance(
      input({
        buildings: [turret],
        tilesByBuildingId: new Map([['turret', ['2,2', '3,3']]]),
        waveActive,
      }),
    );

  it('вне волны не потребляют', () => {
    expect(withTurret(false).consumption.toString()).toBe('0');
  });

  it('во время волны потребляют за каждую активную клетку', () => {
    expect(withTurret(true).consumption.toString()).toBe('10');
  });

  it('отключённая турель не потребляет даже в бою', () => {
    const r = computeEnergyBalance(
      input({
        buildings: [turret],
        tilesByBuildingId: new Map([['turret', ['2,2', '3,3']]]),
        tileDisabled: { '2,2': true },
        waveActive: true,
      }),
    );
    expect(r.consumption.toString()).toBe('5');
  });
});

describe('множители применяются к итогам', () => {
  it('политика повышенного расхода поднимает потребление', () => {
    const r = computeEnergyBalance({ ...oneOfEach(), policyEnergyConsumption: 1.5 });
    expect(r.consumption.toString()).toBe('6');
  });

  it('множитель здания от политики влияет и на энергобаланс', () => {
    /*
     * Иначе энергобаланс считался бы по «непрокачанной» станции и резал бы производство
     * мнимым дефицитом, которого на деле нет.
     */
    const r = computeEnergyBalance({ ...oneOfEach(), buildingTypeMultipliers: { gen: 2 } });
    expect(r.production.toString()).toBe('20');
  });

  it('эффективность исследований снижает расход', () => {
    const r = computeEnergyBalance({ ...oneOfEach(), repeatableEnergyEfficiency: 0.5 });
    expect(r.consumption.toString()).toBe('2');
  });
});

describe('дефицит: три ветки', () => {
  const deficit = (storedEnergy: number, over: Partial<EnergyBalanceInput> = {}) =>
    computeEnergyBalance(
      input({
        buildings: [GENERATOR, CONSUMER],
        tilesByBuildingId: new Map([
          ['gen', ['0,0']],
          ['mine', ['1,0', '2,0', '3,0']], // расход 12 против выработки 10
        ]),
        storedEnergy: D(storedEnergy),
        ...over,
      }),
    );

  it('запаса хватает — работаем на полную', () => {
    // Недостача 2/с; в буфере 100 — просаживать производство не за что.
    expect(deficit(100).efficiency).toBe(1);
  });

  it('запаса нет — эффективность равна доле выработки', () => {
    // 10 / 12
    expect(deficit(0).efficiency).toBeCloseTo(10 / 12, 6);
  });

  it('запас частичный — учитывается вместе с выработкой', () => {
    /*
     * Ключевая ветка: без учёта запаса база с полным аккумулятором проседала бы ровно так
     * же, как база с пустым. Здесь (10·1 + 1) / (12·1).
     */
    const partial = deficit(1).efficiency;
    expect(partial).toBeCloseTo(11 / 12, 6);
    expect(partial).toBeGreaterThan(deficit(0).efficiency);
  });

  it('совсем без выработки и запаса — ноль', () => {
    const r = computeEnergyBalance(
      input({
        buildings: [CONSUMER],
        tilesByBuildingId: new Map([['mine', ['1,0']]]),
        storedEnergy: D(0),
      }),
    );
    expect(r.efficiency).toBe(0);
  });

  it('«снижение потерь» прощает долю провала', () => {
    const raw = deficit(0).efficiency;
    const relieved = deficit(0, { energyDeficitRelief: 0.5 }).efficiency;
    expect(relieved).toBeCloseTo(raw + (1 - raw) * 0.5, 6);
  });

  it('«снижение потерь» не поднимает эффективность выше единицы', () => {
    expect(deficit(100, { energyDeficitRelief: 1 }).efficiency).toBe(1);
  });

  it('эффективность всегда в границах 0..1', () => {
    for (const stored of [0, 0.001, 1, 5, 1e9]) {
      const e = deficit(stored).efficiency;
      expect(e).toBeGreaterThanOrEqual(0);
      expect(e).toBeLessThanOrEqual(1);
    }
  });
});

describe('профицит', () => {
  it('избыток выработки не даёт эффективность выше единицы', () => {
    const r = computeEnergyBalance(oneOfEach());
    expect(r.efficiency).toBe(1);
  });

  it('пустая база: ни выработки, ни расхода — полная эффективность', () => {
    const r = computeEnergyBalance(input());
    expect(r.efficiency).toBe(1);
  });
});

/**
 * Здания вне энергосети в балансе не стоят (вкладка «Цепочки» писала «не хватает 12/с» при
 * полном накопителе): тик их пропускает целиком, и их спрос был мнимым.
 */
describe('withUnpoweredTiles', () => {
  const byId = new Map<string, Pick<Building, 'powerGridRadius'>>([
    ['gen', { powerGridRadius: 3 }],
    ['mine', {}],
  ]);
  const tiles = new Map([
    ['gen', ['0,0']],
    ['mine', ['1,0', '9,9']],
  ]);
  const poweredNearOrigin = (x: number, y: number) => x + y <= 3;

  it('клетку вне сети помечает простаивающей, источник и клетку в сети — нет', () => {
    const out = withUnpoweredTiles({}, tiles, byId, poweredNearOrigin);
    expect(out).toEqual({ '9,9': true });
  });

  it('всё запитано — та же ссылка: по ней кэшируются ставки', () => {
    const disabled = { '5,5': true };
    expect(withUnpoweredTiles(disabled, tiles, byId, () => true)).toBe(disabled);
  });

  it('спрос здания вне сети уходит из баланса', () => {
    const tileDisabled = withUnpoweredTiles({}, tiles, byId, poweredNearOrigin);
    const both = new Map([
      ['gen', ['0,0']],
      ['mine', ['1,0', '9,9']],
    ]);
    const balance = computeEnergyBalance(
      input({ buildings: [GENERATOR, CONSUMER], tilesByBuildingId: both, tileDisabled }),
    );
    // Одна запитанная шахта из двух.
    expect(balance.consumption.toNumber()).toBe(4);
  });
});

describe('одна формула для показа и списания (аудит 12.2026, п. 56)', () => {
  it('ставка шапки — за настоящую секунду, вместе с ускорением базы', () => {
    const slow = computeEnergyBalance({ ...oneOfEach(), dt: 1, dtFacilities: 1 });
    const fast = computeEnergyBalance({ ...oneOfEach(), dt: 1, dtFacilities: 1.5 });
    expect(slow.production.toNumber()).toBeCloseTo(10, 9);
    expect(fast.production.toNumber()).toBeCloseTo(15, 9);
    expect(fast.consumption.toNumber()).toBeCloseTo(6, 9);
  });

  it('режим, близость, холодный синтез и галактика входят в баланс, как в списание', () => {
    const r = computeEnergyBalance({
      ...oneOfEach(),
      buildings: [{ ...GENERATOR, proximityMultiplier: 1.2 }, CONSUMER],
      tileSettings: { '1,0': { mode: 'economy' } },
      matrixEnergyConsumption: 0.9,
      galaxyEnergyBonus: 1.5,
    });
    expect(r.production.toNumber()).toBeCloseTo(10 * 1.2 * 1.5, 9);
    expect(r.consumption.toNumber()).toBeCloseTo(4 * BUILDING_MODES.economy.energyMultiplier * 0.9, 9);
    expect(BUILDING_MODES.economy.energyMultiplier).not.toBe(1);
  });

  it('сумма вкладов клеток равна балансу шапки', () => {
    const r = computeEnergyBalance({ ...oneOfEach(), dt: 0.1, dtFacilities: 0.12, supportShare: 0.4 });
    const sum = Object.values(r.tiles).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(r.production.sub(r.consumption).toNumber(), 9);
  });

  it('простаивающее здание энергии не просит, а станция без топлива — не вырабатывает', () => {
    const r = computeEnergyBalance({ ...oneOfEach(), workOf: (key) => (key === '1,0' ? 0.25 : 0.5) });
    expect(r.production.toNumber()).toBeCloseTo(5, 9);
    expect(r.consumption.toNumber()).toBeCloseTo(1, 9);
  });

  it('при полном накопителе станции дают столько, сколько тратится', () => {
    const r = computeEnergyBalance({ ...oneOfEach(), storedEnergy: D(100), energyCap: D(100) });
    expect(r.generation).toBeCloseTo(0.4, 9);
    // Показ при этом честный: мощность станций и спрос, а не «+0».
    expect(r.production.sub(r.consumption).toNumber()).toBeCloseTo(6, 9);
  });

  it('доля и ставки не зависят от длины шага', () => {
    const at = (dt: number) =>
      computeEnergyBalance({ ...oneOfEach(), tileLevels: { '1,0': 5 }, dt, dtFacilities: dt * 1.167 });
    for (const key of ['efficiency', 'paidShare', 'generation'] as const) {
      expect(at(0.05)[key]).toBeCloseTo(at(0.5)[key], 9);
    }
    expect(at(0.05).production.toNumber()).toBeCloseTo(at(0.5).production.toNumber(), 9);
    expect(at(0.05).efficiency).toBeCloseTo(0.5, 9);
  });
});

describe('кто при нехватке останавливается первым (аудит 12.2026, п. 55, 57)', () => {
  const MINE = building('mine', { production: { ore: D(1) }, energyConsumption: D(4) });
  const FARM = building('bitcoin_farm_mk1', { energyConsumption: D(5) });
  const LAB = building('research_center_mk1', { energyConsumption: D(5) });
  const base = (over: Partial<EnergyBalanceInput> = {}) =>
    computeEnergyBalance(
      input({
        buildings: [GENERATOR, MINE, FARM, LAB],
        tilesByBuildingId: new Map([
          ['gen', ['0,0']],
          ['mine', ['1,0']],
          ['bitcoin_farm_mk1', ['2,0']],
          ['research_center_mk1', ['3,0']],
        ]),
        supportShare: 1,
        ...over,
      }),
    );

  it('добыча и лаборатории получают своё, ферме достаётся остаток', () => {
    const r = base();
    expect(r.consumption.toNumber()).toBeCloseTo(14, 9);
    expect(r.efficiency).toBe(1);
    expect(r.shedEfficiency).toBeCloseTo(1 / 5, 9);
  });

  it('пока не хватает добыче, ферма стоит совсем', () => {
    const r = base({ tileLevels: { '1,0': 3 } });
    expect(r.efficiency).toBeCloseTo(10 / 17, 9);
    expect(r.shedEfficiency).toBe(0);
  });

  it('при нулевой доле здания без выпуска не платят ничего, но сколько попросят — известно', () => {
    const r = base({ supportShare: 0 });
    expect(r.consumption.toNumber()).toBeCloseTo(4, 9);
    expect(r.supportFull).toBeCloseTo(10, 9);
  });

  it('доля растёт — спрос растёт вместе с ней', () => {
    expect(base({ supportShare: 0.3 }).consumption.toNumber()).toBeCloseTo(4 + 3, 9);
  });

  it('без доли (платформа) все здания платят одинаково и полностью', () => {
    const r = base({ supportShare: undefined });
    expect(r.consumption.toNumber()).toBeCloseTo(14, 9);
    expect(r.efficiency).toBeCloseTo(10 / 14, 9);
  });

  it('«снижение потерь» не даёт выпуска без энергии', () => {
    const dark = computeEnergyBalance({ ...oneOfEach(), tileDisabled: { '0,0': true }, energyDeficitRelief: 0.5 });
    expect(dark.efficiency).toBe(0);
  });
});

describe('память между шагами', () => {
  it('сведение шага не создаёт энергию: недоплаченное вычитается из следующего', () => {
    const meter = createEnergyMeter();
    expect(settleEnergy(meter, D(1), 2, 5).toNumber()).toBe(0);
    expect(meter.debt).toBeCloseTo(2, 9);
    expect(settleEnergy(meter, D(0), 5, 1).toNumber()).toBeCloseTo(2, 9);
    expect(meter.debt).toBe(0);
    // 0,3 − 0,1 − 0,2 в double — не ноль; на складе это выглядело как «3.47e-18».
    expect(settleEnergy(meter, D(0.3), 0, 0.1 + 0.2 - 1e-17).toNumber()).toBe(0);
  });

  it('аренда, на которую хватает через шаг, показывается средней, а оплаченная — точной', () => {
    for (const dt of [0.05, 0.1]) {
      const meter = createEnergyMeter();
      expect(noteRent(meter, D(4 * dt), D(4 * dt), dt).toNumber()).toBeCloseTo(4, 9);
      // Пустой накопитель: платится каждый второй шаг. Было «4, 0, 4, 0…» — шапка мигала.
      const shown: number[] = [];
      for (let i = 0; i < 20 / dt; i++) shown.push(noteRent(meter, D(i % 2 ? 4 * dt : 0), D(4 * dt), dt).toNumber());
      const last = shown.slice(-20);
      expect(Math.max(...last)).toBeLessThan(2.15);
      expect(Math.min(...last)).toBeGreaterThan(1.85);
      // Энергии снова хватает — через несколько секунд ставка опять точная; выключили — сразу ноль.
      for (let t = 0; t < 6; t += dt) noteRent(meter, D(4 * dt), D(4 * dt), dt);
      expect(meter.rent.toNumber()).toBeCloseTo(4, 9);
      expect(noteRent(meter, D(0), D(0), dt).toNumber()).toBe(0);
    }
  });

  it('щит и турели во время волны не оставляют в пустом накопителе пылинку', () => {
    // На живой базе запас застревал на 3.47e-18, и шапка показывала его игроку.
    expect(drainEnergy(D(0.05), D(0.05).sub(3.47e-18)).toNumber()).toBe(0);
    expect(drainEnergy(D('3.47e-18'), D(0)).toNumber()).toBe(0);
    expect(drainEnergy(D(5), D(2)).toNumber()).toBe(3);
  });

  it('простой усредняется по времени, а не по числу шагов', () => {
    const run = (dt: number) => {
      const meter = createEnergyMeter();
      noteTileWork(meter, '0,0', 'mine', 1, dt);
      for (let t = 0; t < 1 - 1e-9; t += dt) noteTileWork(meter, '0,0', 'mine', 0, dt);
      return workOfTile(meter, '0,0', 'mine');
    };
    expect(run(0.05)).toBeCloseTo(run(0.1), 6);
    expect(run(0.1)).toBeGreaterThan(0);
    expect(run(0.1)).toBeLessThan(1);
  });

  it('другое здание на той же клетке и другая партия начинают с чистого листа', () => {
    const meter = createEnergyMeter();
    beginEnergyStep(meter, 'a');
    noteTileWork(meter, '0,0', 'mine', 0, 0.1);
    expect(workOfTile(meter, '0,0', 'mine')).toBe(0);
    expect(workOfTile(meter, '0,0', 'smelter')).toBe(1);
    beginEnergyStep(meter, 'b');
    expect(workOfTile(meter, '0,0', 'mine')).toBe(1);
  });
});
