import { describe, expect, it } from 'vitest';
import { REPEATABLE_RESEARCHES } from '../constants/repeatableResearch';
import { MEGASTRUCTURES } from '../constants/megastructures';
import { SHIP_DEFINITIONS } from '../constants/ships';
import { costLabel } from './costLabel';
import { technologyLabel } from './label';

/** Подпись по-русски: ни сырого id, ни заглушки ⟨…⟩, ни «Integrated circuit». */
const isHuman = (label: string) => /[а-яё]/i.test(label) || label === 'Quantum Points';

describe('costLabel: цены подписаны по-русски', () => {
  it('повторяемые исследования', () => {
    for (const research of Object.values(REPEATABLE_RESEARCHES)) {
      for (const id of Object.keys(research.baseCost)) {
        expect(isHuman(costLabel(id)), id).toBe(true);
      }
    }
  });

  it('мегаструктуры: ресурсы и нужная технология', () => {
    for (const mega of Object.values(MEGASTRUCTURES)) {
      for (const id of Object.keys(mega.buildCost.resources)) expect(isHuman(costLabel(id)), id).toBe(true);
      const tech = technologyLabel(mega.requiredTechnology);
      expect(isHuman(tech), mega.requiredTechnology).toBe(true);
    }
  });

  it('корабли', () => {
    for (const ship of Object.values(SHIP_DEFINITIONS)) {
      for (const id of Object.keys(ship.buildCost)) expect(isHuman(costLabel(id)), id).toBe(true);
    }
  });
});
