/**
 * Перезапуск «на сейчас»: собирает из сторов то, что ядру взять негде, и отдаёт готовые три блока (bigplan 73).
 *
 * Вкладка и окно вопроса обязаны называть одно и то же, поэтому банк, советник и множитель QP берутся
 * здесь, а не у каждого экрана по-своему. Что в списках — `core/systems/restartSummary.ts`.
 */
import type { MapId } from '../core/gameTypes.maps';
import {
  ascensionSummary,
  prestigeSummary,
  sandboxExitSummary,
  type RestartSummary,
} from '../core/systems/restartSummary';
import { runLossLines } from '../core/systems/runLoss';
import { useAdvisorStore } from './advisorStore';
import { bankFacts } from './financeStore';
import { prestigeGainMultiplier, quantumPointsInputOf, useGameStore } from './gameStore';
import { getSaveSession } from './saveRevision';

/** Общее для всех трёх: суммы — на момент вызова, а не на момент отрисовки. */
const factsNow = () => {
  const state = useGameStore.getState();
  return {
    state,
    losses: runLossLines({ bank: bankFacts(), run: state }),
    hasAdvisor: useAdvisorStore.getState().advisor.tier !== 'none',
  };
};

export function prestigeSummaryNow(target: MapId | undefined): RestartSummary {
  const facts = factsNow();
  return prestigeSummary({
    ...facts,
    target,
    points: quantumPointsInputOf(facts.state),
    multiplier: prestigeGainMultiplier(facts.state),
    fromFile: getSaveSession().fileRun !== null,
  });
}

export const sandboxExitSummaryNow = (target: MapId): RestartSummary => sandboxExitSummary({ ...factsNow(), target });

export const ascensionSummaryNow = (): RestartSummary => {
  const facts = factsNow();
  return ascensionSummary({ ...facts, gain: facts.state.calculateAscensionGain() });
};
