/** Технология в подарок — только доступная игроку сейчас (аудит 12.2026, пп. 64, 74, 165). */

import { afterEach, describe, expect, it } from 'vitest';
import type { GameState, TechnologyId } from '../gameTypes';
import { blueprintForTechnology } from '../constants/blueprints';
import { maxEraForPrestige } from '../constants/chapters';
import { TECHNOLOGIES, canResearchTechnology } from '../constants/technologies';
import { useGameStore } from '../../features/gameStore';
import { FREE_TECH_EVERY_SECONDS } from '../constants/policies';
import { setTuningOverrides } from '../tuning/tuning';
import { freeTechnologyChoices, innovationGift, nextTechnology, pickFreeTechnology } from './freeTechnology';

const ids = Object.keys(TECHNOLOGIES) as TechnologyId[];
const player = (done: (id: TechnologyId) => boolean, prestigeCount = 0): GameState => {
  const base = useGameStore.getState();
  return {
    ...base,
    prestige: { ...base.prestige, prestigeCount },
    research: { ...base.research, technologies: Object.fromEntries(ids.map((id) => [id, done(id)])) as GameState['research']['technologies'] },
  };
};

describe('pickFreeTechnology', () => {
  it('выбирает из тех, у кого выполнены условия, и не смотрит на цену', () => {
    const start = player(() => false);
    const choices = freeTechnologyChoices(start);
    expect(choices.length).toBeGreaterThan(0);
    expect(choices.length).toBeLessThan(ids.length);
    for (const id of choices) expect(canResearchTechnology(id, start.research.technologies, Infinity), id).toBe(true);
    for (let i = 0; i < 20; i++) expect(choices).toContain(pickFreeTechnology(start));
  });

  it('эра будущей главы подарком не открывается', () => {
    const maxEra = maxEraForPrestige(0);
    const known = player((id) => TECHNOLOGIES[id].era <= maxEra);
    const ahead = ids.filter((id) => TECHNOLOGIES[id].era > maxEra && canResearchTechnology(id, known.research.technologies, Infinity));
    expect(ahead.length).toBeGreaterThan(0); // иначе проверять нечего
    for (const id of ahead) expect(freeTechnologyChoices(known), id).not.toContain(id);
  });

  it('технология под квантовым чертежом дарится, только если он куплен', () => {
    const gated = ids.filter((id) => blueprintForTechnology(id));
    const state = player((id) => !gated.includes(id), 20);
    const ready = gated.filter((id) => canResearchTechnology(id, state.research.technologies, Infinity));
    expect(ready.length).toBeGreaterThan(0);
    for (const id of ready) {
      expect(freeTechnologyChoices(state), id).not.toContain(id);
      const bought = { ...state, prestige: { ...state.prestige, blueprints: [blueprintForTechnology(id)!.id] } };
      expect(freeTechnologyChoices(bought), id).toContain(id);
    }
  });

  it('всё открыто — дарить нечего', () => {
    expect(pickFreeTechnology(player(() => true))).toBeNull();
  });
});

describe('nextTechnology (bigplan 71)', () => {
  it('ближайшая — самая дешёвая из доступных, и не та, что закрыта чертежом', () => {
    // Открыто всё до «Артиллерии»: она дешевле «Систем обороны», но закрыта чертежом.
    const state = player((id) => id === 'advanced_weapons' || (TECHNOLOGIES[id].era <= 3 && !blueprintForTechnology(id)), 1);
    expect(canResearchTechnology('artillery', state.research.technologies, Infinity)).toBe(true);
    expect(nextTechnology(state)?.id).toBe('defense_systems');

    const bought = { ...state, prestige: { ...state.prestige, blueprints: [blueprintForTechnology('artillery')!.id] } };
    expect(nextTechnology(bought)?.id).toBe('artillery');
  });
});

/**
 * Подарок «Инноваций» (bigplan 72). С дешёвым содержанием «любая доступная технология раз в десять минут» —
 * это бесплатное дерево: в девятой эре технология стоит до пятидесяти миллионов очков.
 */
describe('innovationGift', () => {
  afterEach(() => setTuningOverrides({}));
  const MINUTES = 15;
  const worthOf = (rate: number) => rate * MINUTES * 60;

  it('дарит только то, что лаборатории наработали бы за пятнадцать минут', () => {
    // Не открыта одна дешёвая второй эры и вся третья — выбирать есть из чего.
    const cheap = ids.filter((id) => TECHNOLOGIES[id].era === 2).sort((a, b) => TECHNOLOGIES[a].cost - TECHNOLOGIES[b].cost)[0];
    const state = player((id) => TECHNOLOGIES[id].era <= 2 && id !== cheap, 3);
    const costs = freeTechnologyChoices(state).map((id) => TECHNOLOGIES[id].cost).sort((a, b) => a - b);
    expect(costs[0]).toBeLessThan(costs[costs.length - 1]); // иначе предел ничего не отсекает
    const rate = costs[0] / (MINUTES * 60) + 1e-6;
    for (let i = 0; i < 50; i++) {
      const gift = innovationGift(state, rate)!;
      expect('technology' in gift && TECHNOLOGIES[gift.technology].cost).toBe(costs[0]);
    }
  });

  it('все дороже — приходят сами очки, лаборатории стоят — ничего', () => {
    const state = player((id) => TECHNOLOGIES[id].era <= 2, 3);
    expect(innovationGift(state, 0.5)).toEqual({ researchPoints: worthOf(0.5) });
    expect(innovationGift(player(() => true), 20)).toEqual({ researchPoints: worthOf(20) });
    expect(innovationGift(state, 0)).toBeNull();
    expect(innovationGift(state, NaN)).toBeNull();
  });

  it('прибавка к науке не больше полутора своих лабораторий, в какой бы главе ни был игрок', () => {
    for (const prestige of [3, 6, 20]) {
      const state = player((id) => TECHNOLOGIES[id].era <= 3, prestige);
      for (const rate of [1, 22, 500, 20_000]) {
        for (let i = 0; i < 20; i++) {
          const gift = innovationGift(state, rate)!;
          const value = 'technology' in gift ? TECHNOLOGIES[gift.technology].cost : gift.researchPoints;
          expect(value / FREE_TECH_EVERY_SECONDS / rate).toBeLessThanOrEqual(1.5);
        }
      }
    }
  });

  it('предел правит владелец, ноль выключает подарки', () => {
    const state = player(() => true);
    setTuningOverrides({ 'policy.free_tech_lab_minutes': 30 });
    expect(innovationGift(state, 1)).toEqual({ researchPoints: 1800 });
    setTuningOverrides({ 'policy.free_tech_lab_minutes': 0 });
    expect(innovationGift(state, 1)).toBeNull();
  });
});
