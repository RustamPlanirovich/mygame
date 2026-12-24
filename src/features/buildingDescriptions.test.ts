/**
 * Описания вспомогательных зданий обещают ровно то, что делает код (аудит 12.2026, п. 73).
 * Каталог говорил «+15% в радиусе 2» там, где правило давало +50% в радиусе 3, а шесть зданий
 * культуры — бонусы, которых в коде нет вовсе.
 */

import { describe, expect, it } from 'vitest';
import { BUILDING_PROXIMITY, CATEGORY_PROXIMITY } from '../core/constants/proximityRules';
import type { ProximityRule } from '../core/gameTypes';
import { getTunedBuildingCatalog } from '../core/constants/buildings';

const describeOf = (id: string) => getTunedBuildingCatalog().find((b) => b.id === id)!.description;

const allRules: ProximityRule[] = [
  ...Object.values(BUILDING_PROXIMITY).flat(),
  ...Object.values(CATEGORY_PROXIMITY).flat(),
];
const givenBy = (id: string) =>
  allRules.filter((r) => (Array.isArray(r.targetBuildingType) ? r.targetBuildingType : [r.targetBuildingType]).includes(id as never));

describe('описания зданий соседства', () => {
  it.each(['resource_accelerator_mk1', 'logistics_hub_mk1', 'cooling_system_mk1'])(
    '%s: проценты и радиусы — из правил',
    (id) => {
      const text = describeOf(id);
      const rules = givenBy(id);
      expect(rules.length).toBeGreaterThan(0);
      for (const rule of rules) {
        expect(text).toContain(`${Math.round((rule.multiplier - 1) * 100)}%`);
        expect(text).toContain(`радиусе ${rule.radius}`);
      }
      // И наоборот: лишних процентов в тексте нет.
      const known = new Set(rules.map((r) => `${Math.round((r.multiplier - 1) * 100)}%`));
      expect((text.match(/\d+%/g) ?? []).filter((p) => !known.has(p))).toEqual([]);
    },
  );

  it.each([
    'power_substation_mk1', 'art_gallery_mk1', 'sculptor_workshop_mk1', 'publishing_house_mk1',
    'architecture_bureau_mk1', 'fashion_house_mk1', 'jewelry_workshop_mk1',
  ])('%s: правил нет — процентов не обещает', (id) => {
    expect(givenBy(id)).toEqual([]);
    expect(describeOf(id)).not.toMatch(/%/);
  });
});
