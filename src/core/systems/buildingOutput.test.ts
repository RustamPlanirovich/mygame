import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { isCurrencyBuilding } from '../production/currencyRates';
import { defenseText, outputText } from './buildingOutput';

const byId = (id: string) => BUILDINGS_WITH_PROXIMITY.find((b) => b.id === id)!;

describe('что даёт здание (bigplan 71)', () => {
  it('Политический Центр и лаборатория называют ставку, и она растёт с уровнем', () => {
    expect(outputText(byId('political_center_mk1'), 1)).toBe('Влияние 0.20/с');
    expect(outputText(byId('political_center_mk1'), 3)).toBe('Влияние 0.60/с');
    expect(outputText(byId('research_center_mk1'), 1)).toBe('Очки исследований 0.50/с');
  });

  it('у турели виден урон, у щита — запас', () => {
    expect(defenseText(byId('turret_mk1'))).toBe('Урон 3.00/с, в бою тратит 0.90 ⚡/с');
    expect(defenseText(byId('shield_mk1'))).toContain('Щит 35');
  });

  it('молчать можно только о том, что ничего не выпускает', () => {
    for (const b of BUILDINGS_WITH_PROXIMITY) {
      const gives = Object.keys(b.production ?? {}).length > 0 || isCurrencyBuilding(b.id);
      expect(outputText(b, 1) !== null, b.id).toBe(gives);
      expect(defenseText(b) !== null, b.id).toBe(Boolean(b.combat || b.defense));
    }
  });
});
