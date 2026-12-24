/**
 * Аналитик (подпрограмма `oracle`): советует только то, что можно поставить прямо сейчас,
 * и правильно считает окупаемость.
 *
 * Замки проверяются на настоящем каталоге из стора: новое здание за технологией или
 * чертежом должно пройти через те же правила без правки теста.
 */

import { describe, expect, it } from 'vitest';
import type Decimal from 'break_eternity.js';
import { calculateCost, calculateCreditCost, useGameStore } from '../../features/gameStore';
import { calculateBuildingROI } from '../../utils/roiCalculator';
import type { Building, DepositType } from '../gameTypes';
import { D } from '../math/format';
import { getTechnologyForBuilding } from '../constants/technologies';
import { BLUEPRINT_BY_BUILDING, isBuildingBlueprintOwned } from '../constants/blueprints';
import { buildingCategory, isBuildingPanelVisible } from '../constants/buildCategories';
import { isCultureBuilding } from '../constants/cultureBuildings';
import { canPlaceOnGrid } from './defensePlacement';
import { BUILDING_DEPOSIT_REQUIREMENT } from './deposits';
import { fullResources } from './payback';
import {
  freeDepositTypes,
  isOracleCandidate,
  pickFastestPayback,
  type OracleGate,
} from './oracleAdvice';

const state = () => useGameStore.getState();
const catalog = (): Building[] => state().buildings;
const byId = (id: string): Building => {
  const b = catalog().find((x) => x.id === id);
  if (!b) throw new Error(`в каталоге нет здания ${id}`);
  return b;
};

/** Поздняя глава с открытым всем — чтобы проверять ровно один замок, а не главу. */
const openGate = (patch: Partial<OracleGate> = {}): OracleGate => ({
  prestigeCount: 99,
  scenario: { completedIds: [], unlockedAll: true },
  technologies: state().research.technologies,
  cultureLevel: 99,
  blueprints: state(),
  freeDeposits: new Set<DepositType>(),
  ...patch,
});

/** Здание, у которого из всех замков остаётся только технология. */
const techOnlyBuilding = (): Building => {
  const b = catalog().find((x) => {
    const tech = getTechnologyForBuilding(x.id);
    return (
      tech !== null &&
      !state().research.technologies[tech.id] &&
      isBuildingPanelVisible(x, 99) &&
      canPlaceOnGrid(x.id, 'base') &&
      !BUILDING_DEPOSIT_REQUIREMENT[x.id] &&
      !BLUEPRINT_BY_BUILDING[x.id] &&
      !isCultureBuilding(x.id)
    );
  });
  if (!b) throw new Error('в каталоге нет здания, закрытого только технологией');
  return b;
};

describe('isOracleCandidate: те же замки, что у строки «Строительства»', () => {
  it('здание за неизученной технологией не советуется, после изучения — советуется', () => {
    const b = techOnlyBuilding();
    const tech = getTechnologyForBuilding(b.id)!;

    expect(isOracleCandidate(b, openGate())).toBe(false);
    expect(
      isOracleCandidate(b, openGate({ technologies: { ...state().research.technologies, [tech.id]: true } })),
    ).toBe(true);
  });

  it('здание за непокупанным чертежом не советуется', () => {
    const id = Object.keys(BLUEPRINT_BY_BUILDING).find((x) => catalog().some((b) => b.id === x));
    expect(id, 'в каталоге нет здания за чертежом').toBeDefined();
    const b = byId(id!);
    expect(isBuildingBlueprintOwned(b.id, state())).toBe(false);

    // Технологии все изучены — остаётся только чертёж.
    const allTechs = Object.fromEntries(
      Object.keys(state().research.technologies).map((k) => [k, true]),
    ) as OracleGate['technologies'];
    const tech = getTechnologyForBuilding(b.id);
    if (tech) allTechs[tech.id] = true;
    const freeDeposits = new Set<DepositType>(Object.values(BUILDING_DEPOSIT_REQUIREMENT));

    expect(isOracleCandidate(b, openGate({ technologies: allTechs, freeDeposits }))).toBe(false);
  });

  it('вкладка, закрытая в первом забеге, прячет здание и от Аналитика', () => {
    const b = byId('turret_mk1');
    expect(buildingCategory(b)).toBe('defense');
    const techs = { ...state().research.technologies };
    const tech = getTechnologyForBuilding(b.id);
    if (tech) techs[tech.id] = true;

    const firstRun = openGate({ prestigeCount: 0, scenario: { completedIds: [], unlockedAll: false }, technologies: techs });
    expect(isOracleCandidate(b, firstRun)).toBe(false);
    expect(isOracleCandidate(b, { ...firstRun, scenario: { completedIds: [], unlockedAll: true } })).toBe(true);
  });

  it('добытчик советуется, только когда есть свободная клетка его жилы', () => {
    const miner = byId('miner_mk1');
    expect(BUILDING_DEPOSIT_REQUIREMENT.miner_mk1).toBe('ore');

    expect(isOracleCandidate(miner, openGate())).toBe(false);
    expect(isOracleCandidate(miner, openGate({ freeDeposits: new Set<DepositType>(['ore']) }))).toBe(true);
  });
});

