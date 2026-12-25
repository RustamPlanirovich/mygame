import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { BASE_RESOURCE_PRICES } from '../constants/market';
import { QUANTUM_BLUEPRINTS } from '../constants/blueprints';
import type { DepositType, ResourceType } from '../gameTypes';
import { resourceLabel } from '../i18n/label';
import { D } from '../math/format';
import { BUILDING_DEPOSIT_REQUIREMENT } from './deposits';
import { fieldProduction } from './liveProduction';
import { activityPlan, solveActivity, stockLimits } from './productionActivity';
import { productionHold, type HoldState } from './productionHold';

const price = (r: ResourceType) => BASE_RESOURCE_PRICES[r]!.toNumber();
const building = (id: string) => BUILDINGS_WITH_PROXIMITY.find((b) => b.id === id)!;
const makes = (id: string, r: ResourceType) => Number(building(id).production[r] ?? 0);
const eats = (id: string, r: ResourceType) => Number(building(id).consumption?.[r] ?? 0);

interface Scene {
  /** id здания → сколько их, уровень. */
  base: Record<string, [count: number, level?: number]>;
  /** Доля заполнения склада; не названные — половина. */
  stock?: Partial<Record<ResourceType, number>>;
  efficiency?: number;
  ecology?: number;
  spareDeposits?: DepositType[];
  /** Сторона поля и клетка генератора: без размера поля покрытие сетью не проверяется. */
  size?: number;
  generatorAt?: number;
  /** Сколько первых клеток стоят на выработанной жиле. */
  ruined?: number;
}

function scene({ base, stock = {}, efficiency = 1, ecology = 1, spareDeposits = [], size, generatorAt, ruined = 0 }: Scene): HoldState {
  const tiles: Record<string, string> = {};
  const tileLevels: Record<string, number> = {};
  const deposits: Record<string, DepositType> = {};
  let x = 0;
  for (const [id, [count, level = 1]] of Object.entries(base)) {
    for (let i = 0; i < count; i += 1, x += 1) {
      tiles[`${x},0`] = id;
      tileLevels[`${x},0`] = level;
      const deposit = BUILDING_DEPOSIT_REQUIREMENT[id];
      if (deposit) deposits[`${x},0`] = deposit;
    }
  }
  spareDeposits.forEach((d, i) => { deposits[`${i},5`] = d; });
  if (generatorAt !== undefined) tiles[`${generatorAt},0`] = 'generator_mk1';
  const depositReserves = Object.fromEntries(Array.from({ length: ruined }, (_, i) => [`${i},0`, { left: '0', total: '100' }]));
  const resources = Object.fromEntries(
    Object.keys(BASE_RESOURCE_PRICES).map((r) => [r, { amount: D(1000 * (stock[r as ResourceType] ?? 0.5)), max: D(1000), production: D(0) }]),
  );
  return {
    grid: { tiles, tileLevels, deposits, depositReserves, basePos: { x: 40, y: 40 }, width: size, height: size },
    buildings: BUILDINGS_WITH_PROXIMITY,
    resources: { ...resources, energy: { amount: D(10), max: D(1000), production: D(0) } },
    energyProduction: D(100), energyConsumption: D(100), energyDemonRent: D(0), energyOther: D(0),
    energyFlow: { tiles: {} }, energyEfficiency: efficiency, pollution: { efficiencyMultiplier: ecology },
    research: { technologies: {} }, prestige: { prestigeCount: 4, blueprints: QUANTUM_BLUEPRINTS.map((b) => b.id) },
    scenario: { completedIds: [], unlockedAll: true, waveNear: false },
    culture: { currentLevel: 1 }, npcTrader: { met: true }, galaxies: { platforms: [], unlockedGalaxies: [] },
    demons: { active: {} }, stats: { mastery: { manualDemolitions: 3 } },
  } as unknown as HoldState;
}

const STEEL = 'steel_smelter_mk1';
const MINER = 'miner_mk1';

