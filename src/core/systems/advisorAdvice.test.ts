import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { advicePurchase, adviceTarget, isAdviceUseful, traderIdleReason, tradesLeft, type AdviceFacts, type TraderFacts } from './advisorAdvice';

const facts = (patch: Partial<AdviceFacts> = {}): AdviceFacts => ({
  money: D(100_000), fundRoom: D(200_000), stockRoom: D(50_000), dividendRoom: D(200_000), heldStocks: [], heldFunds: [], ...patch,
});
const fund = { type: 'buy_fund', targetId: 'stable_index' } as const;
const stock = { type: 'buy_stock', targetId: 'ores' } as const;
const STOCKS = [{ id: 'ores', symbol: 'ORES', name: 'Ore Mining Corporation' }];

describe('совет советника', () => {
  it('назван словами каталога, а не служебным именем', () => {
    expect(adviceTarget(fund, STOCKS)).toBe('«Стабильный индекс»');
    expect(adviceTarget(stock, STOCKS)).toBe('ORES · Ore Mining Corporation');
    // Модель присылает и тикер.
    expect(adviceTarget({ type: 'sell_stock', targetId: 'ORES' }, STOCKS)).toBe('ORES · Ore Mining Corporation');
    expect(adviceTarget({ type: 'buy_fund', targetId: 'no_such_fund' }, STOCKS)).toBeNull();
  });

  it('сумма — десятая доля денег, но не меньше входа в фонд и не больше предела дохода', () => {
    expect(advicePurchase(fund, facts())).toEqual({ cost: D(10_000), refusal: null });
    expect(advicePurchase(fund, facts({ money: D(3_000) }))!.cost.toNumber()).toBe(1_000);
    expect(advicePurchase(fund, facts({ money: D(20_000_000), fundRoom: D(60_000) }))!.cost.toNumber()).toBe(60_000);
    expect(advicePurchase(fund, facts({ money: D(500) }))!.refusal).toContain('от 1.00K ₡');
    // Сумму назвал сервер — берём её, но не больше, чем осталось.
    expect(advicePurchase({ ...fund, amount: '7000' }, facts())!.cost.toNumber()).toBe(7_000);
    expect(advicePurchase({ ...fund, amount: '7000' }, facts({ money: D(4_000) }))!.cost.toNumber()).toBe(4_000);
  });

  it('акции — в пределах дневного лимита вместе с комиссией', () => {
    expect(advicePurchase(stock, facts())!.cost.toNumber()).toBe(10_000);
    expect(advicePurchase(stock, facts({ stockRoom: D(1_000) }))!.cost.toNumber()).toBeCloseTo(1_001);
    expect(advicePurchase(stock, facts({ stockRoom: D(0) }))!.refusal).toContain('лимит');
    // Сверх предела дивидендов деньги просто лежали бы в бумаге.
    expect(advicePurchase(stock, facts({ money: D(18e6), stockRoom: D(3e6), dividendRoom: D(150_000) }))!.cost.toNumber()).toBeCloseTo(150_150);
    expect(isAdviceUseful(stock, facts({ dividendRoom: D(0) }))).toBe(false);
    expect(isAdviceUseful(stock, facts())).toBe(true);
    expect(advicePurchase(stock, facts({ money: D(0) }))!.refusal).toContain('пусто');
    expect(advicePurchase({ type: 'sell_stock', targetId: 'ores' }, facts())).toBeNull();
  });

  it('не показываем то, что ничего не даст', () => {
    expect(isAdviceUseful(fund, facts())).toBe(true);
    expect(isAdviceUseful(fund, facts({ fundRoom: D(999) }))).toBe(false);
    expect(isAdviceUseful({ type: 'sell_stock', targetId: 'ores' }, facts())).toBe(false);
    expect(isAdviceUseful({ type: 'sell_stock', targetId: 'ores' }, facts({ heldStocks: ['ores'] }))).toBe(true);
  });
});

describe('почему автоторговля стоит', () => {
  const trader = (patch: Partial<TraderFacts> = {}): TraderFacts => ({
    account: D(100_000), buyPercent: 10, minConfidence: 0.55, tradesLeft: 10, pricesLive: true,
    advice: [{ type: 'buy_fund', confidence: 0.6 }], ...patch,
  });

  it('всё в порядке — причины нет', () => {
    expect(traderIdleReason(trader())).toBeNull();
  });

  it('называет ту причину, которую можно исправить', () => {
    expect(traderIdleReason(trader({ account: D(0) }))).toEqual({
      text: 'Не покупает: на счёте в банке 0.00 ₡, а нужно от 1.00K ₡.', needsMoney: true,
    });
    expect(traderIdleReason(trader({ advice: [{ type: 'buy_fund', confidence: 0.546 }] }))!.text)
      .toBe('Не покупает: уверенность советов 54 %, а порог 55 %. Порог — в настройках ниже.');
    expect(traderIdleReason(trader({ advice: [{ type: 'sell_stock', confidence: 0.9 }] }))!.text).toContain('выгодных покупок');
    expect(traderIdleReason(trader({ tradesLeft: 0 }))!.text).toContain('следующем часу');
    expect(traderIdleReason(trader({ pricesLive: false }))!.text).toContain('торги закрыты');
  });
});

describe('лимит сделок', () => {
  it('прошёл час — сделки снова есть, хотя счётчик обнулит только следующий заход', () => {
    const now = 1_800_000_000_000;
    expect(tradesLeft({ tradesThisHour: 10, lastHourReset: now - 1000 }, now)).toBe(0);
    expect(tradesLeft({ tradesThisHour: 4, lastHourReset: now - 1000 }, now)).toBe(6);
    expect(tradesLeft({ tradesThisHour: 10, lastHourReset: now - 3_600_001 }, now)).toBe(10);
  });
});
