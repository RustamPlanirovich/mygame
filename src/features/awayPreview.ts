/**
 * «Если уйти сейчас» для экранов (bigplan 77): прогноз по живой базе, пока экран открыт.
 *
 * Расчёт — тот же, что оплатит отлучку, и на большой базе стоит десятки миллисекунд, поэтому не каждый шаг, а раз в
 * несколько секунд.
 */
import { useEffect, useState } from 'react';
import { DEMON_BALANCE } from '../core/constants/progression';
import { forecastAway, type AwayForecast } from '../core/systems/awayForecast';
import { baseOutputMeter } from '../core/systems/outputMeter';
import { guildBoostsOf, useGameStore } from './gameStore';

const REFRESH_MS = 8_000;

/** @param withNightShift считать с «Ночной сменой», даже если она выключена: её карточка показывает, что она даст. */
function previewAway(withNightShift: boolean): AwayForecast | null {
  const state = useGameStore.getState();
  try {
    return forecastAway(state, baseOutputMeter, Date.now(), {
      guildBoosts: guildBoostsOf(state),
      ...(withNightShift || state.demons.active.night_shift
        ? { nightShift: { rentPerSecond: DEMON_BALANCE.NIGHT_SHIFT_ENERGY_PER_SECOND, efficiency: DEMON_BALANCE.NIGHT_SHIFT_EFFICIENCY } }
        : {}),
    });
  } catch (e) {
    // Прогноз — подсказка: из-за него «Склад» закрываться не должен.
    console.warn('[offline] прогноз отлучки не посчитан', e);
    return null;
  }
}

export function useAwayPreview(open: boolean, withNightShift = false): AwayForecast | null {
  const [preview, setPreview] = useState<AwayForecast | null>(null);
  useEffect(() => {
    if (!open) return;
    const refresh = () => setPreview(previewAway(withNightShift));
    refresh();
    const id = window.setInterval(refresh, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [open, withNightShift]);
  return open ? preview : null;
}
