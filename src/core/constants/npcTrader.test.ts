/**
 * Вольный торговец (Scens/15, §4).
 *
 * Проверяется то, от чего зависит смысл сцены: она должна СЛУЧИТЬСЯ у каждого игрока,
 * первая сделка обязана быть ровно один к одному, а торговец не должен оказаться выгоднее
 * биржи — иначе биржа не понадобится никогда.
 */
import { describe, it, expect } from 'vitest';
import {
  DEALS_ON_OFFER,
  FIRST_DEAL_AMOUNT,
  TRADER_MARKUP,
  TRADER_WANTS,
  firstDeal,
  generateDeals,
  shouldMeetTrader,
} from './npcTrader';
import { BASE_RESOURCE_PRICES } from './market';
import { STARTER_MAP_DEPOSITS, absentDeposits } from '../systems/deposits';

const ABSENT = absentDeposits(STARTER_MAP_DEPOSITS);

describe('стартовая карта даёт повод торговать', () => {
  it('часть добываемых ресурсов на ней отсутствует', () => {
    expect(ABSENT.length).toBeGreaterThan(0);
  });

  it('то, что просит торговец, на карте ЕСТЬ — иначе меняться нечем', () => {
    expect(STARTER_MAP_DEPOSITS).toContain(TRADER_WANTS);
  });

  it('базовая тройка на месте: старт не должен быть невозможным', () => {
    for (const required of ['ore', 'ice', 'carbon']) {
      expect(STARTER_MAP_DEPOSITS).toContain(required);
    }
  });
});

describe('условие знакомства', () => {
  it('без запаса нефти сцена не запускается — меняться нечем', () => {
    expect(
      shouldMeetTrader({ placedBuildings: 40, wantsInStock: 0, selectedBuildingNeedsAbsent: true })
    ).toBe(false);
  });

  it('выбранная постройка с отсутствующим ресурсом запускает сцену сразу', () => {
    expect(
      shouldMeetTrader({
        placedBuildings: 1,
        wantsInStock: FIRST_DEAL_AMOUNT,
        selectedBuildingNeedsAbsent: true,
      })
    ).toBe(true);
  });

  it('сцена случится и без этой постройки — по размеру базы', () => {
    // Обучающая сцена, которая может не случиться, — это не сцена.
    expect(
      shouldMeetTrader({
        placedBuildings: 12,
        wantsInStock: FIRST_DEAL_AMOUNT,
        selectedBuildingNeedsAbsent: false,
      })
    ).toBe(true);
  });

  it('на маленькой базе без повода — молчим', () => {
    expect(
      shouldMeetTrader({
        placedBuildings: 3,
        wantsInStock: FIRST_DEAL_AMOUNT,
        selectedBuildingNeedsAbsent: false,
      })
    ).toBe(false);
  });
});

describe('первая сделка', () => {
  it('ровно один к одному — иначе торговец врёт в своей же реплике', () => {
    const deal = firstDeal(ABSENT[0]);
    expect(deal.givesAmount).toBe(deal.wantsAmount);
    expect(deal.tutorial).toBe(true);
    expect(deal.wants).toBe(TRADER_WANTS);
  });

  it('отдаёт именно то, чего на карте не добыть', () => {
    const deal = firstDeal(ABSENT[0]);
    expect(STARTER_MAP_DEPOSITS).not.toContain(deal.gives);
  });
});

describe('обычные сделки', () => {
  const rng = (() => {
    let i = 0;
    return () => ((i++ * 0.37) % 1);
  })();

  it('их столько, сколько объявлено, и все с положительными объёмами', () => {
    const deals = generateDeals(ABSENT, TRADER_WANTS, rng);
    expect(deals).toHaveLength(DEALS_ON_OFFER);
    for (const deal of deals) {
      expect(deal.givesAmount).toBeGreaterThan(0);
      expect(deal.wantsAmount).toBeGreaterThan(0);
      expect(deal.tutorial).toBeUndefined();
    }
  });

  it('торговец берёт наценку — иначе биржа не понадобится никогда', () => {
    for (const deal of generateDeals(ABSENT, TRADER_WANTS, rng)) {
      const givesValue = deal.givesAmount * (BASE_RESOURCE_PRICES[deal.gives]?.toNumber() ?? 1);
      const paysValue = deal.wantsAmount * (BASE_RESOURCE_PRICES[deal.wants]?.toNumber() ?? 1);
      expect(paysValue).toBeGreaterThanOrEqual(givesValue * TRADER_MARKUP * 0.99);
    }
  });

  it('без отсутствующих ресурсов торговцу нечего предложить', () => {
    expect(generateDeals([], TRADER_WANTS, rng)).toEqual([]);
  });
});
