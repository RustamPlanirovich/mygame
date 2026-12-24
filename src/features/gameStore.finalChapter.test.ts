/**
 * ПОСЛЕДНЯЯ ГЛАВА И ПЕРЕЗАПУСК (аудит 12.2026, п. 44, 45, 74, 135).
 *
 * Сквозная проверка: с шестого престижа до вознесения можно дойти настоящими действиями, со складом,
 * который у игрока бывает. Раньше здесь был тупик — ни одна мегаструктура не влезала в склад.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { quantumPointsInputOf, useGameStore } from './gameStore';
import { bankFacts, resetRunFinance, useFinanceStore } from './financeStore';
import { useAdvisorStore } from './advisorStore';
import { D } from '../core/math/format';
import { MEGASTRUCTURES } from '../core/constants/megastructures';
import { BASE_ASCENSION_REQUIREMENTS, ascensionRunMultipliers, ascensionStatus } from '../core/constants/ascension';
import { SCENARIO, currentScenarioStep } from '../core/constants/scenario';
import { chapterStepsRemaining, storyPrestigeOf } from '../core/constants/chapters';
import { deserializeGame, serializeGame } from './gameSave';
import { fundingLines, megastructurePrice } from '../core/systems/megastructureFunding';
import { runLossLines } from '../core/systems/runLoss';
import { setTuningOverrides } from '../core/tuning/tuning';
import type { Loan } from '../core/gameTypes.finance';
import type { MegastructureId, ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
const IDS = Object.keys(MEGASTRUCTURES) as MegastructureId[];
/** Склад базы: вчетверо меньше стали, чем просит Кольцо. */
const WAREHOUSE = 1_250_000;
// Часы идут вперёд через все тесты: отметка последней проверки сценария живёт в модуле стора.
let now = new Date('2026-12-24T12:00:00Z').getTime();

const pass = (ms: number) => {
  now += ms;
  vi.setSystemTime(now);
  S().tick(0.05);
};
/** Полный склад и касса — то, что база наработала к очередному взносу. */
const refill = () =>
  useGameStore.setState((s) => {
    const base = { ...s.grid.buffers.base };
    const resources = { ...s.resources };
    for (const r of Object.keys(resources) as ResourceType[]) {
      base[r] = String(WAREHOUSE);
      resources[r] = { ...resources[r], amount: D(WAREHOUSE), max: D(WAREHOUSE) };
    }
    return {
      resources,
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base } },
      currency: { credits: D(5e6), researchPoints: D(1e6), influence: D(5e3) },
    };
  });
const openTech = () =>
  useGameStore.setState((s) => ({
    research: {
      ...s.research,
      technologies: { ...s.research.technologies, megastructures: true, quantum_teleport: true, ai_restoration: true },
    },
  }));
