/** Технология в подарок — только доступная игроку сейчас (аудит 12.2026, пп. 64, 74, 165). */

import { describe, expect, it } from 'vitest';
import type { GameState, TechnologyId } from '../gameTypes';
import { blueprintForTechnology } from '../constants/blueprints';
import { maxEraForPrestige } from '../constants/chapters';
import { TECHNOLOGIES, canResearchTechnology } from '../constants/technologies';
import { useGameStore } from '../../features/gameStore';
import { freeTechnologyChoices, nextTechnology, pickFreeTechnology } from './freeTechnology';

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
