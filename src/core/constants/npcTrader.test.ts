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
  TRADER_LINES,
  TRADER_MARKUP,
  TRADER_WANTS,
  TRADER_WANTS_CANDIDATES,
  firstDeal,
  generateDeals,
  pickTraderWants,
  shouldMeetTrader,
  TRADER_BUYS,
  TRADER_BUY_DEMAND,
  freshTraderDemand,
  quoteTraderSale,
  traderBuyPrice,
} from './npcTrader';
import { BASE_RESOURCE_PRICES } from './market';
import { STARTER_MAP_DEPOSITS, absentDeposits } from '../systems/deposits';

const ABSENT = absentDeposits(STARTER_MAP_DEPOSITS);

describe('стартовая карта даёт повод торговать', () => {
  it('часть добываемых ресурсов на ней отсутствует', () => {
    expect(ABSENT.length).toBeGreaterThan(0);
  });

  it('то, что просит торговец, на карте ЕСТЬ — иначе меняться нечем', () => {
    // Сталь не жила, а продукт стартовой руды и углерода — она есть у всех к десятому зданию.
    const ok = TRADER_WANTS === 'steel' || (STARTER_MAP_DEPOSITS as string[]).includes(TRADER_WANTS);
    expect(ok).toBe(true);
  });

  it('базовая тройка на месте: старт не должен быть невозможным', () => {
    for (const required of ['ore', 'ice', 'carbon']) {
      expect(STARTER_MAP_DEPOSITS).toContain(required);
    }
  });
});

describe('условие знакомства', () => {
  it('без запаса сцена не запускается — меняться нечем', () => {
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

describe('чем торговец берёт плату (Scens/16, §1.5)', () => {
  it('берёт первый кандидат, которого хватает на сделку, а не ровно нефть', () => {
    const stock: Record<string, number> = { steel: 5, oil: FIRST_DEAL_AMOUNT };
    expect(pickTraderWants((r) => stock[r] ?? 0)).toBe('oil');
    const steelOnly: Record<string, number> = { steel: FIRST_DEAL_AMOUNT };
    expect(pickTraderWants((r) => steelOnly[r] ?? 0)).toBe('steel');
  });

  it('без запаса ни одного кандидата — знакомиться рано', () => {
    expect(pickTraderWants(() => 0)).toBeNull();
  });

  it('все кандидаты добываются или производятся на стартовой карте — иначе меняться нечем', () => {
    // Сталь — переработка стартовой руды и углерода; остальное — жилы стартовой карты.
    for (const candidate of TRADER_WANTS_CANDIDATES) {
      const ok = candidate === 'steel' || (STARTER_MAP_DEPOSITS as string[]).includes(candidate);
      expect(ok, candidate).toBe(true);
    }
  });

  it('реплики сцены называют то, что торговец действительно берёт', () => {
    expect(TRADER_LINES.offer('steel')).toContain('сталь');
    expect(TRADER_LINES.signal('oil')).toContain('нефть');
  });
});

/**
 * Сбыт за кредиты (Scens/17, §4.2): локальный рынок первой главы. Две стороны: торговец
 * должен реально платить (иначе кредиты первой главы по-прежнему кончаются к 30-му зданию), и
 * он не должен быть краном — ни выгоднее биржи, ни без предела.
 */
describe('торговец покупает за кредиты', () => {
  it('платит за сталь, стекло и пластик — и дешевле биржи', () => {
    for (const resource of TRADER_BUYS) {
      const base = BASE_RESOURCE_PRICES[resource]!.toNumber();
      expect(traderBuyPrice(resource)).toBeGreaterThan(0);
      expect(traderBuyPrice(resource)).toBeLessThan(base);
    }
  });

  it('продаёт всё, что есть, но не больше спроса', () => {
    expect(quoteTraderSale('steel', 50, TRADER_BUY_DEMAND).amount).toBe(50);
    expect(quoteTraderSale('steel', 10_000, TRADER_BUY_DEMAND).amount).toBe(TRADER_BUY_DEMAND);
    expect(quoteTraderSale('steel', 10_000, 0)).toEqual({ amount: 0, credits: 0 });
  });

  it('кредиты — по его цене и целыми', () => {
    const quote = quoteTraderSale('steel', 100, TRADER_BUY_DEMAND);
    expect(quote.credits).toBe(Math.floor(100 * traderBuyPrice('steel')));
  });

  it('того, чего он не покупает, не берёт', () => {
    expect(quoteTraderSale('ore', 1000, 1000).amount).toBe(0);
  });

  it('свежее окно — полный спрос по каждому ресурсу', () => {
    const demand = freshTraderDemand();
    for (const resource of TRADER_BUYS) expect(demand[resource]).toBe(TRADER_BUY_DEMAND);
  });
});
