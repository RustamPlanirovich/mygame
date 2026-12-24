/**
 * Ворота главы в сторе (Scens/19, этап 0.3): престиж — финал главы.
 *
 * Сколько бы QP ни обещала формула, `performPrestige` без пройденных шагов главы — пустой
 * вызов; после них — сброс и награда за главу сверх формулы.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { D } from '../core/math/format';
import { availableScenarioSteps } from '../core/constants/scenario';
import { CHAPTER_CLEAR_QP } from '../core/constants/prestige';

const S = () => useGameStore.getState();

beforeEach(() => {
  S().resetGame();
  useGameStore.setState((s) => ({
    prestige: { ...s.prestige, prestigeCount: 0, availableQuantumPoints: 0, runPeakValuePerSec: D(100) },
  }));
});

describe('престиж заперт, пока глава не пройдена', () => {
  it('с прогрессом, но без шагов главы performPrestige ничего не делает', () => {
    expect(S().calculatePrestigeGain()).toBe(10);
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(0);
    expect(S().prestige.availableQuantumPoints).toBe(0);
  });

  it('последний невыполненный шаг главы всё ещё держит ворота', () => {
    const steps = availableScenarioSteps(0).filter((s) => s.id !== 'endless');
    useGameStore.setState((s) => ({
      scenario: { ...s.scenario, completedIds: steps.slice(0, -1).map((step) => step.id) },
    }));
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(0);
  });

  it('после шагов главы престиж проходит и платит награду за главу сверх формулы', () => {
    useGameStore.setState((s) => ({
      scenario: { ...s.scenario, completedIds: availableScenarioSteps(0).map((step) => step.id) },
    }));
    expect(S().calculatePrestigeGain()).toBe(10 + CHAPTER_CLEAR_QP);
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(1);
    expect(S().prestige.availableQuantumPoints).toBe(10 + CHAPTER_CLEAR_QP);
  });

  it('«открыть всё» ворота не снимает: шаги главы — естественный прогресс, а не подсказка', () => {
    S().unlockAllSections();
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(0);
  });
});
