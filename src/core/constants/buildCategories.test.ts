/**
 * Категории панели строительства (Scens/17, §3.9).
 *
 * Каталог берётся из стора, а не выписывается здесь: проверка «каждое здание попало в
 * категорию» имеет смысл только на настоящем каталоге — новое здание, добавленное в
 * gameStore, должно пройти через те же правила без правки теста.
 */

import { describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import type { Building } from '../gameTypes';
import {
  BUILD_CATEGORY_TABS,
  buildingCategory,
  isBuildingPanelVisible,
  type BuildingCategory,
} from './buildCategories';
import { CULTURE_BUILDINGS } from './cultureBuildings';
import { D } from '../math/format';

const catalog = (): Building[] => useGameStore.getState().buildings;
const byId = (id: string): Building => {
  const building = catalog().find((b) => b.id === id);
  if (!building) throw new Error(`в каталоге нет здания ${id}`);
  return building;
};

const CATEGORIES = BUILD_CATEGORY_TABS.map((t) => t.id).filter((id) => id !== 'all') as BuildingCategory[];

/** Культурное здание в том виде, в каком оно окажется в каталоге сетки. */
const cultureAsGridBuilding = (id: keyof typeof CULTURE_BUILDINGS): Building => ({
  id,
  name: CULTURE_BUILDINGS[id].name,
  description: CULTURE_BUILDINGS[id].description,
  baseCost: CULTURE_BUILDINGS[id].baseCost,
  costFactor: CULTURE_BUILDINGS[id].costFactor,
  production: {},
  energyConsumption: D(CULTURE_BUILDINGS[id].energyConsumption),
  count: 0,
});

describe('buildingCategory', () => {
  it('каждое здание каталога — ровно в одной категории, и это не «Все»', () => {
    expect(catalog().length).toBeGreaterThan(50);
    for (const b of catalog()) {
      const category = buildingCategory(b);
      expect(CATEGORIES, `${b.id} → ${category}`).toContain(category);
    }
  });

  it('ни одна вкладка не пустует на полном каталоге', () => {
    // Сторож в обе стороны: правило, которое никогда не срабатывает, дало бы пустую
    // вкладку, а правило «всё в Прочее» — пустые все остальные.
    const used = new Set(catalog().map(buildingCategory));
    for (const category of CATEGORIES) expect(used, category).toContain(category);
  });

  it('ключевые здания первой главы — там, где их ищут', () => {
    const expected: Record<string, BuildingCategory> = {
      generator_mk1: 'energy',
      solar_panel_mk1: 'energy',
      battery_mk1: 'energy',
      miner_mk1: 'mining',
      steel_smelter_mk1: 'processing',
      warehouse_mk1: 'storage',
      turret_mk1: 'defense',
      shield_mk1: 'defense',
      research_center_mk1: 'science',
    };
    for (const [id, category] of Object.entries(expected)) {
      expect(buildingCategory(byId(id)), id).toBe(category);
    }
  });

  it('решает паспорт, а не название', () => {
    // «Лаборатория», но производит товар — это завод.
    expect(buildingCategory(byId('quantum_lab_mk2'))).toBe('processing');
    // «Генератор», но это щит.
    expect(buildingCategory(byId('shield_generator_mk1'))).toBe('defense');
    // Без боевого блока в паспорте, но место ему — рядом с турелями.
    expect(buildingCategory(byId('radar_station_mk1'))).toBe('defense');
    // Подстанция ничего не производит, но меняет энергосеть.
    expect(buildingCategory(byId('power_substation_mk1'))).toBe('energy');
    expect(buildingCategory(byId('art_gallery_mk1'))).toBe('culture');
  });

  it('культурные здания — в «Культуре», хотя в паспорте их эффект не виден', () => {
    for (const id of Object.keys(CULTURE_BUILDINGS) as (keyof typeof CULTURE_BUILDINGS)[]) {
      expect(buildingCategory(cultureAsGridBuilding(id)), id).toBe('culture');
    }
  });
});

describe('isBuildingPanelVisible', () => {
  it('культурное здание появляется вместе с разделом «Культура», не раньше', () => {
    const park = cultureAsGridBuilding('park_mk1');
    expect(isBuildingPanelVisible(park, 0)).toBe(false);
    expect(isBuildingPanelVisible(park, 1)).toBe(false);
    expect(isBuildingPanelVisible(park, 2)).toBe(true);
  });

  it('гейтинг главы сохраняется: здание дальней эры в первой главе не видно', () => {
    expect(isBuildingPanelVisible(byId('generator_mk1'), 0)).toBe(true);
    expect(isBuildingPanelVisible(byId('spaceship_factory_mk1'), 0)).toBe(false);
  });
});
