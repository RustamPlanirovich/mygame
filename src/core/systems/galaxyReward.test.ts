/** За какие галактики престиж ещё не платил (bigplan 72). */
import { describe, expect, it } from 'vitest';
import type { GalaxyId } from '../gameTypes';
import { INITIAL_GALAXIES, INITIAL_PRESTIGE } from '../constants/initialState';
import { galaxyRewardNote, unpaidGalaxies } from './galaxyReward';

const START = INITIAL_GALAXIES.unlockedGalaxies;
const unpaid = (opened: string[], paid?: GalaxyId[]) =>
  unpaidGalaxies({
    galaxies: { ...INITIAL_GALAXIES, unlockedGalaxies: [...START, ...opened] as GalaxyId[] },
    prestige: { ...INITIAL_PRESTIGE, paidGalaxies: paid },
  });

describe('неоплаченные галактики', () => {
  it('стартовая не платит никогда, открытая — пока не оплачена', () => {
    expect(unpaid([])).toEqual([]);
    expect(unpaid(['galaxy_2_gas_giants', 'galaxy_3_crystal_belts'])).toEqual(['galaxy_2_gas_giants', 'galaxy_3_crystal_belts']);
    expect(unpaid(['galaxy_2_gas_giants', 'galaxy_3_crystal_belts'], ['galaxy_2_gas_giants'])).toEqual(['galaxy_3_crystal_belts']);
  });

  it('чужой id и повтор в сейве лишних очков не приносят', () => {
    expect(unpaid(['procedural_8', 'galaxy_2_gas_giants', 'galaxy_2_gas_giants', 'toString'])).toEqual(['galaxy_2_gas_giants']);
  });
});

describe('строка о QP на карточке (bigplan 73)', () => {
  const note = (opened: string[], paid: string[]) =>
    galaxyRewardNote('galaxy_2_gas_giants', {
      galaxies: { ...INITIAL_GALAXIES, unlockedGalaxies: [...START, ...opened] as GalaxyId[] },
      prestige: { ...INITIAL_PRESTIGE, paidGalaxies: paid as GalaxyId[] },
    });

  it('обещает QP, пока престиж их не выплатил, и не обещает второй раз', () => {
    expect(note([], [])).toEqual({ text: 'Первое открытие: +50 QP при перезапуске', due: true });
    expect(note(['galaxy_2_gas_giants'], [])!.due).toBe(true);
    for (const opened of [[], ['galaxy_2_gas_giants']]) {
      expect(note(opened, ['galaxy_2_gas_giants'])).toEqual({ text: 'QP за открытие уже получены', due: false });
    }
  });

  it('стартовая не платит никогда — и не обещает', () => {
    expect(galaxyRewardNote(START[0], { galaxies: INITIAL_GALAXIES, prestige: INITIAL_PRESTIGE })).toBeNull();
  });
});