/** Построить взносами; возвращает число заходов. */
const build = (id: MegastructureId): number => {
  let visits = 0;
  while (S().megastructures.constructionQueue.length === 0) {
    if (++visits > 1_000) throw new Error(`${id}: взносы не сходятся`);
    refill();
    S().fundMegastructure(id, megastructurePrice(id));
  }
  pass(MEGASTRUCTURES[id].buildTime * 1000 + 1);
  expect(S().megastructures.built[id]?.active).toBe(true);
  return visits;
};
const seventhChapter = () =>
  useGameStore.setState((s) => ({
    scenario: {
      ...s.scenario,
      completedIds: SCENARIO.filter((step) => step.id !== 'megastructure').map((step) => step.id),
    },
    prestige: { ...s.prestige, prestigeCount: 6, paidChapters: [1, 2, 3, 4, 5, 6] },
    combat: { ...s.combat, nextWaveAt: now + 1e12 },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
  }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  now += 60_000;
  vi.setSystemTime(now);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  S().resetGame();
});
afterEach(() => {
  setTuningOverrides({});
  S().resetGame();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('от шестого престижа до вознесения', () => {
  it('ни одна мегаструктура не влезает в склад, но все строятся взносами', () => {
    openTech();
    seventhChapter();
    for (const id of IDS) {
      const biggest = Math.max(...fundingLines(id).filter((l) => l.key in S().resources).map((l) => l.price.toNumber()));
      if (id !== 'dyson_sphere' && id !== 'dimensional_gate') expect(biggest).toBeGreaterThan(WAREHOUSE);
      expect(build(id)).toBeGreaterThan(1);
    }
    expect(IDS.every((id) => S().megastructures.built[id]?.active)).toBe(true);
  });

  it('другая мегаструктура главу не закрывает, Сфера закрывает', () => {
    openTech();
    seventhChapter();
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(6); // тупик до Сферы

    build('ring_world');
    for (let i = 0; i < 50; i++) pass(1_000);
    expect(chapterStepsRemaining(6, S().scenario.completedIds).map((s) => s.id)).toEqual(['megastructure']);

    build('dyson_sphere');
    for (let i = 0; i < 50; i++) pass(1_000);
    expect(chapterStepsRemaining(6, S().scenario.completedIds)).toEqual([]);

    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(7);
    expect(S().megastructures).toEqual({ funds: {}, built: {}, constructionQueue: [] });
  });

  it('с набранными QP и четырьмя мегаструктурами вознесение открывается и начинает цикл заново', () => {
    openTech();
    seventhChapter();
    build('dyson_sphere');
    for (let i = 0; i < 50; i++) pass(1_000);
    // Влияние мегаструктур — главный источник QP: набираем порог одним честным престижем.
    useGameStore.setState((s) => ({ currency: { ...s.currency, influence: D(2e9) } }));
    S().performPrestige();
    expect(S().prestige.lifetimeQuantumPoints).toBeGreaterThanOrEqual(BASE_ASCENSION_REQUIREMENTS.minQuantumPoints);

    openTech();
    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(0); // мегаструктуры снёс престиж
    for (const id of IDS) build(id);
    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(1);
    expect(S().ascension.ascensionPoints).toBeGreaterThan(0);
    expect(S().prestige.prestigeCount).toBe(0);
    expect(S().megastructures.built).toEqual({});
  });
});

describe('QP этого забега в требовании вознесения (bigplan 72)', () => {
  const pending = () => S().calculatePrestigeGain();
  const buildAll = () => {
    openTech();
    seventhChapter();
    for (const id of IDS) build(id);
  };
  const influence = (amount: number) =>
    useGameStore.setState((s) => ({ currency: { ...s.currency, influence: D(amount) } }));

  it('четыре мегаструктуры строятся один раз: престиж ради очков не нужен', () => {
    buildAll();
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, lifetimeQuantumPoints: 84, availableQuantumPoints: 20 } }));
    influence(1e8);
    expect(pending()).toBeGreaterThan(0);
    expect(S().checkAscensionRequirements()).toBe(false); // ещё не набралось
    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(0);

    influence(1e9);
    const total = 84 + pending();
    expect(total).toBeGreaterThanOrEqual(BASE_ASCENSION_REQUIREMENTS.minQuantumPoints);
    expect(S().checkAscensionRequirements()).toBe(true);
    // Очки вознесения — от той же суммы, а не от 84.
    expect(S().calculateAscensionGain()).toBe(Math.floor(Math.log10(total)));

    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(1);
    expect(S().ascension.stats.totalQuantumPointsEarned).toBe(total);
    // На счёт они не приходят и второй раз не считаются.
    expect(S().prestige).toMatchObject({ lifetimeQuantumPoints: 0, availableQuantumPoints: 0, prestigeCount: 0 });
    expect(pending()).toBe(0);
    expect(S().ascension.ascensionPoints).toBe(5);
    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(1);
  });

  it('концовка текущего забега входит в сумму один раз, а престиж зачисляет ровно обещанное', () => {
    buildAll();
    influence(1e7);
    const before = pending();
    useGameStore.setState((s) => ({
      endgame: { ...s.endgame, endings: { digital_god: { id: 'digital_god', unlocked: true } } as never },
    }));
    expect(pending() - before).toBe(Math.floor(200 * 0.92 ** 6));

    const promised = pending();
    for (let i = 0; i < 50; i++) pass(1_000); // закрыть шаг главы
    influence(1e7);
    const { quantumPoints } = ascensionStatus(S());
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(7);
    expect(S().prestige.lifetimeQuantumPoints).toBe(quantumPoints.have);
    expect(quantumPoints.have).toBeGreaterThanOrEqual(promised);
    expect(ascensionStatus(S()).quantumPoints).toMatchObject({ earned: quantumPoints.have, pending: 0 });
  });

  it('песочница не добавляет к сумме ничего', () => {
    buildAll();
    influence(1e12);
    useGameStore.setState((s) => ({ maps: { ...s.maps, currentMapId: 'map_creative' } }));
    expect(ascensionStatus(S()).quantumPoints).toMatchObject({ have: 0, pending: 0, met: false });
    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(0);
  });
});

