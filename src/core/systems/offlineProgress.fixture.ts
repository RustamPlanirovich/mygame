/** База без единого здания — для тестов того, что в отсутствии от зданий не зависит. */
import {
  INITIAL_CURRENCY,
  INITIAL_EXPEDITION,
  INITIAL_POLITICS,
  INITIAL_RESOURCES,
  INITIAL_RETENTION,
  INITIAL_SIGNAL_INTERCEPTION,
} from '../constants/initialState';
import type { AwayState, OfflineMiningInput } from './offlineProgress';
import { createOutputMeter } from './outputMeter';

export const AWAY_NOW = 1_800_000_000_000;

export function emptyBaseAway(seconds: number, before: Partial<AwayState> = {}): OfflineMiningInput {
  const state = {
    grid: { width: 10, height: 10, tiles: {}, deposits: {}, buffers: { base: {} } },
    buildings: [],
    resources: INITIAL_RESOURCES,
    politics: INITIAL_POLITICS,
    currency: INITIAL_CURRENCY,
    energySupportShare: 0,
    signalInterception: INITIAL_SIGNAL_INTERCEPTION,
    market: { contracts: [] },
    expedition: INITIAL_EXPEDITION,
    retention: INITIAL_RETENTION,
    ...before,
  } as unknown as AwayState;
  return { before: state, after: state, meter: createOutputMeter(), awayMs: seconds * 1000, now: AWAY_NOW };
}
