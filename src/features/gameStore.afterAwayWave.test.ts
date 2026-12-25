/** Под окном «С возвращением!» волна не начинается (bigplan 77): она приходила, пока окно ещё закрывало карту. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WAVE_INTERVAL_SECONDS } from '../core/constants/combatParams';
import { useGameStore } from './gameStore';

const S = () => useGameStore.getState();
const START = 1_800_000_000_000;
let now = START;
const step = (dt: number) => {
  now += dt * 1000;
  S().tick(dt);
};

beforeEach(() => {
  now = START;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  S().resetGame();
  // Срок волны прошёл, пока игрока не было.
  useGameStore.setState((s) => ({ combat: { ...s.combat, nextWaveAt: now - 3600_000 } }));
});
afterEach(() => vi.restoreAllMocks());

it('без отчёта о возвращении просроченная волна начинается сразу', () => {
  step(0.2);
  expect(S().combat.waveEndsAt).toBeGreaterThan(now);
});

it('пока отчёт открыт — волны нет, а после него до неё обычная пауза', () => {
  useGameStore.setState({ offlineMining: { elapsedSeconds: 7 * 86_400, gains: [] } as never });
  for (let i = 0; i < 50; i++) step(0.2);
  expect(S().combat.waveEndsAt).toBeLessThanOrEqual(now);
  expect(S().combat.enemies).toHaveLength(0);

  useGameStore.setState({ offlineMining: null });
  const closed = now;
  step(0.2);
  expect(S().combat.nextWaveAt - closed).toBeGreaterThan(WAVE_INTERVAL_SECONDS.get() * 1000 - 1000);
  expect(S().combat.waveEndsAt).toBeLessThanOrEqual(now);
});