describe('freeDepositTypes', () => {
  it('занятая, выработанная и клетка базы — не свободны; чистая — свободна', () => {
    const grid = {
      tiles: { '1,1': 'miner_mk1' },
      deposits: { '1,1': 'ore', '2,2': 'ice', '3,3': 'carbon', '4,4': 'copper' } as Record<string, DepositType>,
      depositReserves: { '2,2': { left: '0', total: '100' }, '4,4': { left: '50', total: '100' } },
      basePos: { x: 3, y: 3 },
    };
    expect([...freeDepositTypes(grid)]).toEqual(['copper']);
  });
});

describe('pickFastestPayback', () => {
  const make = (
    id: string,
    cost: Record<string, number>,
    production: Record<string, number>,
    extra: Partial<Building> = {},
  ): Building => ({
    id,
    name: id,
    description: '',
    baseCost: Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, D(v)])),
    costFactor: 1,
    production: Object.fromEntries(Object.entries(production).map(([k, v]) => [k, D(v)])),
    count: 0,
    ...extra,
  });
  const costOf = (b: Building) => b.baseCost as Partial<Record<string, Decimal>>;
  // Энергия — 1, руда по базовой цене рынка — 2, мусор не торгуется.
  const none: ReadonlySet<string> = new Set();
  const all = () => true;

  it('выбирает здание с самой короткой окупаемостью и считает её в секундах', () => {
    const slow = make('slow', { energy: 100 }, { energy: 1 }); // 100 с
    const fast = make('fast', { ore: 50 }, { ore: 2 }); // 100 ⚡ / 4 ⚡/с = 25 с
    expect(pickFastestPayback([slow, fast], all, costOf, none)).toEqual({ buildingId: 'fast', roiSeconds: 25 });
  });

  it('вход завода вычитается из выработки', () => {
    // 4 ⚡/с выхода минус 2 руды/с × 2 ⚡ = 0 — не окупается; при 1 руде/с — 100 ⚡ / 2 ⚡/с = 50 с.
    const even = make('even', { energy: 100 }, { energy: 4 }, { consumption: { ore: D(2) } });
    const half = make('half', { energy: 100 }, { energy: 4 }, { consumption: { ore: D(1) } });
    expect(pickFastestPayback([even], all, costOf, none)).toBeNull();
    expect(pickFastestPayback([half], all, costOf, none)?.roiSeconds).toBe(50);
  });

  it('пассивное потребление не делает добытчик первой главы убыточным', () => {
    // Числа Авто-Майнера: 0.6 руды/с по 2 ⚡ = 1.2 ⚡/с при пассивных 1.8 ⚡/с. С вычетом
    // Аналитик на свежей игре не советовал ничего.
    const miner = make('miner', { energy: 100 }, { ore: 0.6 }, { energyConsumption: D(1.8) });
    expect(pickFastestPayback([miner], all, costOf, none)?.roiSeconds).toBeCloseTo(100 / 1.2);
  });

  it('здание в минус, бесплатное и с выработкой без цены — не советуется', () => {
    const loss = make('loss', { energy: 10 }, { ore: 1 }, { consumption: { energy: D(5) } });
    const free = make('free', {}, { energy: 1 });
    const unpriced = make('unpriced', { energy: 10 }, { waste: 10 });
    expect(pickFastestPayback([loss, free, unpriced], all, costOf, none)).toBeNull();
  });

  it('кандидат, не прошедший замки, не советуется, даже если он лучший', () => {
    const best = make('best', { energy: 1 }, { energy: 100 });
    const ok = make('ok', { energy: 100 }, { energy: 1 });
    expect(pickFastestPayback([best, ok], (b) => b.id !== 'best', costOf, none)?.buildingId).toBe('ok');
  });

  it('энергия пропадает — станция ничего не приносит, а завод, который её ест, ест даром (bigplan 71)', () => {
    const station = make('station', { ore: 10 }, { energy: 100 });
    const miner = make('miner', { energy: 100 }, { ore: 1 }, { consumption: { energy: D(1) } });
    expect(pickFastestPayback([station, miner], all, costOf, none)?.buildingId).toBe('station');
    const wasted = pickFastestPayback([station, miner], all, costOf, new Set(['energy']));
    // Цена постройки остаётся ценой: 100 ⚡ / 2 ⚡/с = 50 с.
    expect(wasted).toEqual({ buildingId: 'miner', roiSeconds: 50 });
    expect(pickFastestPayback([station], all, costOf, new Set(['energy']))).toBeNull();
  });
});

