/**
 * Снос улучшенного здания = понижение до первого уровня + снос (bigplan 72).
 *
 * Снос отдавал только долю постройки, а «Понизить» перед ним — ещё и долю улучшений: знающий о двух
 * кнопках получал за то же здание больше. Проверяется само равенство на настоящих действиях стора,
 * а не формула: разойтись могут и ставка, и запись об уплаченном, и округление.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { demolitionCostOf, demolitionOptionsOf, useGameStore } from './gameStore';
import { D } from '../core/math/format';
import { DOWNGRADE_REFUND_RATE, UPGRADE_COST_GROWTH, type TileJobs } from '../core/systems/construction';
import { activeGridOf } from '../core/systems/activeGrid';
import { demolishMessage } from '../core/systems/confirmTexts';
import { planDemolition } from '../core/systems/demolition';
import { seededRng } from '../core/math/seededRng';
import { availableScenarioSteps } from '../core/constants/scenario';
import { setTuningOverrides } from '../core/tuning/tuning';
import type { GameState, GridCoord, GridState, ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
const SMELTER = 'steel_smelter_mk1';
const MINER = 'miner_mk1';
const AT = { x: 0, y: 0 };
const keyOf = ({ x, y }: GridCoord) => `${x},${y}`;
const RES = ['ore', 'energy', 'copper', 'steel', 'carbon', 'ice'] as ResourceType[];

/** Всё, чем платят и что возвращают: склад базы и кредиты. */
const wealth = () => [S().currency.credits, ...RES.map((r) => S().resources[r].amount)].map((v) => v.toNumber());
const gain = (act: () => void) => {
  const before = wealth();
  act();
  return wealth().map((v, i) => v - before[i]);
};

function fund() {
  useGameStore.setState((s) => {
    const resources = { ...s.resources };
    const base: Partial<Record<ResourceType, string>> = {};
    for (const res of Object.keys(resources) as ResourceType[]) {
      resources[res] = { ...resources[res], max: D(1e9), amount: D(1e6) };
      base[res] = '1000000';
    }
    return {
      resources,
      grid: { ...s.grid, buffers: { base } },
      currency: { ...s.currency, credits: D(1e7), influence: D(1e9) },
      research: {
        ...s.research,
        technologies: { ...s.research.technologies, defense_systems: true },
        // Вместимость шаг считает заново: без улучшения складов она вернулась бы к тысяче, и возврат не влез бы.
        levels: { ...s.research.levels, storage_caps: 1e6 },
      },
      randomEvents: { ...s.randomEvents, eventsEnabled: false },
      scenario: { ...s.scenario, completedIds: availableScenarioSteps(1e6).map((step) => step.id) },
      combat: { ...s.combat, nextWaveAt: 9e15 },
    };
  });
}

/** Закрыть все работы шагом нулевой длины: база при этом ничего не производит. */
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

const patchActive = (patch: Partial<GridState>) =>
  useGameStore.setState((s) => {
    const { kind, grid } = activeGridOf(s);
    const next = { ...grid, ...patch };
    if (kind === 'base') return { grid: next };
    return {
      galaxies: {
        ...s.galaxies,
        platforms: s.galaxies.platforms.map((p) => (p.id === s.galaxies.activePlatformId ? { ...p, grid: next } : p)),
      },
    };
  });

function buildAt(id: string, pos: GridCoord, level: number) {
  S().selectBuild(id);
  expect(S().placeSelectedBuildAt(pos)).toBeNull();
  finishJobs();
  for (let l = 1; l < level; l++) {
    S().upgradeBuildingAt(pos);
    finishJobs();
  }
  expect(activeGridOf(S()).grid.tileLevels?.[keyOf(pos)] ?? 1).toBe(level);
}

/** Одно и то же начало — два пути. Возвращает, что принёс каждый. */
function bothWays(prepare: () => void, cells: GridCoord[]) {
  const from: GameState = S();
  prepare();
  const ready: GameState = S();
  const direct = gain(() => S().removeBuildingsAt(cells));
  useGameStore.setState(ready, true);
  const around = gain(() => {
    for (const pos of cells) while ((activeGridOf(S()).grid.tileLevels?.[keyOf(pos)] ?? 1) > 1) S().downgradeBuildingAt(pos);
    S().removeBuildingsAt(cells);
  });
  useGameStore.setState(from, true);
  return { direct, around };
}

function expectEqual({ direct, around }: { direct: number[]; around: number[] }) {
  // Полный склад проглотил бы оба возврата, и равенство ничего не доказывало бы.
  expect(direct[RES.indexOf('ore') + 1]).toBeGreaterThan(0);
  direct.forEach((value, i) => expect(value, i === 0 ? 'кредиты' : RES[i - 1]).toBeCloseTo(around[i], 4));
}

const onPlatform = () => {
  S().createPlatform(S().galaxies.currentGalaxyId, 'Первая');
  S().setActivePlatform(S().galaxies.platforms[0].id);
};

beforeEach(() => {
  setTuningOverrides({});
  S().resetGame();
  fund();
});
afterEach(() => setTuningOverrides({}));