describe('что держит выпуск (bigplan 73)', () => {
  it('десять полных складов дороже одной плавильни без хрома — в шапке склады, а не хром', () => {
    const state = scene({
      base: { [STEEL]: [4, 10], [MINER]: [6, 10], ice_extractor_mk1: [6, 10], chrome_alloy_smelter_mk1: [1] },
      stock: { steel: 1, ore: 1, ice: 1, chrome: 0 },
    });
    const hold = productionHold(state)!;
    expect(hold.kind).toBe('storage');
    expect(hold.label).toBe('полные склады');
    expect(new Set(hold.resources)).toEqual(new Set(['steel', 'ore', 'ice']));
    expect(hold.lossPerSec).toBeGreaterThan(4 * 10 * makes(STEEL, 'steel') * price('steel') * 0.5);
    // Склады освободили — причина сменилась, хром виден.
    const freed = productionHold(scene({
      base: { [STEEL]: [4, 10], [MINER]: [6, 10], ice_extractor_mk1: [6, 10], chrome_alloy_smelter_mk1: [1, 10] },
      stock: { chrome: 0 },
    }))!;
    expect(freed).toMatchObject({ kind: 'resource', resource: 'chrome', label: resourceLabel('chrome') });
    expect(freed.lossPerSec).toBeLessThan(hold.lossPerSec);
  });

  it('один полный склад назван по имени, и в совете он же', () => {
    const hold = productionHold(scene({ base: { [STEEL]: [2] }, stock: { steel: 1 } }))!;
    expect(hold.label).toBe(`полный склад «${resourceLabel('steel')}»`);
    expect(hold.advice).toContain(resourceLabel('steel'));
    // Плавильня стоит целиком: теряется вся сталь, сырьё за неё никто не платит.
    expect(hold.lossPerSec).toBeCloseTo(2 * makes(STEEL, 'steel') * price('steel'), 5);
  });

  it('полный склад, из которого едят, пропускает ровно съеденное', () => {
    // Руды делают больше, чем ест плавильня: простаивает только излишек.
    const miners = 10;
    const spare = miners * makes(MINER, 'ore') - eats(STEEL, 'ore');
    const hold = productionHold(scene({ base: { [MINER]: [miners], [STEEL]: [1] }, stock: { ore: 1 } }))!;
    expect(hold).toMatchObject({ kind: 'storage', resources: ['ore'] });
    expect(hold.lossPerSec).toBeCloseTo(spare * price('ore'), 5);
  });

  it('виновато сырьё в начале цепочки, а не завод, который из-за него стоит', () => {
    const smelter = 'chrome_alloy_smelter_mk1';
    const user = BUILDINGS_WITH_PROXIMITY.find((b) => b.consumption?.chrome_alloy?.gt(0) && BASE_RESOURCE_PRICES[Object.keys(b.production)[0] as ResourceType])!;
    // Потребителей в полтора раза больше, чем тянут плавильни: готовый сплав дал бы больше, чем хром.
    const smelters = 20;
    const users = Math.ceil((1.5 * smelters * makes(smelter, 'chrome_alloy')) / eats(user.id, 'chrome_alloy'));
    const hold = productionHold(scene({
      base: { [smelter]: [smelters], [user.id]: [users] },
      stock: { chrome: 0, chrome_alloy: 0 },
    }))!;
    expect(hold.resource).toBe('chrome');
  });

  it('не хватает своего сырья — совет считает, сколько зданий добавить, и помнит о жилах', () => {
    const base: Scene['base'] = { [MINER]: [1], [STEEL]: [4] };
    const lacking = 4 * eats(STEEL, 'ore') - makes(MINER, 'ore');
    const free = productionHold(scene({ base, stock: { ore: 0 }, spareDeposits: ['ore'] }))!;
    expect(free).toMatchObject({ kind: 'resource', resource: 'ore' });
    expect(free.advice).toContain(`ещё ${Math.ceil(lacking / makes(MINER, 'ore'))} × «${building(MINER).name}»`);
    const busy = productionHold(scene({ base, stock: { ore: 0 } }))!;
    expect(busy.advice).toContain('Свободных жил не осталось');
    expect(busy.advice).not.toContain('Поставьте ещё');
  });

  it('энергия и экология сравниваются в той же мере', () => {
    const value = 4 * makes(STEEL, 'steel') * price('steel');
    const dark = productionHold(scene({ base: { [STEEL]: [4] }, efficiency: 0.4, ecology: 0.9 }))!;
    expect(dark).toMatchObject({ kind: 'energy', label: 'энергия' });
    // Мощность в графе уже со штрафом экологии: его записал шаг игры.
    expect(dark.lossPerSec).toBeCloseTo(value * 0.6, 5);
    const dirty = productionHold(scene({ base: { [STEEL]: [4] }, efficiency: 0.95, ecology: 0.5 }))!;
    expect(dirty).toMatchObject({ kind: 'ecology', label: 'экология' });
    expect(dirty.lossPerSec).toBeCloseTo(value * 0.95, 5);
    expect(dirty.advice).toContain('Санитар');
  });

  it('здания вне энергосети потерей больше, чем нехватка сырья, — их и называет (bigplan 77)', () => {
    const hold = productionHold(scene({ base: { [STEEL]: [5, 10] }, size: 60, generatorAt: 40 }))!;
    expect(hold).toMatchObject({ kind: 'offgrid', label: '5 зданий вне энергосети' });
    expect(hold.lossPerSec).toBeCloseTo(5 * 10 * makes(STEEL, 'steel') * price('steel'), 5);
    expect(hold.advice).toContain(`${building(STEEL).name} ×5`);
    // Генератор рядом — называть нечего.
    expect(productionHold(scene({ base: { [STEEL]: [2, 10] }, size: 60, generatorAt: 2 }))?.kind).not.toBe('offgrid');
  });

  it('добытчики на выработанной жиле — потеря, и совет помнит, есть ли куда их переставить (bigplan 77)', () => {
    const base: Scene['base'] = { [MINER]: [3, 10] };
    const hold = productionHold(scene({ base, ruined: 2 }))!;
    expect(hold).toMatchObject({ kind: 'ruined', label: '2 выработанные жилы' });
    expect(hold.lossPerSec).toBeCloseTo(2 * 10 * makes(MINER, 'ore') * price('ore'), 5);
    expect(hold.advice).toContain('Свободных жил этого вида не осталось');
    expect(productionHold(scene({ base, ruined: 2, spareDeposits: ['ore'] }))!.advice).toContain('поставьте на новую жилу');
    expect(productionHold(scene({ base }))?.kind).not.toBe('ruined');
  });

  it('станциям не хватает топлива — совет про топливо, а не про новую станцию', () => {
    const station = BUILDINGS_WITH_PROXIMITY.find((b) => b.production.energy?.gt(0) && b.consumption?.gasoline?.gt(0))!;
    const hold = productionHold(scene({ base: { [STEEL]: [4], [station.id]: [1] }, stock: { gasoline: 0 }, efficiency: 0.5 }))!;
    expect(hold).toMatchObject({ kind: 'energy', resource: 'gasoline' });
    expect(hold.advice).toContain('топлива');
  });

  it('склад полон И руды нет: поодиночке не помогает ни то ни другое, но причина названа', () => {
    const hold = productionHold(scene({ base: { [STEEL]: [2] }, stock: { steel: 1, ore: 0 } }));
    expect(hold?.lossPerSec).toBeGreaterThan(0);
  });

  it('всё в порядке или строить ещё не начали — не держит ничто', () => {
    expect(productionHold(scene({ base: {} }))).toBeNull();
    expect(productionHold(scene({ base: { [STEEL]: [2], [MINER]: [4] } }))).toBeNull();
    // Запаса хватает: расход больше выпуска, но сейчас никто не стоит.
    expect(productionHold(scene({ base: { [STEEL]: [2] }, stock: { ore: 0.9 } }))).toBeNull();
  });
});

