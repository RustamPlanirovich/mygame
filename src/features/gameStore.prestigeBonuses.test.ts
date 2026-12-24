/**
 * Улучшения престижа за QP действуют в забеге (bigplan 59).
 *
 * До bigplan 59 множители производства, исследований, расхода энергии, скидка на здания и
 * «Fast Mode» в тик не попадали ни разу: getTotalPrestigeBonuses читался только при сбросе.
 * Панель показывала «Производство ×2,59», а выпуск не менялся. Поэтому проверки здесь —
 * на настоящем тике и настоящем буфере, а не на том, что вернула функция бонусов: она и
 * раньше возвращала правильные числа.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { calculateCost, quantumPointsInputOf, useGameStore } from './gameStore';
import { D } from '../core/math/format';
import type { EndingId, PrestigeUpgradeId } from '../core/gameTypes';

// Престиж начала партии: проверки ниже подменяют его целиком.
const PRESTIGE_AT_START = useGameStore.getState().prestige;

beforeEach(() => {
  useGameStore.setState({ prestige: PRESTIGE_AT_START });
  useGameStore.getState().resetGame();
});

/** Поставить здания на базу (как в gameStore.energyGrid.test.ts) и задать запас энергии. */
const place = (tiles: Record<string, string>, energy = '0', deposits: Record<string, string> = {}) =>
  useGameStore.setState((s) => {
    const counts: Record<string, number> = {};
    for (const id of Object.values(tiles)) counts[id] = (counts[id] ?? 0) + 1;
    return {
      grid: {
        ...s.grid,
        tiles,
        deposits: { ...(s.grid.deposits ?? {}), ...deposits } as typeof s.grid.deposits,
        buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy } },
      },
      buildings: s.buildings.map((b) => ({ ...b, count: counts[b.id] ?? 0 })),
    };
  });

const withUpgrades = (upgrades: Partial<Record<PrestigeUpgradeId, number>>, fastModeEnabled = false) =>
  useGameStore.setState((s) => ({ prestige: { ...s.prestige, upgrades, fastModeEnabled } }));

/** Энергия в буфере базы: именно туда тик пишет выработку и откуда списывает расход. */
const energy = () => D(useGameStore.getState().grid.buffers.base?.energy ?? 0).toNumber();
const research = () => useGameStore.getState().currency.researchPoints.toNumber();
const influence = () => useGameStore.getState().currency.influence.toNumber();

/** Выработка энергии генератором за секунду при заданных улучшениях. */
function generatorOutput(upgrades: Partial<Record<PrestigeUpgradeId, number>>, fastMode = false): number {
  useGameStore.setState({ prestige: PRESTIGE_AT_START });
  useGameStore.getState().resetGame();
  place({ '5,5': 'generator_mk1' });
  withUpgrades(upgrades, fastMode);
  const before = energy();
  useGameStore.getState().tick(1);
  return energy() - before;
}

describe('стартовые улучшения (bigplan 71)', () => {
  const rich = () => useGameStore.setState((s) => ({ prestige: { ...s.prestige, availableQuantumPoints: 100, prestigeCount: 1 } }));
  const currency = () => {
    const { credits, researchPoints, influence: inf } = useGameStore.getState().currency;
    return [credits, researchPoints, inf].map(Number);
  };

  it('до первого здания «Квантовый Стартер» приходит сразу и в QP не считается', () => {
    rich();
    const [credits, points, inf] = currency();
    useGameStore.getState().buyPrestigeUpgrade('quantum_starter');
    expect(currency()).toEqual([credits + 10_000, points + 1000, inf + 500]);
    const input = quantumPointsInputOf(useGameStore.getState());
    expect([input.runCredits, input.researchPoints, input.influence].map(Number)).toEqual([0, 0, 0]);
  });

  it('на начатом забеге бонус ждёт следующего', () => {
    rich();
    place({ '5,5': 'generator_mk1' });
    const before = currency();
    useGameStore.getState().buyPrestigeUpgrade('quantum_starter');
    expect(useGameStore.getState().prestige.upgrades.quantum_starter).toBe(1);
    expect(currency()).toEqual(before);
  });
});