describe.each([
  ['база', () => {}],
  ['платформа', onPlatform],
])('%s: оба пути дают поровну', (_name, open) => {
  beforeEach(open);

  it('здание четвёртого уровня, и улучшения в возврате есть', () => {
    const smelter = S().buildings.find((b) => b.id === SMELTER)!;
    const paths = bothWays(() => buildAt(SMELTER, AT, 4), [AT]);
    expectEqual(paths);
    const g = UPGRADE_COST_GROWTH.get();
    const credits = smelter.creditCost!.toNumber() * (0.75 + (g + g ** 2 + g ** 3) * DOWNGRADE_REFUND_RATE.get());
    expect(paths.direct[0]).toBeCloseTo(credits, 4);
  });

  it('старые уровни без записи: ресурсы одинаковые, кредитов за улучшения нет ни там, ни там', () => {
    const paths = bothWays(() => {
      buildAt(SMELTER, AT, 1);
      patchActive({ tileLevels: { [keyOf(AT)]: 12 }, tileUpgradeCredits: undefined });
    }, [AT]);
    expectEqual(paths);
    expect(paths.direct[0]).toBeCloseTo(800 * 0.75, 4);
    expect(paths.direct[RES.indexOf('ore') + 1]).toBeGreaterThan(0);
  });

  it('запись меньше и больше сегодняшней цены уровней', () => {
    for (const paid of ['100', '1000000']) {
      const paths = bothWays(() => {
        buildAt(SMELTER, AT, 5);
        patchActive({ tileUpgradeCredits: { [keyOf(AT)]: paid } });
      }, [AT]);
      expectEqual(paths);
    }
  });

  it('массовый снос разных зданий и уровней', () => {
    const cells = [AT, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }];
    expectEqual(bothWays(() => {
      buildAt(SMELTER, cells[0], 3);
      buildAt(SMELTER, cells[1], 1);
      buildAt('warehouse_mk1', cells[2], 2);
      buildAt(SMELTER, cells[3], 6);
    }, cells));
  });

  it('правка ставки в редакторе доходит до обоих путей', () => {
    for (const rate of [0, 0.8, 1]) {
      setTuningOverrides({ [DOWNGRADE_REFUND_RATE.key]: rate });
      expectEqual(bothWays(() => buildAt(SMELTER, AT, 3), [AT]));
    }
  });

  it('показанный возврат равен начисленному, и текст называет улучшения', () => {
    buildAt(SMELTER, AT, 4);
    // Ровно этот вызов делают инспектор и панель выделения.
    const plan = planDemolition([keyOf(AT)], activeGridOf(S()).grid.tiles, S().buildings, demolitionCostOf, demolitionOptionsOf(S()));
    const got = gain(() => S().removeBuildingAt(AT));
    expect(got[0]).toBeCloseTo(plan.refundCredits.toNumber(), 4);
    RES.forEach((r, i) => expect(got[i + 1], r).toBeCloseTo(plan.refund[r]?.toNumber() ?? 0, 4));
    expect(plan.upgraded).toEqual({ count: 1, rate: 0.5 });
    const text = demolishMessage({ name: 'Плавильня', level: 4, evolution: 0, refund: plan.refund, refundCredits: plan.refundCredits });
    expect(text).toContain('улучшениями до 4 уровня: за них — 50%');
    expect(text).not.toContain('без возврата');
  });
});

it('руина: доля прежняя, одна на постройку и улучшения', () => {
  buildAt(SMELTER, AT, 1);
  const { tiles } = S().grid;
  const plan = (level: number) =>
    planDemolition([keyOf(AT)], tiles, S().buildings, demolitionCostOf, {
      ...demolitionOptionsOf(S()), tileLevels: { [keyOf(AT)]: level }, isRuined: () => true, ruinRefundRate: 0.25,
    });
  const ore = S().buildings.find((b) => b.id === SMELTER)!.baseCost.ore!.toNumber();
  expect(plan(1).refund.ore!.toNumber()).toBeCloseTo(ore * 0.25, 6);
  expect(plan(3).refund.ore!.toNumber()).toBeCloseTo(ore * (1 + 1.15 + 1.15 ** 2) * 0.25, 6);
  expect(plan(3).upgraded.count).toBe(0);
});

it('«поставил — улучшил — снёс» всегда в минус, под любыми политиками', () => {
  const rnd = seededRng(72);
  const policies: string[][] = [[], ['tax_benefits'], ['energy_priority'], ['tax_benefits', 'energy_priority']];
  for (let i = 0; i < 40; i++) {
    useGameStore.setState((s) => ({
      politics: { ...s.politics, activePolicies: policies[Math.floor(rnd() * policies.length)] as typeof s.politics.activePolicies },
    }));
    const id = rnd() < 0.5 ? SMELTER : MINER;
    const start = wealth();
    S().selectBuild(id);
    if (S().placeSelectedBuildAt(AT) !== null) continue;
    finishJobs();
    if (rnd() < 0.5) S().maxUpgradeBuildingAt(AT);
    else S().upgradeBuildingAt(AT);
    if (rnd() < 0.7) finishJobs();
    useGameStore.setState((s) => ({ politics: { ...s.politics, activePolicies: [] } }));
    S().removeBuildingAt(AT);
    const end = wealth();
    end.forEach((value, k) => expect(value, k === 0 ? 'кредиты' : RES[k - 1]).toBeLessThanOrEqual(start[k] + 1e-6));
    expect(end[0]).toBeLessThan(start[0]);
  }
});
