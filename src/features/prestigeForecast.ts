/**
 * Сколько QP даст престиж через N секунд при нынешних ставках. Считала это одна вкладка «Перезапуск», а срок до
 * порога нужен и «Вознесению» (bigplan 77): прогноз на двух вкладках обязан быть одним.
 */
import { forecastQuantumPointsInput, quantumPointBreakdown, type QuantumPointsInput } from '../core/constants/prestige';
import type { GameState } from '../core/gameTypes';
import { D } from '../core/math/format';
import { baseCreditsPerSecond, currencyProximityMultipliers, poweredMultipliers } from '../core/production/currencyRates';
import { aggregatePolicyEffects } from '../core/production/policyEffects';
import { effectiveDisabledTiles } from '../core/systems/construction';
import { influenceIncome } from '../core/systems/influenceIncome';
import { baseOutputMeter } from '../core/systems/outputMeter';
import { prestigeGainMultiplier, quantumPointsInputOf } from './gameStore';

export interface PrestigeForecast {
  input: QuantumPointsInput;
  multiplier: number;
  /** Вход формулы через столько секунд. */
  inputAt: (seconds: number) => QuantumPointsInput;
  /** QP престижа через столько секунд. */
  at: (seconds: number) => number;
}

export function prestigeForecast(state: GameState): PrestigeForecast {
  const input = quantumPointsInputOf(state);
  const multiplier = prestigeGainMultiplier(state);
  // Ставки валют — как их считает тик и показывает шапка: клетки × соседство × политики × энергия.
  const multipliers = poweredMultipliers(
    currencyProximityMultipliers(
      state.buildings,
      aggregatePolicyEffects(state.politics.activePolicies).buildingTypeMultipliers,
    ),
    state.energyFlow.work,
    state.energyEfficiency,
  );
  const placed = {
    levels: state.grid.tileLevels,
    stopped: effectiveDisabledTiles(state.grid.tileDisabled, state.grid.tileJobs),
  };
  const rates = {
    credits: baseCreditsPerSecond(state.grid.tiles, multipliers, placed),
    // Со всеми множителями — из шага игры, как в шапке.
    researchPoints: D(baseOutputMeter.research),
    // Вместе с мегаструктурами: в седьмой главе они главный источник QP, без них прогноз врал бы вниз.
    influence: D(influenceIncome(state)),
  };
  const inputAt = (seconds: number) => forecastQuantumPointsInput(input, rates, seconds);
  return { input, multiplier, inputAt, at: (seconds) => Math.floor(quantumPointBreakdown(inputAt(seconds)).total * multiplier) };
}
