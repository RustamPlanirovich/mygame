/**
 * Синергия соседства (решение Rustam, чат #639; Scens/17, §8.5).
 *
 * Правила были ключены английскими именами, а имена в каталоге русские, — синергии не было
 * никогда, и ни один тест этого не замечал: проверять было нечего. Здесь — на настоящем каталоге
 * стора: правила находятся, ссылаются на существующие здания, получатель правила умеет
 * получать (у него есть выпуск или урон), радиус правила соблюдается, ауры вспомогательных
 * зданий доходят до соседей, район из одинаковых шахт собирается.
 */

import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../core/constants/buildings';
import { referencedBuildingIds } from '../core/constants/proximityRules';
import { getBuildingCategory } from '../core/math/proximity';
import { detectDistricts } from '../core/math/districts';
import { getBuildingsWithCoordinates, updateAllProximityMultipliers } from '../utils/proximityHelpers';
import {
  CREDITS_PER_SECOND,
  RP_PER_SECOND,
  baseResearchPointsPerSecond,
  currencyProximityMultipliers,
} from '../core/production/currencyRates';

const catalog = BUILDINGS_WITH_PROXIMITY;
const byId = (id: string) => catalog.find((b) => b.id === id)!;

/** Множитель близости здания `id` на поле `tiles` — тем же путём, что в тике. */
function multiplierOf(id: string, tiles: Record<string, string>): number {
  const updated = updateAllProximityMultipliers(catalog, { ...tiles });
  return updated.find((b) => b.id === id)?.proximityMultiplier ?? 1;
}

describe('правила находят здания каталога', () => {
  it('ключевые здания получили правила — раньше не получало ни одно', () => {
    for (const id of ['miner_mk1', 'steel_smelter_mk1', 'gas_power_plant_mk1', 'turret_mk1', 'solar_panel_mk1']) {
      expect(byId(id).proximityRules?.length ?? 0, id).toBeGreaterThan(0);
    }
  });

  it('каждый id в правилах есть в каталоге — опечатка молча выключила бы правило', () => {
    const ids = new Set(catalog.map((b) => b.id));
    for (const id of referencedBuildingIds()) expect(ids.has(id), id).toBe(true);
  });

  it('правила есть только у тех, кому есть что усиливать: выпуск, урон или ставка валюты', () => {
    for (const b of catalog) {
      if (!b.proximityRules?.length) continue;
      const canBenefit =
        Object.keys(b.production ?? {}).length > 0 ||
        Boolean(b.combat) ||
        RP_PER_SECOND[b.id] !== undefined ||
        CREDITS_PER_SECOND[b.id] !== undefined;
      expect(canBenefit, b.id).toBe(true);
    }
  });
});

describe('категории — по паспорту, а не по названию', () => {
  it.each([
    ['generator_mk1', 'energy'],
    ['miner_mk1', 'mining'],
    ['steel_smelter_mk1', 'production'],
    ['turret_mk1', 'military'],
    ['research_center_mk1', 'research'],
    ['warehouse_mk1', 'storage'],
    ['rocket_factory_mk1', 'space'],
  ])('%s → %s', (id, category) => {
    expect(getBuildingCategory(byId(id))).toBe(category);
  });
});

describe('множитель близости в тике', () => {
  it('ускоритель ресурсов в радиусе 3 даёт майнеру +50%, за радиусом — ничего', () => {
    expect(multiplierOf('miner_mk1', { '5,5': 'miner_mk1', '7,5': 'resource_accelerator_mk1' })).toBeCloseTo(1.5);
    expect(multiplierOf('miner_mk1', { '5,5': 'miner_mk1', '10,5': 'resource_accelerator_mk1' })).toBeCloseTo(1);
  });

  it('у каждого правила свой радиус: затенение солнечной панели — только вплотную', () => {
    expect(multiplierOf('solar_panel_mk1', { '5,5': 'solar_panel_mk1', '6,5': 'steel_smelter_mk1' })).toBeCloseTo(0.9);
    expect(multiplierOf('solar_panel_mk1', { '5,5': 'solar_panel_mk1', '7,5': 'steel_smelter_mk1' })).toBeCloseTo(1);
  });

  it('охлаждение в трёх клетках не даёт плавильне бонус радиуса 2, хотя другие её правила дальше', () => {
    // Соседей ищут на самый дальний радиус (у плавильни — логистика, 4); правило охлаждения — 2.
    expect(multiplierOf('steel_smelter_mk1', { '5,5': 'steel_smelter_mk1', '8,5': 'cooling_system_mk1' })).toBeCloseTo(1);
    expect(multiplierOf('steel_smelter_mk1', { '5,5': 'steel_smelter_mk1', '7,5': 'cooling_system_mk1' })).toBeCloseTo(1.25);
  });

  it('склад без выпуска усиливает соседний завод — аура, а не правило самого склада', () => {
    expect(multiplierOf('steel_smelter_mk1', { '5,5': 'steel_smelter_mk1', '7,5': 'warehouse_mk1' })).toBeCloseTo(1.1);
  });

  it('турель рядом с турелью получает перекрёстный огонь', () => {
    expect(multiplierOf('turret_mk1', { '5,5': 'turret_mk1', '6,5': 'turret_mk1' })).toBeCloseTo(1.1);
  });
});

describe('районы и валюты', () => {
  it('научный кампус из трёх лабораторий поднимает очки исследований', () => {
    // У лабораторий нет production: бонус района доходит до очков только через таблицу ставок.
    const tiles = { '2,2': 'research_center_mk1', '3,2': 'research_center_mk1', '2,3': 'research_center_mk1' };
    const updated = updateAllProximityMultipliers(catalog, { ...tiles });
    const plain = baseResearchPointsPerSecond(tiles).toNumber();
    const withCampus = baseResearchPointsPerSecond(tiles, currencyProximityMultipliers(updated)).toNumber();
    expect(withCampus).toBeGreaterThan(plain);
  });

  it('четыре одинаковых шахты рядом — добывающий сектор', () => {
    // Регрессия: посещённость в кластеризации была по id, и одинаковые здания не собирались.
    const tiles = { '2,2': 'miner_mk1', '3,2': 'miner_mk1', '2,3': 'miner_mk1', '3,3': 'miner_mk1' };
    const districts = detectDistricts(getBuildingsWithCoordinates(catalog, tiles));
    expect(districts.map((d) => d.type)).toContain('mining');
    expect(districts.find((d) => d.type === 'mining')!.bonus).toBeGreaterThan(1);
  });
});
