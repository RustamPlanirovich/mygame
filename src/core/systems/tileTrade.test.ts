/** Торговля здания за энергию (bigplan 73): строки — из паспорта здания, цена — та же, что возьмёт шаг игры. */

import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import type { TradeResourceType } from '../gameTypes';
import { baseMarketPricesSnapshot } from './baseMarket';
import { importEnergyPrice } from './marketPrice';
import { hasTileTrade, tileTrade } from './tileTrade';

const building = (id: string) => BUILDINGS_WITH_PROXIMITY.find((b) => b.id === id)!;
const market = (open: TradeResourceType[]) => ({
  prices: baseMarketPricesSnapshot(),
  tradeMargin: 1,
  openToBuy: new Set(open),
});
const names = (rows: { resource: string }[]) => rows.map((r) => r.resource).sort();

describe('торговля здания за энергию', () => {
  it('плавильне титанового сплава предлагают её сырьё и её сплав, а не лёд', () => {
    const smelter = building('titanium_alloy_smelter_mk1');
    const trade = tileTrade(smelter, undefined, market(['titanium']));
    const inputs = Object.keys(smelter.consumption!).filter((r) => r !== 'energy').sort();
    expect(names(trade.inputs)).toEqual(inputs);
    expect(names(trade.inputs)).toContain('titanium');
    expect(names(trade.outputs)).toEqual(['titanium_alloy']);
    expect(trade.leftovers).toEqual([]);
  });

  it('настраивать нечего у панели и библиотеки, пока на них не осталось включённых переключателей', () => {
    for (const id of ['solar_panel_mk1', 'library_mk1']) {
      expect(hasTileTrade(building(id), undefined), id).toBe(false);
      expect(hasTileTrade(building(id), { ice: { import: false } } as never), id).toBe(false);
      expect(hasTileTrade(building(id), { ice: { import: true } } as never), id).toBe(true);
    }
    expect(hasTileTrade(building('steel_smelter_mk1'), undefined)).toBe(true);
  });

  it('закрытое рынком докупать нельзя, но включённое раньше выключить можно', () => {
    const smelter = building('titanium_alloy_smelter_mk1');
    const closed = tileTrade(smelter, undefined, market([]));
    expect(closed.inputs.find((r) => r.resource === 'titanium')?.locked).toBe(true);
    const on = tileTrade(smelter, { titanium: { import: true } }, market([]));
    expect(on.inputs.find((r) => r.resource === 'titanium')).toMatchObject({ enabled: true, locked: false });
  });

  it('старый переключатель чужого ресурса остаётся на виду', () => {
    const smelter = building('steel_smelter_mk1');
    const trade = tileTrade(smelter, { ice: { import: true, export: true }, ore: { export: true } }, market([]));
    expect(trade.leftovers.map((r) => `${r.resource}:${r.side}`).sort()).toEqual(['ice:export', 'ice:import', 'ore:export']);
  });

  it('у склада и электростанции без сырья торговать нечем', () => {
    const trade = tileTrade(building('warehouse_mk1'), undefined, market([]));
    expect([...trade.inputs, ...trade.outputs, ...trade.leftovers]).toEqual([]);
  });

  it('цена докупки — та же, что спишет шаг игры', () => {
    const { prices } = market([]);
    const row = tileTrade(building('steel_smelter_mk1'), undefined, market(['ore'])).inputs.find((r) => r.resource === 'ore')!;
    expect(row.energyPerUnit.toString()).toBe(importEnergyPrice(prices.ore, 1, 'ore').toString());
  });
});
