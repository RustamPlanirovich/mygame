import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../../../core/constants/buildings';
import { BUILDING_EMOJI } from '../../../core/constants/buildingEmoji';
import { resolveGlyph } from './GameIcon';

/** Здание без своего значка молча рисовалось запасным краном — у тридцати зданий разом (bigplan 77). */
describe('значок здания', () => {
  it('есть у каждого здания каталога и нарисован в наборе', () => {
    const without = BUILDINGS_WITH_PROXIMITY.filter(({ id }) => !BUILDING_EMOJI[id] || !resolveGlyph(BUILDING_EMOJI[id]));
    expect(without.map(({ id }) => id)).toEqual([]);
  });
});