describe('одна формула с «Окупаемостью» (bigplan 73)', () => {
  const costOf = (b: Building) => ({ ...calculateCost(b, 1), credits: calculateCreditCost(b, 1) });
  const sellers = () => catalog().filter((b) => calculateBuildingROI(b, costOf(b), new Set()) !== null);

  it('про каждое здание каталога оба называют один срок', () => {
    expect(sellers().length).toBeGreaterThan(40);
    for (const full of [new Set<string>(), new Set(['ice', 'steel', 'energy'])]) {
      for (const b of sellers()) {
        const advice = pickFastestPayback([b], () => true, costOf, full);
        expect([b.id, advice?.roiSeconds ?? null]).toEqual([b.id, calculateBuildingROI(b, costOf(b), full)!.paybackSeconds]);
      }
    }
  });

  it('добытчик в полный склад не советуют, пока склад не разгрузят', () => {
    const extractor = catalog().find((b) => b.production.ice && BUILDING_DEPOSIT_REQUIREMENT[b.id])!;
    expect(pickFastestPayback([extractor], () => true, costOf, new Set())?.buildingId).toBe(extractor.id);
    expect(pickFastestPayback([extractor], () => true, costOf, new Set(['ice']))).toBeNull();
    expect(calculateBuildingROI(extractor, costOf(extractor), new Set(['ice']))).toMatchObject({ paybackSeconds: null, fullOutputs: ['ice'] });
  });
});

describe('fullResources', () => {
  const stock = (amount: number, max = 500) => ({ amount: D(amount), max: D(max) });
  const full = (energy: { amount: Decimal; max: Decimal }, net: number) => fullResources({ energy }, D(net)).has('energy');

  it('энергия — только при полном накопителе и плюсовом балансе', () => {
    expect(full(stock(500), 69)).toBe(true);
    expect(full(stock(499), 69)).toBe(true);
    expect(full(stock(300), 69)).toBe(false);
    expect(full(stock(500), 0)).toBe(false);
    expect(full(stock(500), -3)).toBe(false);
    expect(full(stock(0, 0), 5)).toBe(false);
  });

  it('ресурс — по одному складу, без вместимости полным не бывает', () => {
    expect([...fullResources({ ice: stock(500), ore: stock(400), steel: stock(900), oil: stock(5, 0) }, D(-1))]).toEqual(['ice', 'steel']);
  });
});
