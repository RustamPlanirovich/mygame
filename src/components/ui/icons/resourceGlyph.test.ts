import { expect, it } from 'vitest';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import { hasGlyph } from './GameIcon';
import { resourceGlyph } from './resourceGlyph';

it('у каждого ресурса есть рисунок, а не буквы', () => {
  expect(Object.keys(RESOURCE_LABEL).filter((id) => !hasGlyph(resourceGlyph(id)))).toEqual([]);
});