describe('равновесие складов', () => {
  /** Случайные базы: из пустого не берут больше, чем кладут, в полный не кладут больше, чем берут. */
  it('сохраняет вещество на любой базе', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const ids = BUILDINGS_WITH_PROXIMITY.filter((b) => Object.keys(b.production).some((r) => r !== 'energy')).map((b) => b.id);
    let bound = 0;
    for (let n = 0; n < 300; n += 1) {
      const base = Object.fromEntries(Array.from({ length: 12 }, () => [ids[Math.floor(random() * ids.length)], [1 + Math.floor(random() * 5), 1 + Math.floor(random() * 9)]])) as Scene['base'];
      const stock = Object.fromEntries(Object.keys(BASE_RESOURCE_PRICES).map((r) => [r, [0, 0.5, 1][Math.floor(random() * 3)]]));
      const state = scene({ base, stock });
      const plan = activityPlan(fieldProduction(state));
      const limits = stockLimits(plan, (r) => state.resources[r]);
      const { made, eaten } = solveActivity(plan, limits);
      plan.resources.forEach((r, i) => {
        const slack = 0.02 * Math.max(plan.made[i], plan.eaten[i]);
        if (limits.empty[i]) { bound += 1; expect(eaten[i], `${r} из пустого, база ${n}`).toBeLessThanOrEqual(made[i] + slack); }
        if (limits.full[i]) { bound += 1; expect(made[i], `${r} в полный, база ${n}`).toBeLessThanOrEqual(eaten[i] + slack); }
      });
    }
    expect(bound).toBeGreaterThan(500);
  });
});
