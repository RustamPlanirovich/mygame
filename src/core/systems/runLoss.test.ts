import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import {
  INITIAL_AEGIS, INITIAL_FLEET, INITIAL_GALAXIES, INITIAL_INTERGALACTIC_LOGISTICS, INITIAL_MEGASTRUCTURES, INITIAL_META,
  INITIAL_POLITICS, INITIAL_PRODUCTION_MATRIX, INITIAL_RESEARCH, INITIAL_STAR_CHART,
} from '../constants/initialState';
import type { QuantumPointsInput } from '../constants/prestige';
import { bankPoints, runLossLines, type RunLossFacts } from './runLoss';

const empty: RunLossFacts = {
  bank: { account: D(0), savings: D(0), investments: D(0), debt: D(0) },
  run: {
    megastructures: INITIAL_MEGASTRUCTURES,
    galaxies: INITIAL_GALAXIES,
    fleet: INITIAL_FLEET,
    intergalacticLogistics: INITIAL_INTERGALACTIC_LOGISTICS,
    currency: { credits: D(0), researchPoints: D(0), influence: D(0) },
    politics: INITIAL_POLITICS,
    meta: INITIAL_META,
    productionMatrix: INITIAL_PRODUCTION_MATRIX,
    aegis: INITIAL_AEGIS,
    starChart: INITIAL_STAR_CHART,
    research: INITIAL_RESEARCH,
    grid: { tiles: {}, tileEvolutionLevels: {} } as unknown as RunLossFacts['run']['grid'],
  },
};
const withRun = (run: object): RunLossFacts => ({ ...empty, run: { ...empty.run, ...run } as RunLossFacts['run'] });

describe('что сгорит при перезапуске (bigplan 71)', () => {
  it('у свежего забега терять нечего', () => {
    expect(runLossLines(empty)).toEqual([]);
  });

  it('называет космос, влияние, политики и прокачку ядра — с числами и в верном склонении', () => {
    const lines = runLossLines(withRun({
      galaxies: {
        ...INITIAL_GALAXIES,
        unlockedGalaxies: [...INITIAL_GALAXIES.unlockedGalaxies, 'galaxy_2', 'galaxy_3'],
        platforms: [{}],
      },
      fleet: { ...INITIAL_FLEET, ships: Array(5).fill({}), buildQueue: [{}] },
      intergalacticLogistics: { ...INITIAL_INTERGALACTIC_LOGISTICS, caravans: [{}, {}], upgrades: { speed: 2, capacity: 1, defense: 0 } },
      currency: { credits: D(0), researchPoints: D(0), influence: D(267) },
      politics: { ...INITIAL_POLITICS, activePolicies: ['a', 'b'] },
      meta: { ...INITIAL_META, blueprints: D(12) },
      aegis: { levels: { ...INITIAL_AEGIS.levels, encryption: 1 } },
      starChart: { levels: { ...INITIAL_STAR_CHART.levels, subspace: 1 } },
    }));
    expect(lines).toEqual([
      'галактики: 2 открытые, кроме стартовой',
      'платформы: 1 со всеми постройками',
      'флот: 5 кораблей и ещё 1 на верфи',
      'караваны: 3 уровня улучшений и 2 в пути вместе с грузом',
      'влияние: 267',
      'политики: 2 действующие',
      'ядро ИКАРа: 2 уровня улучшений, 12 деталей матрицы',
    ]);
  });

  it('называет улучшения ИИ и эволюцию: их тоже покупали (bigplan 77)', () => {
    const levels = Object.fromEntries(Object.keys(INITIAL_RESEARCH.levels).map((id, i) => [id, i < 2 ? 3 : 0]));
    expect(runLossLines(withRun({
      research: { ...INITIAL_RESEARCH, levels },
      // Запись снесённого здания не в счёт: терять там уже нечего.
      grid: { tiles: { '1,1': 'mine', '2,1': 'mine' }, tileEvolutionLevels: { '1,1': 1, '2,1': 0, '9,9': 2 } },
    }))).toEqual(['эволюция: 1 здание, оплаченная ступень не вернётся', 'ядро ИКАРа: 6 уровней улучшений']);
  });
});

describe('стоит ли выводить деньги из банка перед престижем (bigplan 71)', () => {
  const input = (runCredits: number): QuantumPointsInput => ({
    runCredits: D(runCredits), researchPoints: D(0), influence: D(0), megastructuresBuilt: 0, endingsAchieved: 0, prestigeCount: 0,
  });

  it('совет — только когда вывод добавит хотя бы одно очко: 1 QP за 500 000 ₡', () => {
    expect(bankPoints(input(100_000), input(140_000), 1)).toBe(0);
    expect(bankPoints(input(400_000), input(600_000), 1)).toBe(1);
    expect(bankPoints(input(0), input(5_000_000), 2)).toBe(20);
  });
});
