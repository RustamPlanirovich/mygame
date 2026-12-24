/**
 * Постройка списывает кредиты, а возвращает только уплаченные (аудит 12.2026, п. 72).
 *
 * Главная ловушка — здания, поставленные до обновления: кредитов они не стоили, и возврат «доли
 * цены» за них печатал бы деньги. Поэтому сумма хранится у клетки, и каждый круг здесь
 * проверяется на прибыль при любых политиках, скидках и множителе редактора.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DOWNGRADE_REFUND_RATE, calculateCreditCost, useGameStore } from './gameStore';
import { loadSavePayload, serializeGame } from './gameSave';
import { D } from '../core/math/format';
import { BUILD_CREDIT_MULTIPLIER, UPGRADE_COST_GROWTH } from '../core/systems/construction';
import { availableScenarioSteps } from '../core/constants/scenario';
import { seededRng } from '../core/math/seededRng';
import { setTuningOverrides } from '../core/tuning/tuning';
import type { TileJobs } from '../core/systems/construction';
import type { GridCoord, GridState, ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
const AT = { x: 0, y: 0 };
const KEY = '0,0';
const SMELTER = 'steel_smelter_mk1';
const PRICE = 800;
const credits = () => S().currency.credits.toNumber();
const building = (id: string) => S().buildings.find((b) => b.id === id)!;

function fund(money = 1e9) {
  useGameStore.setState((s) => {
    const resources = { ...s.resources };
    const base: Partial<Record<ResourceType, string>> = {};
    for (const res of Object.keys(resources) as ResourceType[]) {
      resources[res] = { ...resources[res], max: resources[res].max.mul(1e7), amount: resources[res].max.mul(1e6) };
      base[res] = resources[res].amount.toString();
    }
    return {
      meta: { ...s.meta, qubits: D(1e8) },
      resources,
      grid: { ...s.grid, buffers: { base } },
      currency: { ...s.currency, credits: D(money), influence: D(1e9) },
      research: { ...s.research, technologies: { ...s.research.technologies, defense_systems: true } },
      randomEvents: { ...s.randomEvents, eventsEnabled: false },
      // Награды за шаги сценария и поручения — законный доход, здесь он спрятал бы лишний возврат.
      scenario: { ...s.scenario, completedIds: availableScenarioSteps(1e6).map((step) => step.id) },
      combat: { ...s.combat, nextWaveAt: 9e15 },
    };
  });
}

/** Закрыть все работы, не дав базе ничего произвести: шаг нулевой длины. */
function finishJobs() {
  const past = (jobs: TileJobs | undefined) =>
    Object.fromEntries(Object.entries(jobs ?? {}).map(([k, j]) => [k, { ...j, startedAt: 1 }])) as TileJobs;
  useGameStore.setState((s) => ({
    grid: { ...s.grid, tileJobs: past(s.grid.tileJobs) },
    galaxies: {
      ...s.galaxies,
      platforms: s.galaxies.platforms.map((p) => ({ ...p, grid: { ...p.grid, tileJobs: past(p.grid.tileJobs) } })),
    },
  }));
  S().tick(0);
}

function build(id: string, pos: GridCoord) {
  S().selectBuild(id);
  return S().placeSelectedBuildAt(pos);
}

const setPolicies = (ids: string[]) =>
  useGameStore.setState((s) => ({ politics: { ...s.politics, activePolicies: ids as typeof s.politics.activePolicies } }));
const setPrestigeDiscount = (level: number) =>
  useGameStore.setState((s) => ({ prestige: { ...s.prestige, upgrades: { ...s.prestige.upgrades, quantum_buildings: level } } }));
const setMultiplier = (value: number) => setTuningOverrides({ [BUILD_CREDIT_MULTIPLIER.key]: value });
const patchGrid = (patch: Partial<GridState>) => useGameStore.setState((s) => ({ grid: { ...s.grid, ...patch } }));

beforeEach(() => {
  setTuningOverrides({});
  S().resetGame();
  fund();
});
afterEach(() => setTuningOverrides({}));