describe('производство', () => {
  it('«Квантовое Производство» 5 ур. поднимает выпуск в 1,1^5 раза', () => {
    const base = generatorOutput({});
    expect(base).toBeGreaterThan(0);
    expect(generatorOutput({ quantum_production: 5 }) / base).toBeCloseTo(Math.pow(1.1, 5), 3);
  });

  it('×2 работает, только когда улучшение куплено И переключатель включён', () => {
    const base = generatorOutput({});
    expect(generatorOutput({ quantum_fast_mode: 1 }, true) / base).toBeCloseTo(2, 3);
    expect(generatorOutput({ quantum_fast_mode: 1 }, false) / base).toBeCloseTo(1, 3);
    // Флаг без покупки (старый сейв, правка вручную) ничего не даёт.
    expect(generatorOutput({}, true) / base).toBeCloseTo(1, 3);
  });

  it('«Имперское Наследие» — +25% только к энергии', () => {
    const base = generatorOutput({});
    expect(generatorOutput({ imperial_legacy: 1 }) / base).toBeCloseTo(1.25, 3);
  });
});

describe('исследования и влияние', () => {
  it('«Квантовые Исследования» и «Божественная Машина» умножают прирост очков', () => {
    const rate = (upgrades: Partial<Record<PrestigeUpgradeId, number>>) => {
      useGameStore.setState({ prestige: PRESTIGE_AT_START });
      useGameStore.getState().resetGame();
      place({ '5,5': 'generator_mk1', '6,5': 'research_center_mk1' }, '500');
      withUpgrades(upgrades);
      const before = research();
      useGameStore.getState().tick(1);
      return research() - before;
    };
    const base = rate({});
    expect(base).toBeGreaterThan(0);
    expect(rate({ quantum_research: 2 }) / base).toBeCloseTo(1.15 * 1.15, 3);
    expect(rate({ divine_machine: 1 }) / base).toBeCloseTo(1.5, 3);
  });

  it('«Просветлённый» удваивает приток влияния', () => {
    const rate = (upgrades: Partial<Record<PrestigeUpgradeId, number>>) => {
      useGameStore.setState({ prestige: PRESTIGE_AT_START });
      useGameStore.getState().resetGame();
      place({ '5,5': 'generator_mk1', '6,5': 'political_center_mk1' }, '500');
      withUpgrades(upgrades);
      const before = influence();
      useGameStore.getState().tick(1);
      return influence() - before;
    };
    const base = rate({});
    expect(base).toBeGreaterThan(0);
    expect(rate({ enlightened_one: 1 }) / base).toBeCloseTo(2, 3);
  });
});

describe('расход энергии', () => {
  /*
   * Здание вне энергосети тик пропускает, поэтому потребитель стоит рядом с генератором, а
   * расход — разность: «генератор один» минус «генератор с потребителем».
   */
  const drain = (upgrades: Partial<Record<PrestigeUpgradeId, number>>) => {
    const alone = generatorOutput(upgrades);
    useGameStore.setState({ prestige: PRESTIGE_AT_START });
    useGameStore.getState().resetGame();
    // Шахта без жилы не работает и энергию не тратит — кладём под неё руду.
    place({ '5,5': 'generator_mk1', '6,5': 'miner_mk1' }, '400', { '6,5': 'ore' });
    withUpgrades(upgrades);
    const before = energy();
    useGameStore.getState().tick(1);
    return alone - (energy() - before);
  };

  it('«Квантовая Энергетика» 10 ур. — расход вдвое меньше, и в балансе шапки тоже', () => {
    const base = drain({});
    expect(base).toBeGreaterThan(0);
    const consumptionBase = useGameStore.getState().energyConsumption.toNumber();
    expect(drain({ quantum_energy: 10 }) / base).toBeCloseTo(0.5, 3);
    expect(useGameStore.getState().energyConsumption.toNumber() / consumptionBase).toBeCloseTo(0.5, 3);
  });

  it('«Идеальность» — здания не тратят энергию вовсе', () => {
    expect(drain({})).toBeGreaterThan(0);
    expect(drain({ quantum_perfect_efficiency: 1 })).toBeCloseTo(0, 9);
  });
});

