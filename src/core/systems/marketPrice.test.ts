/**
 * Цена сделки на рынке базы (аудит 12.2026, п. 27, 103, 130).
 *
 * Проверяется правило, ради которого модуль появился: при любых политиках, «Марже» и событии
 * рынка купить и тут же продать — убыток. Раньше каждая сделка считала цену сама, и круг под
 * «Свободным рынком» удваивал деньги.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { POLICIES } from '../constants/policies';
import { MARKET_EVENT_MODIFIERS } from '../constants/market';
import { setTuningOverrides } from '../tuning/tuning';
import type { PolicyId, UpgradeId } from '../gameTypes';
import { buyUnitPrice, marketQuote, sellUnitPrice, tradeLinePerSecond, tradeTerms, tradeTermsOf } from './marketPrice';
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

  it('торговая политика удешевляет покупку, пока есть что удешевлять', () => {
    expect(tradeTerms({ ...NEUTRAL, policyTradePrice: 1.05 }).buy).toBeCloseTo(1.3 / 1.05, 12);
  });

  it('круг «купил — продал» убыточен при случайных политиках, «Марже» и событии', () => {
    const rnd = seededRng(20261223);
    const ids = Object.keys(POLICIES) as PolicyId[];
    const events = Object.values(MARKET_EVENT_MODIFIERS).map((e) => e.multiplier);
    for (let i = 0; i < 3000; i++) {
      const active = ids.filter(() => rnd() < 0.25);
      const terms = tradeTermsOf(active, levels({ trade_margin: Math.floor(rnd() * 101) }));
      const quote = marketQuote(D(0.05 + rnd() * 1000), events[Math.floor(rnd() * events.length)]);
      const bought = buyUnitPrice(quote, terms);
      const sold = sellUnitPrice(quote, terms);
      expect(sold.lt(bought.mul(0.96)), `${active.join('+')} маржа ${JSON.stringify(terms)}`).toBe(true);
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

describe('линия автоматической торговли', () => {
  it('без улучшения — прежние 12 единиц в секунду, «Пропускная» даёт обещанные +25% за уровень', () => {
    expect(tradeLinePerSecond(levels()).toNumber()).toBe(12);
    expect(tradeLinePerSecond(levels({ logistics_bandwidth: 1 })).toNumber()).toBeCloseTo(15, 9);
    expect(tradeLinePerSecond(levels({ logistics_bandwidth: 10 })).toNumber()).toBeCloseTo(42, 9);
  });
});
