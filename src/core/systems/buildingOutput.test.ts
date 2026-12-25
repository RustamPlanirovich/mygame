import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { isCurrencyBuilding } from '../production/currencyRates';
import { isCultureBuilding } from '../constants/cultureBuildings';
import { D } from '../math/format';
import { capacityText, currencyText, defenseText, offerText, outputText, paceText } from './buildingOutput';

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

describe('строка каталога (bigplan 73)', () => {
  it('выпуск, урон, щит, место и культура — до постройки', () => {
    expect(offerText(byId('miner_mk1'))).toBe('Руда +0.60/с');
    expect(offerText(byId('turret_mk1'))).toBe('Урон 3.00/с · в бою −0.90 ⚡/с');
    expect(offerText(byId('defense_turret_mk1'))).toBe('Урон 25.0/с · 12.0 ⚡/с, в бою 20.0 ⚡/с');
    expect(offerText(byId('shield_generator_mk1'))).toContain('25.0 ⚡/с, в бою 45.0 ⚡/с');
    expect(offerText(byId('shield_mk1'))).toContain('Щит 35');
    expect(offerText(byId('battery_mk1'))).toBe('Место: Энергия +50.0');
    expect(offerText(byId('warehouse_mk1'))).toContain('и всё остальное');
    expect(offerText(byId('research_center_mk1'))).toBe('ОИ +0.50/с');
    expect(offerText(byId('library_mk1'))).toBe('Культура +2.00/с · ОИ +0.50/с · Счастье +2');
    expect(offerText(byId('power_substation_mk1'))).toBe('Сеть на 3 клетки вокруг');
  });

  it('всё, что выпускает, даёт урон, место или культуру, числом названо; «+0.00» не бывает', () => {
    for (const b of BUILDINGS_WITH_PROXIMITY) {
      const text = offerText(b);
      const gives =
        outputText(b, 1) !== null || defenseText(b) !== null || isCultureBuilding(b.id) ||
        Object.keys(b.productionMultipliers ?? {}).length > 0;
      if (gives) expect(text, b.id).not.toBeNull();
      expect(text ?? '', b.id).not.toContain('+0.00');
      expect(outputText(b, 1) ?? '', b.id).not.toContain(' 0.00/');
    }
  });

  it('медленный выпуск — за час', () => {
    expect(paceText(D(0.6))).toBe('0.60/с');
    expect(paceText(D(0.001))).toBe('3.60/ч');
    expect(paceText(D(0))).toBe('0.00/с');
  });
});

describe('числа стоящего здания (bigplan 73)', () => {
  it('валюты — с уровнем и долей, которую даёт энергосеть', () => {
    expect(currencyText('research_center_mk1', 4)).toBe('Очки исследований 2.00/с');
    expect(currencyText('research_center_mk1', 4, 0.5)).toBe('Очки исследований 1.00/с');
    expect(currencyText('steel_smelter_mk1', 4)).toBeNull();
  });

  it('место — с уровнем и бонусами; что не поместилось в строку, посчитано', () => {
    expect(capacityText(byId('battery_mk1'), 3, () => 2, 3)).toBe('Энергия +300');
    const text = capacityText(byId('warehouse_mk1'), 1, () => 1, 3)!;
    expect(text.split(', ')).toHaveLength(3);
    expect(text).toMatch(/ и ещё \d+$/);
    expect(capacityText(byId('turret_mk1'), 1, () => 1, 3)).toBeNull();
  });
});
