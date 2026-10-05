/**
 * Цена открытия галактик (AGENT_SCENARIO_IMPLEMENTATION, P1.1; bigplan 59).
 *
 * Раньше стор открывал галактику без цены и даже без технологии, а карта требовала «1000
 * влияния», которые не списывала. Чистая проверка — здесь, списание — на настоящем сторе.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { GALAXIES, galaxyUnlockBlock, galaxyUnlockCost } from '../core/constants/galaxies';
import { useGameStore } from './gameStore';
import { D } from '../core/math/format';
import type { GalaxyId } from '../core/gameTypes';

const G1: GalaxyId = 'galaxy_1_nebula_beginning';
const G2: GalaxyId = 'galaxy_2_gas_giants';

describe('данные', () => {
  it('стартовая галактика бесплатна, у остальных цена положительна и растёт по порядку', () => {
    expect(galaxyUnlockCost(G1)).toEqual({ credits: 0, influence: 0 });
    const ids = (Object.keys(GALAXIES) as GalaxyId[]).filter((id) => id !== G1);
    let prev = { credits: 0, influence: 0 };
    for (const id of ids) {
      const cost = galaxyUnlockCost(id);
      expect(cost.credits, id).toBeGreaterThan(prev.credits);
      expect(cost.influence, id).toBeGreaterThan(prev.influence);
      prev = cost;
    }
  });
});

describe('galaxyUnlockBlock', () => {
  const rich = { credits: D(1e9), influence: D(1e9) };

  it('открытая — «уже открыта», без технологии — «нужна технология»', () => {
    expect(galaxyUnlockBlock(G1, { unlockedGalaxies: [G1], technologies: {}, ...rich })).toEqual({ kind: 'unlocked' });
    expect(galaxyUnlockBlock(G2, { unlockedGalaxies: [G1], technologies: {}, ...rich })).toEqual({
      kind: 'technology',
      technology: 'gas_exploration',
    });
  });

  it('технология есть, денег мало — называет недостачу точно', () => {
    const cost = galaxyUnlockCost(G2);
    expect(
      galaxyUnlockBlock(G2, {
        unlockedGalaxies: [G1],
        technologies: { gas_exploration: true },
        credits: D(cost.credits - 100),
        influence: D(cost.influence),
      }),
    ).toEqual({ kind: 'funds', missingCredits: 100, missingInfluence: 0 });
  });

  it('технология и деньги есть — можно', () => {
    expect(
      galaxyUnlockBlock(G2, { unlockedGalaxies: [G1], technologies: { gas_exploration: true }, ...rich }),
    ).toBeNull();
  });
});

describe('unlockGalaxy в сторе', () => {
  const cost = galaxyUnlockCost(G2);
  const setup = (credits: number, influence: number, tech = true) =>
    useGameStore.setState((s) => ({
      currency: { ...s.currency, credits: D(credits), influence: D(influence) },
      research: { ...s.research, technologies: { ...s.research.technologies, gas_exploration: tech } },
    }));
  const get = () => useGameStore.getState();

  beforeEach(() => {
    useGameStore.getState().resetGame();
  });

  it('списывает цену и открывает галактику; повторный вызов не списывает второй раз', () => {
    setup(cost.credits + 10, cost.influence + 5);
    get().unlockGalaxy(G2);
    expect(get().galaxies.unlockedGalaxies).toContain(G2);
    expect(get().currency.credits.toNumber()).toBe(10);
    expect(get().currency.influence.toNumber()).toBe(5);

    get().unlockGalaxy(G2);
    expect(get().currency.credits.toNumber()).toBe(10);
    expect(get().galaxies.unlockedGalaxies.filter((id) => id === G2)).toHaveLength(1);
  });

  it('денег не хватает — ничего не открыто и не списано', () => {
    setup(cost.credits - 1, cost.influence);
    get().unlockGalaxy(G2);
    expect(get().galaxies.unlockedGalaxies).not.toContain(G2);
    expect(get().currency.credits.toNumber()).toBe(cost.credits - 1);
  });

  it('без технологии не открыть даже при деньгах', () => {
    setup(1e9, 1e9, false);
    get().unlockGalaxy(G2);
    expect(get().galaxies.unlockedGalaxies).not.toContain(G2);
  });
});
