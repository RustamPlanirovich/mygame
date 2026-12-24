import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { TECHNOLOGIES } from '../constants/technologies';
import { techOpensText } from './techOpens';

describe('что открывает технология', () => {
  it('называет здания и склоняет число', () => {
    expect(techOpensText(TECHNOLOGIES.advanced_processing, BUILDINGS_WITH_PROXIMITY)).toContain('«Нефтеперерабатывающий Завод v1»');
    expect(techOpensText({ unlocks: { buildings: ['miner_mk1'] } }, BUILDINGS_WITH_PROXIMITY)).toBe('Открывает 1 здание: «Авто-Майнер v1»');
    expect(techOpensText({ unlocks: { buildings: ['miner_mk1', 'battery_mk1'] } }, BUILDINGS_WITH_PROXIMITY)).toMatch(/^Открывает 2 здания: /);
  });

  it('каждое здание каждой технологии есть в каталоге — иначе строка о нём умолчит', () => {
    const known = new Set(BUILDINGS_WITH_PROXIMITY.map((b) => b.id));
    const missing = Object.values(TECHNOLOGIES).flatMap((t) => (t.unlocks.buildings ?? []).filter((id) => !known.has(id)).map((id) => `${t.id}: ${id}`));
    expect(missing).toEqual([]);
  });

  it('технология без зданий строки не даёт', () => {
    expect(techOpensText({ unlocks: {} }, BUILDINGS_WITH_PROXIMITY)).toBeNull();
  });
});