describe('постройка', () => {
  it('списывает кредиты, и каждая следующая копия дороже', () => {
    const start = credits();
    build(SMELTER, AT);
    expect(start - credits()).toBeCloseTo(PRICE, 6);
    const next = calculateCreditCost(building(SMELTER)).toNumber();
    expect(next).toBeCloseTo(PRICE * building(SMELTER).costFactor, 6);
    build(SMELTER, { x: 1, y: 0 });
    expect(start - credits()).toBeCloseTo(PRICE + next, 6);
  });

  it('скидка престижа и политики действуют на кредиты так же, как на ресурсы', () => {
    setPrestigeDiscount(5);
    setPolicies(['energy_priority']);
    const start = credits();
    const ore = S().resources.ore.amount;
    build(SMELTER, AT);
    const share = ore.sub(S().resources.ore.amount).div(building(SMELTER).baseCost.ore!).toNumber();
    expect(share).not.toBeCloseTo(1, 3);
    expect(start - credits()).toBeCloseTo(PRICE * share, 6);
  });

  it('без кредитов отказывает с причиной и ничего не списывает', () => {
    fund(100);
    const ore = S().resources.ore.amount.toString();
    const refusal = build(SMELTER, AT);
    expect(refusal).toContain('Не хватает кредитов: 700 ₡');
    expect(S().grid.tiles[KEY]).toBeUndefined();
    expect(S().resources.ore.amount.toString()).toBe(ore);
    expect(credits()).toBe(100);
  });

  it('множитель 0 в редакторе выключает списание', () => {
    setMultiplier(0);
    fund(0);
    expect(build(SMELTER, AT)).toBeNull();
    expect(credits()).toBe(0);
  });

  it('на платформе платит та же касса', () => {
    S().createPlatform(S().galaxies.currentGalaxyId, 'Первая');
    S().setActivePlatform(S().galaxies.platforms[0].id);
    const start = credits();
    build(SMELTER, AT);
    expect(start - credits()).toBeCloseTo(PRICE, 6);
    S().cancelTileJob(AT);
    expect(credits()).toBeCloseTo(start, 6);
    build(SMELTER, AT);
    finishJobs();
    S().removeBuildingAt(AT);
    expect(start - credits()).toBeCloseTo(PRICE * 0.25, 6);
  });
});

describe('возврат — только уплаченное', () => {
  it('поставил — отменил: вернулось ровно столько же', () => {
    const start = credits();
    build(SMELTER, AT);
    S().cancelTileJob(AT);
    expect(credits()).toBeCloseTo(start, 6);
    expect(S().grid.tilePaidCredits?.[KEY]).toBeUndefined();
  });

  it('построил — снёс: 75% уплаченного', () => {
    const start = credits();
    build(SMELTER, AT);
    finishJobs();
    S().removeBuildingAt(AT);
    expect(start - credits()).toBeCloseTo(PRICE * 0.25, 6);
  });

  it('старая клетка — снёс: ни кредита', () => {
    patchGrid({ tiles: { [KEY]: SMELTER }, tilePaidCredits: undefined });
    useGameStore.setState((s) => ({ buildings: s.buildings.map((b) => (b.id === SMELTER ? { ...b, count: 1 } : b)) }));
    const start = credits();
    const ore = S().resources.ore.amount;
    S().removeBuildingAt(AT);
    expect(S().resources.ore.amount.gt(ore)).toBe(true);
    expect(credits()).toBe(start);
  });

  it('множитель подняли после постройки — вернётся доля старой цены', () => {
    build(SMELTER, AT);
    finishJobs();
    const start = credits();
    setMultiplier(50);
    S().removeBuildingAt(AT);
    expect(credits() - start).toBeCloseTo(PRICE * 0.75, 6);
  });

  it('клетка, занятая заново бесплатно, не помнит прошлую оплату', () => {
    patchGrid({ tilePaidCredits: { [KEY]: '5000' } });
    setMultiplier(0);
    const start = credits();
    build(SMELTER, AT);
    finishJobs();
    S().removeBuildingAt(AT);
    expect(credits()).toBe(start);
  });

  it('уплаченное переживает сохранение, а мусор в нём не становится деньгами', () => {
    build(SMELTER, AT);
    finishJobs();
    const saved = JSON.parse(JSON.stringify(serializeGame(S())));
    expect(loadSavePayload(saved).grid!.tilePaidCredits).toEqual({ [KEY]: String(PRICE) });

    saved.grid.tilePaidCredits = { a: 'много', b: -5, c: 'Infinity', d: null, [KEY]: '800' };
    expect(loadSavePayload(saved).grid!.tilePaidCredits).toEqual({ [KEY]: String(PRICE) });
  });
});

/*
 * Уровни старых партий поднимали без записи об оплате, и цена с тех пор менялась: понижение генератора
 * уровня 174 отдавало долю СЕГОДНЯШНЕЙ цены — 792 миллиарда ₡, а с ними миллион QP (bigplan 71, А1).
 */
