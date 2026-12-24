import { describe, expect, it } from 'vitest';
import { GALAXIES, galaxyUnlockCost } from '../constants/galaxies';
import type { GalaxyId } from '../gameTypes';
import { bonusLines, unlockGalaxyMessage } from './galaxyTexts';

const ids = Object.keys(GALAXIES) as GalaxyId[];

describe('вопрос перед покупкой галактики (bigplan 71, Б6)', () => {
  it('называет цену и ВСЕ бонусы каждой галактики, без сырых id', () => {
    for (const id of ids) {
      const galaxy = GALAXIES[id];
      const text = unlockGalaxyMessage(galaxy, galaxyUnlockCost(id));
      const bonuses = Object.values(galaxy.resourceBonuses ?? {}).filter((mult) => mult !== 1);
      expect(text.match(/: [+−]\d+%/g)?.length ?? 0, id).toBe(bonuses.length);
      expect(text, id).not.toMatch(/[a-z]_[a-z]/);
      if (galaxyUnlockCost(id).influence > 0) expect(text, id).toMatch(/Цена: .*₡ и .*влияния/);
    }
    // Проверка не пустая: есть галактика, у которой бонусов больше двух — раньше остальные прятались.
    expect(ids.some((id) => bonusLines(GALAXIES[id].resourceBonuses).length > 2)).toBe(true);
  });

  it('штраф не выдаёт себя за бонус', () => {
    expect(bonusLines({ ore: 0.8, ice: 1, steel: 1.25 })).toEqual([
      { resource: 'ore', text: 'Руда: −20%', good: false },
      { resource: 'steel', text: 'Сталь: +25%', good: true },
    ]);
  });
});
