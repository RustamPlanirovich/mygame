/**
 * Цена сделки на рынке базы (аудит 12.2026, п. 27, 103, 130).
 *
 * Проверяется правило, ради которого модуль появился: при любых политиках, «Марже» и событии
 * рынка купить и тут же продать — убыток. Раньше каждая сделка считала цену сама, и круг под
 * «Свободным рынком» удваивал деньги.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { BASIC_GOODS, MARKET_RESOURCES } from '../constants/market';
import { POLICIES } from '../constants/policies';
import { setTuningOverrides } from '../tuning/tuning';
import type { PolicyId, UpgradeId } from '../gameTypes';
import { MARKET_EVENTS } from './baseMarket';
import { buyMultiplier, buyUnitPrice, exportEnergyPrice, importEnergyPrice, marketQuote, priceMood, sellUnitPrice, tradeLinePerSecond, tradeTerms, tradeTermsOf } from './marketPrice';
import { seededRng } from '../math/seededRng';

const levels = (patch: Partial<Record<UpgradeId, number>> = {}) => patch as Record<UpgradeId, number>;
const NEUTRAL = { policyTradePrice: 1, sellCredits: 1, tradeMargin: 1 };

afterEach(() => setTuningOverrides({}));

describe('условия сделок', () => {
  it('без бонусов — прежние цены: продажа по котировке, покупка на 30% дороже', () => {
    const terms = tradeTerms(NEUTRAL);
    expect(terms.sell).toBe(1);
    expect(terms.buy).toBeCloseTo(1.3, 12);
  });

  it('«Маржа» и экспортные политики поднимают продажу', () => {
    expect(tradeTermsOf([], levels({ trade_margin: 10 })).sell).toBeCloseTo(1.5, 12);
    expect(tradeTermsOf(['export_economy'], levels()).sell).toBeCloseTo(1.3, 12);
    expect(tradeTermsOf(['free_market', 'export_economy'], levels({ trade_margin: 2 })).sell).toBeCloseTo(1.25 * 1.3 * 1.1, 12);
  });

  // До bigplan 72 разрыв с бонусами сжимался до 5%, и любое подорожание рынка окупало круг.
  it('покупка дороже продажи на 30% при любых бонусах, а не только без них', () => {
    for (const bonus of [1, 1.05, 1.25, 1.625, 2.7]) {
      const terms = tradeTerms({ ...NEUTRAL, policyTradePrice: bonus });
      expect(terms.buy / terms.sell, `бонус ×${bonus}`).toBeCloseTo(1.3, 9);
    }
  });

  // Купить можно при одном событии, а продать при другом: оно меняется раз в 30 с и подписано (bigplan 72).
  it('круг «купил — продал» убыточен при случайных политиках, «Марже» и ЛЮБОЙ паре событий', () => {
    const rnd = seededRng(20261223);
    const ids = Object.keys(POLICIES) as PolicyId[];
    const events = MARKET_EVENTS.map((e) => e.multiplier);
    const pickEvent = () => events[Math.floor(rnd() * events.length)];
    for (let i = 0; i < 3000; i++) {
      const active = ids.filter(() => rnd() < 0.25);
      const terms = tradeTermsOf(active, levels({ trade_margin: Math.floor(rnd() * 101) }));
      const price = D(0.05 + rnd() * 1000);
      const bought = buyUnitPrice(marketQuote(price, pickEvent()), terms, MARKET_RESOURCES[i % MARKET_RESOURCES.length]);
      const sold = sellUnitPrice(marketQuote(price, pickEvent()), terms);
      expect(sold.lt(bought), `${active.join('+')} ${JSON.stringify(terms)}`).toBe(true);
    }
  });

  it('испорченный множитель не делает товар подарком', () => {
    const terms = tradeTerms({ policyTradePrice: 0, sellCredits: Number.NaN, tradeMargin: -3 });
    expect(terms.sell).toBe(1);
    expect(terms.buy).toBeGreaterThan(terms.sell);
  });

  it('правка администратора не открывает круг: разрыв не бывает нулевым', () => {
    setTuningOverrides({ 'market.buy_markup': 0, 'market.min_spread': 0 });
    const terms = tradeTerms(NEUTRAL);
    expect(terms.buy).toBeGreaterThan(terms.sell);
  });
});

describe('доплата за изделия (bigplan 73)', () => {
  it('сырьё и сталь — по прежней цене, остальное на 15% дороже; продажа доплаты не знает', () => {
    const terms = tradeTerms(NEUTRAL);
    for (const r of MARKET_RESOURCES) {
      const basic = BASIC_GOODS.includes(r);
      expect(buyMultiplier(terms, r), r).toBeCloseTo(basic ? 1.3 : 1.495, 12);
      expect(importEnergyPrice(D(10), 1, r).toNumber(), r).toBeCloseTo(basic ? 10 : 11.5, 12);
      expect(exportEnergyPrice(D(10), 1).toNumber()).toBe(10);
    }
  });
});

describe('дорого сейчас или дёшево (bigplan 77)', () => {
  it('сравнивает с базовой ценой, а не с прошлой, и об обычной так и говорит', () => {
    const usual = marketQuote(D(15), 1); // сталь
    expect(priceMood(usual, 'steel')).toBe('обычная цена');
    expect(priceMood(usual.mul(1.09), 'steel')).toBe('дороже обычного на 9 %');
    expect(priceMood(usual.mul(0.95), 'steel')).toBe('дешевле обычного на 5 %');
    expect(priceMood(D(1), 'radioactive_waste')).toBeNull();
  });
});

describe('линия автоматической торговли', () => {
  it('без улучшения — прежние 12 единиц в секунду, «Пропускная» даёт обещанные +25% за уровень', () => {
    expect(tradeLinePerSecond(levels()).toNumber()).toBe(12);
    expect(tradeLinePerSecond(levels({ logistics_bandwidth: 1 })).toNumber()).toBeCloseTo(15, 9);
    expect(tradeLinePerSecond(levels({ logistics_bandwidth: 10 })).toNumber()).toBeCloseTo(42, 9);
  });
});