describe('понижение уровня возвращает кредиты только из уплаченных за улучшения', () => {
  const upgradePriceAt = (level: number) =>
    building(SMELTER).creditCost!.mul(Math.pow(UPGRADE_COST_GROWTH.get(), level)).toNumber();

  it('старая клетка высокого уровня не отдаёт ни кредита', () => {
    patchGrid({ tiles: { [KEY]: SMELTER }, tileLevels: { [KEY]: 174 }, tileUpgradeCredits: undefined });
    const start = credits();
    S().downgradeBuildingAt(AT);
    expect(S().grid.tileLevels?.[KEY]).toBe(173);
    expect(credits()).toBe(start);
  });

  it('улучшил — понизил: доля уплаченного, и второй раз ту же оплату не вернуть', () => {
    patchGrid({ tiles: { [KEY]: SMELTER }, tileLevels: { [KEY]: 5 }, tileUpgradeCredits: undefined });
    S().upgradeBuildingAt(AT);
    finishJobs();
    expect(S().grid.tileLevels?.[KEY]).toBe(6);
    const start = credits();
    S().downgradeBuildingAt(AT);
    expect(credits() - start).toBeCloseTo(upgradePriceAt(5) * DOWNGRADE_REFUND_RATE.get(), 4);
    const after = credits();
    S().downgradeBuildingAt(AT);
    expect(S().grid.tileLevels?.[KEY]).toBe(4);
    expect(credits()).toBe(after);
  });

  it('на платформе — та же запись', () => {
    S().createPlatform(S().galaxies.currentGalaxyId, 'Первая');
    S().setActivePlatform(S().galaxies.platforms[0].id);
    build(SMELTER, AT);
    finishJobs();
    S().upgradeBuildingAt(AT);
    finishJobs();
    const start = credits();
    S().downgradeBuildingAt(AT);
    expect(credits() - start).toBeCloseTo(upgradePriceAt(1) * DOWNGRADE_REFUND_RATE.get(), 4);
  });

  it('снесли и поставили заново — прежняя оплата забыта', () => {
    build(SMELTER, AT);
    finishJobs();
    S().upgradeBuildingAt(AT);
    finishJobs();
    S().removeBuildingAt(AT);
    expect(S().grid.tileUpgradeCredits?.[KEY]).toBeUndefined();
  });

  it('запись переживает сохранение', () => {
    build(SMELTER, AT);
    finishJobs();
    S().upgradeBuildingAt(AT);
    finishJobs();
    const paid = S().grid.tileUpgradeCredits?.[KEY];
    expect(Number(paid)).toBeCloseTo(upgradePriceAt(1), 4);
    const saved = JSON.parse(JSON.stringify(serializeGame(S())));
    expect(loadSavePayload(saved).grid!.tileUpgradeCredits).toEqual({ [KEY]: paid });
  });
});

describe('случайные действия', () => {
  it('кредитов никогда не больше исходного: политики, скидки, множитель, старые клетки', () => {
    let built = 0;
    let refunds = 0;
    for (let seed = 1; seed <= 25; seed++) {
      setTuningOverrides({});
      S().resetGame();
      fund();
      const rnd = seededRng(seed * 6151);
      const pick = <T,>(list: T[]): T => list[Math.floor(rnd() * list.length)];
      const pool = [SMELTER, 'warehouse_mk1', 'battery_mk1'];
      // Половина базы построена до обновления: записей об оплате у неё нет.
      const old = Object.fromEntries(Array.from({ length: 6 }, (_, y) => [`5,${y}`, pick(pool)]));
      patchGrid({ tiles: old, tilePaidCredits: undefined });
      useGameStore.setState((s) => ({
        buildings: s.buildings.map((b) => ({ ...b, count: Object.values(old).filter((id) => id === b.id).length })),
      }));

      const start = credits();
      const log: string[] = [];
      for (let step = 0; step < 60; step++) {
        const before = credits();
        const cells = Object.keys(S().grid.tiles).map((k) => ({ x: Number(k.split(',')[0]), y: Number(k.split(',')[1]) }));
        const at = cells.length ? pick(cells) : AT;
        const roll = rnd();
        if (roll < 0.35) { log.push('построил'); if (build(pick(pool), { x: Math.floor(rnd() * 5), y: Math.floor(rnd() * 6) }) === null) built++; }
        else if (roll < 0.5) { log.push('достроил'); finishJobs(); }
        else if (roll < 0.62) { log.push('отменил'); S().cancelTileJob(at); }
        else if (roll < 0.76) { log.push('снёс'); S().removeBuildingAt(at); }
        else if (roll < 0.82) { log.push('снёс пачку'); S().removeBuildingsAt(cells.filter(() => rnd() < 0.5)); }
        else if (roll < 0.88) { log.push('политики'); setPolicies(pick([[], ['energy_priority'], ['tax_benefits']])); }
        else if (roll < 0.94) { log.push('скидка'); setPrestigeDiscount(pick([0, 5, 10])); }
        else { log.push('множитель'); setMultiplier(pick([0, 0.5, 1, 10])); }
        if (credits() > before) refunds++;
        if (credits() > start * (1 + 1e-12)) {
          throw new Error(`зерно ${seed}, шаг ${step} (${log.slice(-6).join(' → ')}): ${start} → ${credits()}`);
        }
      }
    }
    expect(built).toBeGreaterThan(200);
    expect(refunds).toBeGreaterThan(80);
  }, 60_000);
});
