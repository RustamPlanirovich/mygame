import { describe, expect, it } from 'vitest';
import { INITIAL_COMBAT } from '../constants/initialState';
import { settleFutureWave } from './futureWave';

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const combat = { ...INITIAL_COMBAT, waveEndsAt: NOW + 4 * HOUR + 20_000, nextWaveAt: NOW + 4 * HOUR + 90_000, nextSpawnAt: NOW + 4 * HOUR + 2_000, lastDamageAt: 0 };

describe('сроки боя из партии, записанной со спешащими часами', () => {
  it('волна идёт столько, сколько ей оставалось, а не четыре часа', () => {
    expect(settleFutureWave(combat, NOW + 4 * HOUR, NOW)).toMatchObject({
      waveEndsAt: NOW + 20_000,
      nextWaveAt: NOW + 90_000,
      nextSpawnAt: NOW + 2_000,
      lastDamageAt: 0,
    });
  });

  it('обычную партию и мирную карту с далёкой волной не трогает', () => {
    const peaceful = { ...combat, waveEndsAt: 0, nextWaveAt: NOW + 999_999_999 };
    expect(settleFutureWave(peaceful, NOW - HOUR, NOW)).toBe(peaceful);
    expect(settleFutureWave(combat, NOW + 30_000, NOW)).toBe(combat);
  });
});