describe('улучшения за Ascension Points (п. 74)', () => {
  it('покупаются, действуют и не уводят очки в минус', () => {
    useGameStore.setState((s) => ({ ascension: { ...s.ascension, ascensionPoints: 3 } }));
    S().buyAscensionUpgrade('production_ascension');
    S().buyAscensionUpgrade('production_ascension');
    expect(S().ascension.ascensionPoints).toBe(1);
    expect(S().ascension.upgrades).toEqual({ production_ascension: 1 });
    expect(ascensionRunMultipliers(S().ascension).globalProduction).toBeCloseTo(1.05, 9);

    S().buyAscensionUpgrade('quantum_boost');
    expect(S().ascension.ascensionPoints).toBe(0);
    expect(ascensionRunMultipliers(S().ascension).qpGain).toBeCloseTo(1.1, 9);
  });
});

describe('банк и долги при перезапуске (п. 135)', () => {
  const loan = (balance: number): Loan =>
    ({ id: 'l1', status: 'active', remainingBalance: String(balance), principal: String(balance) }) as unknown as Loan;
  const bankWith = (balance: number, savings: number, debt = 0) =>
    useFinanceStore.setState((s) => ({
      bank: { ...s.bank, balance: String(balance), savingsBalance: String(savings) },
      loans: debt > 0 ? [loan(debt)] : [],
    }));
  const allSteps = () =>
    useGameStore.setState((s) => ({ scenario: { ...s.scenario, completedIds: SCENARIO.map((step) => step.id) } }));
  const empty = () => {
    const bank = bankFacts();
    return bank.account.add(bank.savings).add(bank.investments).add(bank.debt).toNumber();
  };

  it('престиж обнуляет счёт, вклад и долг, советник и культура остаются', () => {
    allSteps();
    bankWith(1_000, 2_000, 300);
    useAdvisorStore.setState((s) => ({ advisor: { ...s.advisor, tier: 'basic' } }));
    useGameStore.setState((s) => ({ culture: { ...s.culture, currentLevel: 4 } }));
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(1);
    expect(empty()).toBe(0);
    expect(useAdvisorStore.getState().advisor.tier).toBe('basic');
    expect(S().culture.currentLevel).toBe(4);
  });

  it('несостоявшийся престиж банк не трогает', () => {
    bankWith(1_000, 2_000);
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(0);
    expect(empty()).toBe(3_000);
  });

  it('сброс финансов забега: счёт, вклад, долг, акции и паи — пусто, советник остаётся', () => {
    bankWith(1_000, 2_000, 300);
    useFinanceStore.setState({
      positions: [{ currentValue: '700' }] as never,
      fundInvestments: [{ currentValue: '40' }] as never,
    });
    expect(empty()).toBe(4_040);
    useAdvisorStore.setState((s) => ({ advisor: { ...s.advisor, tier: 'basic' } }));
    const credits = S().currency.credits;
    resetRunFinance();
    expect(empty()).toBe(0);
    const { loans, positions, fundInvestments } = useFinanceStore.getState();
    expect([loans, positions, fundInvestments]).toEqual([[], [], []]);
    expect(useAdvisorStore.getState().advisor.tier).toBe('basic');
    // Касса базы — не финансы: её обнуляет сам перезапуск.
    expect(S().currency.credits.eq(credits)).toBe(true);
  });

  it('с «Творческой» планеты деньги через банк не вынести', () => {
    allSteps();
    useGameStore.setState((s) => ({ maps: { ...s.maps, currentMapId: 'map_creative' } }));
    bankWith(5_000_000, 5_000_000);
    S().performPrestige('map_crash_site');
    expect(S().maps.currentMapId).toBe('map_crash_site');
    // Про prestigeCount нарочно молчим: вырос он или нет, банк обязан быть пуст.
    expect(empty()).toBe(0);
  });

  it('шаги пройдены, но QP ноль — перезапуска нет, и банк цел', () => {
    allSteps();
    bankWith(1_000, 2_000);
    // После вознесения пустой забег за главу не платит (п. 45) — вот и ноль при закрытых шагах.
    useGameStore.setState((s) => ({ ascension: { ...s.ascension, ascensionCount: 1 } }));
    expect(S().calculatePrestigeGain()).toBe(0);
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(0);
    expect(empty()).toBe(3_000);
  });

  it('вознесение обнуляет, несостоявшееся — нет', () => {
    bankWith(500, 0);
    S().performAscension();
    expect(empty()).toBe(500);

    useGameStore.setState((s) => ({
      prestige: { ...s.prestige, prestigeCount: 6, lifetimeQuantumPoints: 1_000_000 },
      megastructures: {
        ...s.megastructures,
        built: Object.fromEntries(IDS.map((id) => [id, { completedAt: 1, buildProgress: 100, active: true }])),
      },
    }));
    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(1);
    expect(empty()).toBe(0);
  });

  it('новый круг начинается с первой цели и проходит главы заново (bigplan 71)', () => {
    allSteps();
    useGameStore.setState((s) => ({
      stats: { ...s.stats, contractsCompleted: 30 },
      culture: { ...s.culture, currentLevel: 4 },
      prestige: { ...s.prestige, prestigeCount: 6, lifetimeQuantumPoints: 1_000_000 },
      megastructures: {
        ...s.megastructures,
        built: Object.fromEntries(IDS.map((id) => [id, { completedAt: 1, buildProgress: 100, active: true }])),
      },
    }));
    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(1);
    expect(currentScenarioStep(storyPrestigeOf(S()), S().scenario.completedIds)?.id).toBe('energy');

    // Цепочка живая: первый генератор закрывает первый шаг и платит за него один раз.
    useGameStore.setState((s) => ({ grid: { ...s.grid, tiles: { ...s.grid.tiles, '1,1': 'generator_mk1' } } }));
    for (let i = 0; i < 5; i++) pass(1_000);
    expect(S().scenario.completedIds).toEqual(['energy']);
    // Старые контракты шаг новой главы не закрывают, а уровень культуры не перескакивает через главы.
    expect(S().scenario.chapterStart?.contracts).toBe(30);

    const reloaded = deserializeGame(JSON.parse(JSON.stringify(serializeGame(S()))));
    expect(reloaded.scenario.completedIds).toEqual(['energy']);
  });

  it('сейв, вознёсшийся раньше, при загрузке тоже получает цель (bigplan 71)', () => {
    allSteps();
    useGameStore.setState((s) => ({ ascension: { ...s.ascension, ascensionCount: 1 } }));
    const loaded = deserializeGame(JSON.parse(JSON.stringify(serializeGame(S()))));
    expect(currentScenarioStep(0, loaded.scenario.completedIds)?.id).toBe('energy');
  });

  it('взятое в банке взаймы не становится QP', () => {
    useGameStore.setState((s) => ({ currency: { ...s.currency, credits: s.currency.credits.add(600_000) } }));
    const own = quantumPointsInputOf(S()).runCredits.toNumber();
    // Кредит зачислен на счёт базы, долг лежит в банке: прогресс забега тот же.
    useGameStore.setState((s) => ({ currency: { ...s.currency, credits: s.currency.credits.add(500_000) } }));
    bankWith(0, 0, 500_000);
    expect(quantumPointsInputOf(S()).runCredits.toNumber()).toBe(own);
  });

  it('экран называет суммы: банк, долг, мегаструктуры и взносы', () => {
    const lines = runLossLines({
      bank: { account: D(1_000), savings: D(0), investments: D(70), debt: D(30) },
      run: { ...S(), megastructures: {
        built: { dyson_sphere: { completedAt: 1, buildProgress: 100, active: true } },
        constructionQueue: [{ megastructureId: 'ring_world', startedAt: 1, duration: 2 }],
        funds: { ring_world: { steel: D(9) }, dimensional_gate: { influence: D(12) } },
      } },
    });
    const text = lines.join('\n');
    expect(text).toContain('счёт 1');
    expect(text).not.toContain('вклад');
    expect(text).toContain('акции и паи 70');
    expect(text).toMatch(/долг 30.* спишется/);
    expect(text).toContain('Сфера Дайсона, Кольцо-Мир (строится)');
    expect(text).toMatch(/взносы, Врата между Измерениями: Влияние 12/);
    expect(text).not.toContain('взносы, Кольцо-Мир');
    expect(runLossLines({
      bank: { account: D(0), savings: D(0), investments: D(0), debt: D(0) },
      run: { ...S(), megastructures: { built: {}, constructionQueue: [], funds: {} } },
    })).toEqual([]);
  });
});
