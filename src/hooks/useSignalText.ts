import { useMemo } from 'react';
import type { ActiveSignal } from '../core/gameTypes';
import { boostIsWasted } from '../core/systems/signalReward';
import { useGameStore } from '../features/gameStore';
import { getSignalRewardDescription } from '../utils/signalHelpers';

/** Что внутри сигнала и стоит ли спешить — одни слова на карточку и на кружок (bigplan 77). Считается раз на сигнал. */
export function useSignalText(signal: ActiveSignal | null): string {
  return useMemo(() => {
    if (!signal) return '';
    const text = getSignalRewardDescription(signal.reward);
    const speeds = signal.reward.type === 'boost' && (signal.reward.productionMultiplier ?? 1) > 1;
    return speeds && boostIsWasted(useGameStore.getState()) ? `${text}. Склады полны: почти ничего не прибавит` : text;
  }, [signal]);
}
