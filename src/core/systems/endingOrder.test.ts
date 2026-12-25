import { describe, expect, it } from 'vitest';
import type { GameState } from '../gameTypes';
import { endingRewardUpgrade } from '../constants/prestige';
import { INITIAL_PRESTIGE } from '../constants/initialState';
import { endingOrder, endingWaits } from './endingOrder';

const FREE = { galaxies: 7, platforms: 50, ships: 200 };

function stateWith({ emperorReady = false, emperorDone = false, claimed = false } = {}): GameState {
  const { galaxies, platforms, ships } = emperorReady ? FREE : { galaxies: 1, platforms: 0, ships: 0 };
  const reward = endingRewardUpgrade('galactic_emperor')!;
  return {
    galaxies: { unlockedGalaxies: Array(galaxies).fill('x'), platforms: Array(platforms).fill({}) },
    fleet: { ships: Array(ships).fill({}) },
    megastructures: { built: {} },
    stats: { contractsCompleted: 0 },
    research: { technologies: {} },
    politics: { activePolicies: [] },
    artifacts: { discovered: [] },
    prestige: { ...INITIAL_PRESTIGE, upgrades: claimed ? { [reward.id]: 1 } : {} },
    endgame: { endings: emperorDone ? { galactic_emperor: { unlocked: true } } : {} },
  } as unknown as GameState;
}

describe('порядок концовок', () => {
  it('без дела «Мегаструктуры» открываются на стройке', () => {
    expect(endingWaits(stateWith())).toBe(false);
    expect(endingWaits(stateWith({ emperorDone: true, claimed: true }))).toBe(false);
  });

  it('готовая к завершению и неполученная награда — первыми', () => {
    const ready = stateWith({ emperorReady: true });
    expect(endingWaits(ready)).toBe(true);
    expect(endingOrder(ready)[0]).toBe('galactic_emperor');

    const reward = stateWith({ emperorDone: true });
    expect(endingWaits(reward)).toBe(true);
    expect(endingOrder(reward)[0]).toBe('galactic_emperor');
  });

  it('полученная концовка уходит в конец', () => {
    expect(endingOrder(stateWith({ emperorDone: true, claimed: true })).slice(-1)).toEqual(['galactic_emperor']);
  });
});
