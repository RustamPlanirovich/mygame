/**
 * Финансы не печатают деньги (аудит 12.2026, п. 26, 36, 37, 40–43, 129, 131, 132, 174).
 *
 * Каждый тест поднимает стор заново: доверие к ценам и время сервера живут в модуле, а не в
 * состоянии. Биржу изображает подставной fetch.
 */
import type Decimal from 'break_eternity.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STOCK_DEFINITIONS } from '../core/constants/stocks';
import { D } from '../core/math/format';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const START = Date.UTC(2027, 0, 10);

type Module = typeof import('./financeStore');
let fin: Module;
let credits: Decimal;
/** Цена на сервере как доля базовой; null — связи нет. */
let market: number | null;

const store = () => fin.useFinanceStore.getState();
const setBank = (patch: { balance?: string; savingsBalance?: string }) =>
  fin.useFinanceStore.setState((s) => ({ bank: { ...s.bank, ...patch } }));

/** Опрос цен не чаще раза в минуту — поэтому перед каждым шагаем на минуту. */
async function sync() {
  vi.setSystemTime(Date.now() + MIN + 1);
  await store().syncStockPricesFromServer();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  market = 1;
  vi.stubGlobal('fetch', async () => {
    if (market === null) throw new Error('нет связи');
    return {
      json: async () => ({
        ok: true,
        authoritative: true,
        timeMs: Date.now(),
        stocks: STOCK_DEFINITIONS.map((d) => ({
          id: d.id,
          currentPrice: d.basePrice * market!,
          previousClose: d.basePrice,
          dayChange: 0,
          volume: 1,
          dividendYield: 0.03,
        })),
      }),
    };
  });
  vi.resetModules();
  fin = await import('./financeStore');
  credits = D(0);
  fin.registerGameCreditsAdapter({
    read: () => credits,
    add: (a) => { credits = credits.add(a); },
    spend: (a) => {
      if (credits.lt(a)) return false;
      credits = credits.sub(a);
      return true;
    },
  });
  fin.hydrateFinance({ bank: { balance: '0', savingsBalance: '0' }, fundModel: 2 });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const STOCK = STOCK_DEFINITIONS[0];

describe('торги только по ценам сервера (п. 36)', () => {
  it('до первого ответа ни купить, ни продать нельзя, после — можно', async () => {
    setBank({ balance: '1000000' });
    expect(store().buyStock(STOCK.id, D(1)).success).toBe(false);
    expect(store().investInFund('stable_index', D(5000)).success).toBe(false);
    await sync();
    expect(store().stockPricesLive).toBe(true);
    expect(store().buyStock(STOCK.id, D(1)).success).toBe(true);
    expect(store().investInFund('stable_index', D(5000)).success).toBe(true);
  });

  it('связь пропала: один сбой не закрывает биржу, 15 минут без ответа — закрывают', async () => {
    setBank({ balance: '1000000' });
    await sync();
    store().buyStock(STOCK.id, D(1));
    market = null;
    await sync();
    expect(store().sellStock(STOCK.id, D(0.5)).success).toBe(true);
    vi.setSystemTime(Date.now() + 15 * MIN);
    expect(store().sellStock(STOCK.id, D(0.5)).success).toBe(false);
  });

  it('загрузка другого слота не возвращает базовые цены', async () => {
    market = 1.3;
    await sync();
    fin.hydrateFinance(undefined);
    fin.hydrateFinance({ bank: { balance: '1000000' } });
    expect(Number(store().stocks[0].currentPrice)).toBeCloseTo(STOCK.basePrice * 1.3, 6);
  });

  it('локальный симулятор не переоценивает портфель', async () => {
    setBank({ balance: '1000000' });
    await sync();
    store().buyStock(STOCK.id, D(10));
    const value = store().positions[0].currentValue;
    market = null;
    for (let i = 0; i < 20; i++) {
      await sync();
      vi.setSystemTime(Date.now() + 5 * MIN);
      store().updateFinance();
    }
    expect(store().stocks[0].currentPrice).not.toBe(String(STOCK.basePrice));
    expect(store().positions[0].currentValue).toBe(value);
  });
});

describe('покупка добирает недостающее из кассы (bigplan 73)', () => {
  const FEE = 0.001;
  const total = () =>
    credits
      .add(store().bank.balance)
      .add(store().bank.savingsBalance)
      .add(store().positions.reduce((sum, p) => sum.add(p.currentValue), D(0)))
      .add(store().fundInvestments.reduce((sum, i) => sum.add(i.currentValue), D(0)));

  it('фонд: сначала счёт, остальное из кассы, вместе денег столько же', async () => {
    await sync();
    setBank({ balance: '750' });
    credits = D(9000);
    const before = total();
    expect(store().investInFund('stable_index', D(5000))).toEqual({ success: true });
    expect(store().bank.balance).toBe('0');
    expect(credits.toNumber()).toBe(9000 - 4250);
    expect(D(store().fundInvestments[0].currentValue).toNumber()).toBe(5000);
    expect(total().sub(before).abs().toNumber()).toBeLessThan(1e-6);
  });

  it('хватает счёта — касса не тронута', async () => {
    await sync();
    setBank({ balance: '6000' });
    credits = D(9000);
    store().investInFund('stable_index', D(5000));
    expect(credits.toNumber()).toBe(9000);
    expect(store().bank.balance).toBe('1000');
  });

  it('акции: из кассы берётся и комиссия, теряется только она', async () => {
    await sync();
    setBank({ balance: '100' });
    credits = D(50_000);
    const before = total();
    const cost = STOCK.basePrice * 3;
    expect(store().buyStock(STOCK.id, D(3))).toEqual({ success: true });
    expect(store().bank.balance).toBe('0');
    expect(credits.toNumber()).toBeCloseTo(50_000 + 100 - cost * (1 + FEE), 6);
    expect(before.sub(total()).toNumber()).toBeCloseTo(cost * FEE, 6);
  });

  it('не хватает даже вместе — не меняется ничего, а отказ говорит о деньгах целиком', async () => {
    await sync();
    setBank({ balance: '1000' });
    credits = D(2000);
    const refused = store().investInFund('stable_index', D(5000));
    expect(refused.success).toBe(false);
    expect(refused.error).toContain('в кассе базы вместе');
    expect(store().buyStock(STOCK.id, D(1000)).success).toBe(false);
    expect([credits.toNumber(), store().bank.balance]).toEqual([2000, '1000']);
    expect(store().fundInvestments).toHaveLength(0);
    expect(store().positions).toHaveLength(0);
  });

  it('услуги банка оплачиваются тем же порядком', () => {
    setBank({ balance: '100' });
    credits = D(400);
    expect(store().payFromAccount(D(501)).success).toBe(false);
    expect([credits.toNumber(), store().bank.balance]).toEqual([400, '100']);
    expect(store().payFromAccount(D(300)).success).toBe(true);
    expect([credits.toNumber(), store().bank.balance]).toEqual([200, '0']);
  });

  it('отказ сделки по другой причине кассу не трогает', async () => {
    setBank({ balance: '0' });
    credits = D(1_000_000);
    // Цен сервера ещё нет.
    expect(store().investInFund('stable_index', D(5000)).success).toBe(false);
    expect(store().buyStock(STOCK.id, D(1)).success).toBe(false);
    await sync();
    // Меньше минимума и сверх дневного лимита.
    expect(store().investInFund('stable_index', D(1)).success).toBe(false);
    expect(store().buyStock(STOCK.id, D(900_000).div(STOCK.basePrice)).success).toBe(false);
    expect(credits.toNumber()).toBe(1_000_000);
  });

  it('касса отказала между проверкой и списанием — покупки нет, деньги на месте', async () => {
    await sync();
    setBank({ balance: '1000' });
    credits = D(9000);
    fin.registerGameCreditsAdapter({ read: () => credits, add: () => {}, spend: () => false });
    expect(store().investInFund('stable_index', D(5000)).success).toBe(false);
    expect(store().buyStock(STOCK.id, D(3000).div(STOCK.basePrice)).success).toBe(false);
    expect([credits.toNumber(), store().bank.balance]).toEqual([9000, '1000']);
    expect(store().fundInvestments).toHaveLength(0);
    expect(store().positions).toHaveLength(0);
  });
});

describe('перевод между кассой, счётом и вкладом (bigplan 73)', () => {
  const money = () => [credits.toNumber(), Number(store().bank.balance), Number(store().bank.savingsBalance)];

  it('любой перевод — один шаг, сумма трёх мест не меняется', () => {
    credits = D(1000);
    setBank({ balance: '500', savingsBalance: '200' });
    expect(store().transferMoney('cash', 'savings', D(300)).success).toBe(true);
    expect(money()).toEqual([700, 500, 500]);
    expect(store().transferMoney('savings', 'cash', D(500)).success).toBe(true);
    expect(money()).toEqual([1200, 500, 0]);
    expect(store().transferMoney('account', 'savings', D(500)).success).toBe(true);
    expect(money()).toEqual([1200, 0, 500]);
    expect(store().transferMoney('cash', 'account', D(200)).success).toBe(true);
    expect(money()).toEqual([1000, 200, 500]);
    expect(store().bank.stats.totalDeposited).toBe('800');
    expect(store().bank.stats.totalWithdrawn).toBe('500');
  });

  it('больше, чем есть, и залог по кредиту не переводятся', () => {
    credits = D(100);
    setBank({ balance: '0', savingsBalance: '1000' });
    fin.useFinanceStore.setState({
      loans: [{ id: 'l', status: 'active', remainingBalance: '900', collateral: { type: 'savings', value: '800', description: '' } } as never],
    });
    expect(store().transferMoney('cash', 'savings', D(101)).success).toBe(false);
    expect(store().transferMoney('savings', 'cash', D(201)).error).toContain('залог по кредиту');
    expect(store().transferMoney('account', 'cash', D(1)).success).toBe(false);
    expect(money()).toEqual([100, 0, 1000]);
    expect(store().transferMoney('savings', 'cash', D(200)).success).toBe(true);
    expect(money()).toEqual([300, 0, 800]);
  });

  it('касса отказала — на вклад ничего не пришло', () => {
    credits = D(1000);
    fin.registerGameCreditsAdapter({ read: () => credits, add: () => {}, spend: () => false });
    expect(store().transferMoney('cash', 'savings', D(300)).success).toBe(false);
    expect(money()).toEqual([1000, 0, 0]);
  });
});

describe('дневной лимит покупок (п. 129)', () => {
  it('пятая часть чистой стоимости в сутки, продажа лимит не возвращает', async () => {
    setBank({ balance: '1000000' });
    await sync();
    const price = D(STOCK.basePrice);
    expect(store().buyStock(STOCK.id, D(150_000).div(price)).success).toBe(true);
    expect(store().sellStock(STOCK.id, D(150_000).div(price)).success).toBe(true);
    const second = store().buyStock(STOCK.id, D(100_000).div(price));
    expect(second.success).toBe(false);
    expect(second.error).toContain('Дневной лимит');

    vi.setSystemTime(Date.now() + DAY);
    await sync();
    expect(store().buyStock(STOCK.id, D(100_000).div(price)).success).toBe(true);
  });

  it('счётчик переживает перезагрузку', async () => {
    setBank({ balance: '1000000' });
    await sync();
    store().buyStock(STOCK.id, D(150_000).div(STOCK.basePrice));
    fin.hydrateFinance(JSON.parse(JSON.stringify(fin.serializeFinance())));
    expect(store().getStockBuyAllowance().left.lt(60_000)).toBe(true);
  });
});

describe('фонды (п. 26)', () => {
  it('час пересчётов раз в 5 секунд при бумагах на 5% дороже базы не умножает пай', async () => {
    market = 1.05;
    setBank({ balance: '1000000' });
    await sync();
    // Сразу после ответа сервера: пай уже пересчитан, начальные 100 ₡ купить нельзя.
    store().investInFund('stable_index', D(100_000));
    for (let i = 0; i < 720; i++) store().updateFundPrices();
    expect(Number(store().fundInvestments[0].currentValue)).toBeCloseTo(100_000, 0);
  });

  it('паи из старого сейва: вложенное не теряется, накрутка не засчитывается', () => {
    const invested = (shares: string) => [{
      fundId: 'stable_index', shares, investedAmount: '10000', currentValue: '360000', unrealizedPnL: '350000', investmentDate: 0,
    }];
    // Куплено по накрученной цене 3600 — паёв мало, но внесённое на месте.
    fin.hydrateFinance({ fundInvestments: invested('2.7') });
    expect(Number(store().fundInvestments[0].currentValue)).toBe(10_000);
    // Куплено по 100, накручено не было — столько и стоит.
    fin.hydrateFinance({ fundInvestments: invested('120') });
    expect(Number(store().fundInvestments[0].currentValue)).toBe(12_000);
    // Повторная загрузка нового сейва ничего не пересчитывает.
    const saved = JSON.parse(JSON.stringify(fin.serializeFinance()));
    fin.hydrateFinance(saved);
    expect(store().fundInvestments).toEqual(saved.fundInvestments);
  });
});

describe('чистая стоимость (п. 42, 194)', () => {
  it('перевод в банк её не меняет', () => {
    credits = D(1000);
    store().recalculateNetWorth(credits);
    credits = D(400);
    store().depositToBank(D(600));
    store().recalculateNetWorth(credits);
    expect(Number(store().netWorth)).toBe(1000);
  });

  it('точка истории — раз в 5 минут, поэтому 288 точек и есть сутки', () => {
    for (let i = 0; i < 1200; i++) {
      store().recalculateNetWorth(D(i));
      vi.setSystemTime(Date.now() + 500);
    }
    expect(store().netWorthHistory).toHaveLength(2);
  });

  it('считается и при закрытой панели', () => {
    credits = D(777);
    store().updateFinance();
    expect(Number(store().netWorth)).toBe(777);
  });
});

describe('кредиты', () => {
  it('лимит карточки действует, даже если общий больше (п. 132)', () => {
    credits = D(40_000_000);
    store().recalculateNetWorth(credits);
    expect(store().takeLoan('quick_loan', D(20_000_000)).success).toBe(false);
    expect(store().takeLoan('quick_loan', D(6000)).success).toBe(true);
  });

  it('предел общий на все долги: три кредита подряд не дают больше, чем один (bigplan 71)', () => {
    credits = D(1000);
    const taken: number[] = [];
    // Каждый раз просим всё, что дают: по стандартному кредиту при рейтинге 600 — до 30 000 ₡.
    for (const ask of [30_000, 25_000, 15_000, 6000, 5000]) {
      if (store().takeLoan('standard_loan', D(ask)).success) taken.push(ask);
    }
    expect(taken).toEqual([30_000]);
    expect(store().takeLoan('quick_loan', D(1000)).error).toContain('уже должны');
    // Занял немного — остаток предела доступен.
    expect(store().payOffLoan(store().loans[0].id).success).toBe(true);
    expect(store().takeLoan('standard_loan', D(5000)).success).toBe(true);
    expect(store().takeLoan('standard_loan', D(20_000)).success).toBe(true);
  });

  it('взятые в долг деньги не поднимают предел следующего кредита (bigplan 71)', () => {
    credits = D(0);
    store().recalculateNetWorth(credits);
    const before = D(store().maxLoanCapacity);
    store().takeLoan('standard_loan', D(20_000));
    store().recalculateNetWorth(credits);
    // Занял 20 000 — предел упал на весь долг, а не на половину.
    expect(before.sub(store().maxLoanCapacity).toNumber()).toBeGreaterThanOrEqual(20_000);
  });

  it('бизнес-кредит оформляется под залог вклада, и залог нельзя снять до погашения (п. 41)', () => {
    fin.useFinanceStore.setState({ creditScore: 800 });
    credits = D(1e6);
    expect(store().takeLoan('business_loan', D(100_000)).error).toContain('залог');

    setBank({ savingsBalance: '60000' });
    expect(store().takeLoan('business_loan', D(100_000)).success).toBe(true);
    expect(store().withdrawFromSavings(D(20_000))).toBe(false);
    expect(store().withdrawFromSavings(D(10_000))).toBe(true);

    expect(store().payOffLoan(store().loans[0].id).success).toBe(true);
    expect(store().withdrawFromSavings(D(50_000))).toBe(true);
  });

  it('досрочное погашение закрывает кредит (п. 131)', () => {
    credits = D(100_000);
    store().takeLoan('standard_loan', D(5000));
    expect(store().payOffLoan(store().loans[0].id).success).toBe(true);
    expect(store().loans[0].status).toBe('paid');
    expect(Number(store().totalDebt)).toBe(0);
    // Взял и сразу вернул — заработать на этом нельзя.
    expect(credits.lte(100_000)).toBe(true);
  });

  it('переплата не пропадает: списывается только долг (п. 37)', () => {
    credits = D(1_000_000);
    store().takeLoan('quick_loan', D(1000));
    const debt = D(store().loans[0].remainingBalance);
    store().makePayment(store().loans[0].id, D(100_000));
    expect(credits.eq(D(1_001_000).sub(debt))).toBe(true);
  });

  it('копеечные платежи и «взял — вернул» рейтинг не поднимают (п. 132)', () => {
    credits = D(1_000_000);
    store().takeLoan('standard_loan', D(5000));
    const score = store().creditScore;
    for (let i = 0; i < 130; i++) store().makePayment(store().loans[0].id, D(0.01));
    store().payOffLoan(store().loans[0].id);
    expect(store().creditScore).toBe(score);
  });

  it('дефолт взыскивает долг: залог, кредиты колонии, счёт; остаток закрывает новые кредиты (п. 37)', () => {
    fin.useFinanceStore.setState({ creditScore: 800 });
    credits = D(1e6);
    setBank({ savingsBalance: '50000', balance: '10000' });
    store().takeLoan('business_loan', D(100_000));
    credits = D(20_000);

    const debts: number[] = [];
    for (let i = 0; i < 3; i++) {
      vi.setSystemTime(store().loans[0].nextPaymentDate + 1);
      for (let k = 0; k < 5; k++) store().checkAllLoans();
      debts.push(Number(store().loans[0].remainingBalance));
    }
    const loan = store().loans[0];
    expect(loan.status).toBe('defaulted');
    expect(store().stats.loansDefaulted).toBe(1);
    expect(Number(store().bank.savingsBalance)).toBe(0);
    expect(Number(store().bank.balance)).toBe(0);
    expect(credits.toNumber()).toBe(0);
    // Долг со штрафами минус взысканные 80 000.
    expect(debts[2]).toBeCloseTo(debts[1] * 1.05 - 80_000, 4);

    credits = D(1e6);
    expect(store().takeLoan('quick_loan', D(1000)).error).toContain('дефолт');
    expect(store().payOffLoan(loan.id).success).toBe(true);
    expect(credits.toNumber()).toBeCloseTo(1e6 - debts[2], 4);
    expect(store().takeLoan('quick_loan', D(1000)).error).toContain('дн.');
    vi.setSystemTime(Date.now() + 8 * DAY);
    expect(store().takeLoan('quick_loan', D(1000)).success).toBe(true);
  });

  describe('банк списывает платёж сам (bigplan 77)', () => {
    type Notice = Parameters<NonNullable<import('./financeStore').GameCreditsAdapter['notice']>>[0];
    let told: Notice[];
    const loan = () => store().loans[0];
    beforeEach(() => {
      told = [];
      fin.registerGameCreditsAdapter({
        read: () => credits,
        add: (a: Decimal) => { credits = credits.add(a); },
        spend: (a: Decimal) => {
          if (credits.lt(a)) return false;
          credits = credits.sub(a);
          return true;
        },
        notice: (n) => told.push(n),
      });
      fin.useFinanceStore.setState({ creditScore: 800 });
      setBank({ savingsBalance: '50000' });
      credits = D(1e6);
      store().takeLoan('business_loan', D(100_000));
    });

    it('срок наступил, в кассе хватает — взнос списан, просрочки и штрафа нет', () => {
      const [debt, payment, first] = [D(loan().remainingBalance), D(loan().monthlyPayment), loan().nextPaymentDate];
      const score = store().creditScore;
      credits = D(50_000);
      vi.setSystemTime(first - 1);
      store().checkAllLoans();
      expect(credits.toNumber()).toBe(50_000);
      vi.setSystemTime(first + 1);
      for (let i = 0; i < 5; i++) store().checkAllLoans();
      expect(credits.toNumber()).toBeCloseTo(50_000 - payment.toNumber(), 6);
      expect(Number(loan().remainingBalance)).toBeCloseTo(debt.sub(payment).toNumber(), 6);
      expect(loan()).toMatchObject({ missedPayments: 0, nextPaymentDate: first + 30 * DAY });
      expect(store().creditScore).toBeGreaterThan(score);
      expect(told.filter((n) => n.title.startsWith('Платёж по кредиту списан'))).toHaveLength(1);
      expect(told.at(-1)!.link).toEqual({ to: 'finance', tab: 'loans', loans: 'bank' });
    });

    it('внёс часть сам — банк возьмёт только остаток взноса', () => {
      const payment = Number(loan().monthlyPayment);
      store().makePayment(loan().id, D(10_000.1));
      const [before, first] = [credits, loan().nextPaymentDate];
      vi.setSystemTime(first + 1);
      store().checkAllLoans();
      expect(before.sub(credits).toNumber()).toBeCloseTo(payment - 10_000.1, 6);
      expect(loan()).toMatchObject({ missedPayments: 0, nextPaymentDate: first + 30 * DAY });
    });

    it('не было полгода — все платежи прошли, кредит закрыт, сообщение одно', () => {
      const debt = Number(loan().remainingBalance);
      const before = credits;
      vi.setSystemTime(START + 180 * DAY);
      store().checkAllLoans();
      expect(loan().status).toBe('paid');
      expect(before.sub(credits).toNumber()).toBeCloseTo(debt, 4);
      expect(told.map((n) => n.title)).toEqual([expect.stringMatching(/^Платежи по кредиту списаны \(3\)/)]);
      expect(told[0].message).toContain('закрыт');
    });

    it('не хватает хоть немного — не берёт ничего, дальше обычная просрочка', () => {
      credits = D(loan().monthlyPayment).sub(1);
      const before = credits.toNumber();
      vi.setSystemTime(loan().nextPaymentDate + 1);
      store().checkAllLoans();
      expect(credits.toNumber()).toBe(before);
      expect(loan().missedPayments).toBe(1);
      expect(told.map((n) => n.type)).toEqual(['warning']);
    });

    it('за сутки предупреждает один раз на срок — и после загрузки сейва тоже', () => {
      const first = loan().nextPaymentDate;
      vi.setSystemTime(first - 25 * 3_600_000);
      store().checkAllLoans();
      expect(told).toEqual([]);
      credits = D(100);
      vi.setSystemTime(first - 23 * 3_600_000);
      store().checkAllLoans();
      fin.hydrateFinance(JSON.parse(JSON.stringify(fin.serializeFinance())));
      store().checkAllLoans();
      expect(told).toHaveLength(1);
      expect(told[0]).toMatchObject({ type: 'warning', title: expect.stringContaining('Скоро платёж') });
      credits = D(1e6);
      vi.setSystemTime(first + 1);
      store().checkAllLoans();
      vi.setSystemTime(first + 30 * DAY - 3_600_000);
      store().checkAllLoans();
      expect(told.map((n) => n.type)).toEqual(['warning', 'success', 'info']);
    });
  });

  it('старый дефолт, случившийся за 15 секунд, ничего не взыскивает и не запрещает', () => {
    credits = D(100_000);
    const old = { id: 'x', principal: '1000', interestRate: 0.1, termDays: 7, remainingBalance: '1100', monthlyPayment: '1100', startDate: 0, dueDate: 0, nextPaymentDate: 0, status: 'defaulted', missedPayments: 3, paymentHistory: [] };
    fin.hydrateFinance({ loans: [old], creditScore: 600 });
    store().updateFinance();
    expect(credits.toNumber()).toBe(100_000);
    expect(Number(store().totalDebt)).toBe(0);
    expect(store().takeLoan('quick_loan', D(1000)).success).toBe(true);
  });
});

describe('списки не растут без конца (п. 174)', () => {
  it('история рейтинга и сделки обрезаются при загрузке и в игре', async () => {
    const events = Array.from({ length: 500 }, (_, i) => ({ type: 'new_loan', change: 0, timestamp: i, description: '' }));
    fin.hydrateFinance({ creditScoreHistory: events, stockTransactions: events, bank: { balance: '1000000' } });
    expect(store().creditScoreHistory).toHaveLength(100);
    await sync();
    store().buyStock(STOCK.id, D(1));
    expect(store().stockTransactions).toHaveLength(100);
    expect(store().stockTransactions[99]).toMatchObject({ type: 'buy' });
  });
});

describe('советник в снимке финансов (п. 43)', () => {
  it('пока советник не подключён, его секция возвращается в сейв нетронутой', () => {
    fin.hydrateFinance({ advisor: { advisor: { tier: 'premium' } } });
    expect(fin.serializeFinance().advisor).toEqual({ advisor: { tier: 'premium' } });
  });
});
