import { describe, expect, it } from 'vitest';
import { STARTER_QUESTS } from '../constants/quests';
import { TECHNOLOGIES } from '../constants/technologies';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { questTarget } from './questTarget';

describe('«Показать ▸» у поручения', () => {
  it('ведёт на здание, которое есть в каталоге, и на технологию, которая есть в дереве', () => {
    const known = new Set(BUILDINGS_WITH_PROXIMITY.map((b) => b.id as string));
    for (const quest of STARTER_QUESTS) {
      const target = questTarget(quest);
      if (target?.to === 'building') expect(known, quest.id).toContain(target.buildingId);
      if (target?.to === 'technology') expect(TECHNOLOGIES, quest.id).toHaveProperty(target.technologyId);
      // Молчим только там, где нажимать не на что: ресурс копится сам.
      if (!target) expect(quest.type, quest.id).toBe('produce');
    }
  });

  it('продажу показывает на «Рынке», любую технологию — в дереве', () => {
    expect(questTarget({ type: 'produce', target: 'market_sale' })).toEqual({ to: 'market', tab: 'spot' });
    expect(questTarget({ type: 'research', target: 'any' })).toEqual({ to: 'section', section: 'research' });
    expect(questTarget({ type: 'build', target: 'ship' })).toEqual({ to: 'section', section: 'fleet' });
    expect(questTarget({ type: 'produce', target: 'steel' })).toBeNull();
  });
});