describe('цена постройки', () => {
  it('«Квантовое Строительство» 5 ур. — та же цена, что и спишется, на 25% ниже', () => {
    // Любое здание с ресурсной ценой: у части стартовых цена только в кредитах.
    const building = () =>
      useGameStore.getState().buildings.find((b) => Object.keys(b.baseCost).length > 0)!;
    const base = calculateCost(building());
    withUpgrades({ quantum_buildings: 5 });
    const discounted = calculateCost(building());
    const keys = Object.keys(base) as (keyof typeof base)[];
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      expect(discounted[k]!.div(base[k]!).toNumber()).toBeCloseTo(0.75, 6);
    }
  });
});

describe('«Квантовый Стартер»: стартовые очки исследований', () => {
  it('не считаются прогрессом забега в формуле QP', () => {
    withUpgrades({ quantum_starter: 2 });
    useGameStore.setState((s) => ({ currency: { ...s.currency, researchPoints: D(2000) } }));
    expect(quantumPointsInputOf(useGameStore.getState()).researchPoints.toNumber()).toBe(0);

    useGameStore.setState((s) => ({ currency: { ...s.currency, researchPoints: D(2500) } }));
    expect(quantumPointsInputOf(useGameStore.getState()).researchPoints.toNumber()).toBe(500);
  });
});

describe('награды за концовки', () => {
  const setEndings = (pastRuns: EndingId[], thisRun: EndingId[] = []) =>
    useGameStore.setState((s) => ({
      prestige: { ...s.prestige, stats: { ...s.prestige.stats, endingsAchieved: pastRuns } },
      endgame: {
        ...s.endgame,
        endings: Object.fromEntries(
          thisRun.map((id) => [id, { id, name: id, description: '', requirements: {}, unlocked: true }]),
        ),
      },
    }));
  const owned = (id: PrestigeUpgradeId) => useGameStore.getState().prestige.upgrades[id] ?? 0;

  it('каждая открывается своей концовкой, а не любой', () => {
    setEndings([], ['liberator']);
    useGameStore.getState().buyPrestigeUpgrade('imperial_legacy');
    useGameStore.getState().buyPrestigeUpgrade('time_loop_master');
    useGameStore.getState().buyPrestigeUpgrade('enlightened_one');
    expect(owned('imperial_legacy')).toBe(0);
    expect(owned('time_loop_master')).toBe(0);
    expect(owned('enlightened_one')).toBe(1);
  });

  it('концовка из прошлого забега тоже открывает награду — престиж её не отнимает', () => {
    setEndings(['galactic_emperor']);
    useGameStore.getState().buyPrestigeUpgrade('imperial_legacy');
    expect(owned('imperial_legacy')).toBe(1);
  });

  it('достигнутая концовка сразу попадает в пожизненный список', () => {
    useGameStore.setState((s) => ({
      stats: { ...s.stats, contractsCompleted: 500 },
      politics: { ...s.politics, activePolicies: [] },
    }));
    useGameStore.getState().achieveEnding('liberator');
    expect(useGameStore.getState().endgame.endings.liberator?.unlocked).toBe(true);
    expect(useGameStore.getState().prestige.stats.endingsAchieved).toEqual(['liberator']);
  });

  it('второй раз не достигается: ни сцены, ни уведомления (bigplan 71)', () => {
    useGameStore.setState((s) => ({ stats: { ...s.stats, contractsCompleted: 500 } }));
    useGameStore.getState().achieveEnding('liberator');
    useGameStore.getState().dismissEndingScene();
    const shown = useGameStore.getState().galaxies.notifications.length;
    useGameStore.getState().achieveEnding('liberator');
    expect(useGameStore.getState().endgame.pendingScene ?? null).toBeNull();
    expect(useGameStore.getState().galaxies.notifications).toHaveLength(shown);
  });

  it('«Квантовая Оптимизация» не продаётся: механики нет', () => {
    useGameStore.setState((s) => ({
      prestige: {
        ...s.prestige,
        availableQuantumPoints: 1000,
        upgrades: { quantum_production: 1, quantum_energy: 1 },
      },
    }));
    useGameStore.getState().buyPrestigeUpgrade('quantum_auto_policies');
    expect(owned('quantum_auto_policies')).toBe(0);
    expect(useGameStore.getState().prestige.availableQuantumPoints).toBe(1000);
  });
});
