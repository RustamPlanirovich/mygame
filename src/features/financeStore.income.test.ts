/**
 * Доход вклада, акций и фондов (bigplan 72): виден в пределах часа и не печатает деньги — ни кредитом,
 * ни отсутствием, ни переводом часов.
 *
 * Часы сервера и часы игрока здесь РАЗНЫЕ: ради этого файл и отдельный от financeStore.test.ts.
 */
import type Decimal from 'break_eternity.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STOCK_DEFINITIONS } from '../core/constants/stocks';
import { D } from '../core/math/format';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const START = Date.UTC(2027, 0, 10);
/** Вклад: 0,6% в час. */
const VAULT = 0.006;
const STOCK = STOCK_DEFINITIONS.find((d) => d.id === 'ores')!;

type Module = typeof import('./financeStore');
let fin: Module;
let credits: Decimal;
let serverNow: number;
let online: boolean;
let quotes: { dayChange: number; dividendYield: number };

const store = () => fin.useFinanceStore.getState();
const bank = () => D(store().bank.balance).toNumber();
const savings = () => D(store().bank.savingsBalance).toNumber();
const saveCopy = () => JSON.parse(JSON.stringify(fin.serializeFinance()));

async function load(save: unknown) {
  vi.resetModules();
  fin = await import('./financeStore');
  fin.registerGameCreditsAdapter({
    read: () => credits,
    add: (a) => { credits = credits.add(a); },
    spend: (a) => {
      if (credits.lt(a)) return false;
      credits = credits.sub(a);
      return true;
    },
  });
  fin.hydrateFinance(save);
}

/** Один заход игрового цикла после ответа сервера; часы игрока идут вровень, если не сказано иначе. */
async function step(ms: number, clientMs = ms) {
  serverNow += ms;
  vi.setSystemTime(Date.now() + clientMs);
  await store().syncStockPricesFromServer();
  store().updateFinance();
}
async function play(ms: number) {
  for (let t = 0; t < ms; t += 5 * MIN) await step(5 * MIN);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  serverNow = START;
  online = true;
  quotes = { dayChange: 0, dividendYield: 0.03 };
  vi.stubGlobal('fetch', async () => {
    if (!online) throw new Error('нет связи');
    return {
      json: async () => ({
        ok: true,
        authoritative: true,
        timeMs: serverNow,
        stocks: STOCK_DEFINITIONS.map((d) => ({
          id: d.id, currentPrice: d.basePrice, previousClose: d.basePrice, volume: 1, ...quotes,
        })),
      }),
    };
  });
  credits = D(0);
  await load({ bank: { balance: '0', savingsBalance: '0' }, fundModel: 2 });
  // Таймеры новой партии встают по серверу.
  await step(5 * MIN);
  store().resetFinance();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const give = (patch: { balance?: string; savingsBalance?: string }) =>
  fin.useFinanceStore.setState((s) => ({ bank: { ...s.bank, ...patch, interestBase: patch.savingsBalance ?? s.bank.interestBase } }));

describe('доход виден в пределах часа', () => {
  it('20 000 ₡ в фонде роста: первая выплата через полчаса, за час — 320 ₡', async () => {
    give({ balance: '20000' });
    store().investInFund('growth_leaders', D(20_000));
    await play(25 * MIN);
    expect(bank()).toBe(0);
    expect(fin.incomeSummary().pending.toNumber()).toBeCloseTo((320 * 25) / 60, 6);
    expect(fin.incomeSummary().minutesToPayout).toBe(5);
    await play(5 * MIN);
    expect(bank()).toBeCloseTo(160, 6);
    await play(30 * MIN);
    expect(bank()).toBeCloseTo(320, 6);
    expect(Number(store().fundInvestments[0].incomeReceived)).toBeCloseTo(320, 6);
    expect(Number(store().stats.totalFundIncome)).toBeCloseTo(320, 6);
  });

  it('акции: ставка 3% биржи — 0,75% в час, и статистика их помнит', async () => {
    give({ balance: '100000' });
    store().buyStock(STOCK.id, D(10_000).div(STOCK.basePrice));
    const before = bank();
    await play(HOUR);
    expect(bank() - before).toBeCloseTo(75, 6);
    expect(Number(store().positions[0].dividendsReceived)).toBeCloseTo(75, 6);
    expect(Number(store().stats.totalDividends)).toBeCloseTo(75, 6);
  });

  it('фонд рискует: бумаги упали на 2% за сутки — выплата на 40% меньше, у вклада прежняя', async () => {
    give({ balance: '20000', savingsBalance: '20000' });
    store().investInFund('growth_leaders', D(20_000));
    quotes.dayChange = -2;
    await play(HOUR);
    expect(bank()).toBeCloseTo(320 * 0.6, 6);
    expect(savings() - 20_000).toBeCloseTo(20_000 * VAULT, 0);
  });

  it('начисленное не сгорает при продаже, а купленное перед выплатой получает только за своё время', async () => {
    give({ balance: '20000' });
    store().investInFund('growth_leaders', D(20_000));
    await play(25 * MIN);
    store().withdrawFromFund('growth_leaders', D(store().fundInvestments[0].shares));
    store().investInFund('tech_innovation', D(20_000));
    await play(5 * MIN);
    expect(bank()).toBeCloseTo(320 * (25 / 60) + 440 * (5 / 60), 6);
  });
});

describe('«за час принесёт» под формой — то, что придёт на самом деле (bigplan 73)', () => {
  it('фонд и вклад: обещанное сходится с выплаченным', async () => {
    give({ balance: '20000' });
    const promised = fin.extraIncomePerHour({ kind: 'fund', id: 'growth_leaders' }, D(20_000)).toNumber();
    store().investInFund('growth_leaders', D(20_000));
    await play(HOUR);
    expect(promised).toBeCloseTo(320, 6);
    expect(bank()).toBeCloseTo(promised, 6);

    const more = fin.extraIncomePerHour({ kind: 'vault' }, D(1000)).toNumber();
    expect(more).toBeCloseTo(1000 * VAULT, 6);
  });

  it('вклад выше потолка и вложенный долг не приносят ничего — и форма этого не обещает', () => {
    give({ savingsBalance: '1e12' });
    expect(fin.extraIncomePerHour({ kind: 'vault' }, D(1000)).toNumber()).toBe(0);
    give({ savingsBalance: '0' });
    fin.useFinanceStore.setState({ loans: [{ id: 'l', status: 'active', remainingBalance: '5000' } as never] });
    expect(fin.extraIncomePerHour({ kind: 'fund', id: 'growth_leaders' }, D(5000)).toNumber()).toBe(0);
    expect(fin.extraIncomePerHour({ kind: 'fund', id: 'growth_leaders' }, D(6000)).toNumber()).toBeCloseTo(16, 6);
  });

  it('акции: обещанные дивиденды сходятся с выплаченными (bigplan 77)', async () => {
    give({ balance: '100000' });
    const promised = fin.extraIncomePerHour({ kind: 'stock', id: STOCK.id }, D(10_000)).toNumber();
    store().buyStock(STOCK.id, D(10_000).div(STOCK.basePrice));
    const before = bank();
    await play(HOUR);
    expect(promised).toBeCloseTo(75, 6);
    expect(bank() - before).toBeCloseTo(promised, 6);
  });

  it('место под пределом: положенное ровно до него ещё приносит доход, а сверх — уже нет (bigplan 77)', () => {
    give({ savingsBalance: '400000' });
    const left = () => { const { cap, used } = fin.incomeRoom('vault'); return cap.sub(used); };
    expect(left().toNumber()).toBe(600_000);
    const whole = fin.extraIncomePerHour({ kind: 'vault' }, left()).toNumber();
    expect(whole).toBeCloseTo(600_000 * VAULT, 6);
    expect(fin.extraIncomePerHour({ kind: 'vault' }, left().mul(10)).toNumber()).toBeCloseTo(whole, 6);
    // Долг освобождает место: доход идёт только со своих денег.
    fin.useFinanceStore.setState({ loans: [{ id: 'l', status: 'active', remainingBalance: '100000' } as never] });
    expect(left().toNumber()).toBe(700_000);
    // Занято больше предела — места нет, а не «минус».
    give({ savingsBalance: '5000000' });
    expect(left().toNumber()).toBe(0);
    expect(fin.incomeRoom('fund').used.toNumber()).toBe(0);
  });
});

describe('«занял и вложил» не окупается', () => {
  /** Сутки игры: что осталось у игрока за вычетом долга. */
  async function dayWith(loan: number) {
    credits = D(0);
    store().resetFinance();
    give({ balance: '30000', savingsBalance: '20000' });
    store().recalculateNetWorth(credits);
    if (loan) {
      const taken = store().takeLoan('standard_loan', D(loan));
      expect(taken.error).toBeUndefined();
      expect(credits.toNumber()).toBe(loan);
      store().depositToBank(credits);
      credits = D(0);
    }
    store().investInFund('tech_innovation', D(store().bank.balance));
    await play(DAY);
    return D(store().netWorth).toNumber();
  }

  it('стандартный кредит на 25 000 ₡ целиком в самый доходный фонд — к концу суток игрок беднее, чем без него', async () => {
    const alone = await dayWith(0);
    const borrowed = await dayWith(25_000);
    expect(alone).toBeGreaterThan(50_000 + 10_000);
    expect(borrowed).toBeLessThan(alone);
    // Разница — проценты банка и упущенный с них доход, а не выигрыш и не разорение.
    expect(alone - borrowed).toBeLessThan(500);
  });

  it('заём у игрока: доход не растёт, а пока сервер о займах молчит, начисление ждёт и не пропадает', async () => {
    let debt: Decimal | null = null;
    fin.registerAdvisorBridge({
      serialize: () => undefined, hydrate: () => {}, reset: () => {}, dividendYield: () => null, playerDebt: () => debt,
      playerLoans: () => null,
      refreshPlayerLoans: () => {},
    });
    // 50 000 своих и 50 000 занятых у игрока — на вкладе.
    give({ savingsBalance: '100000' });
    await play(20 * MIN);
    expect(savings()).toBe(100_000);
    debt = D(50_000);
    await play(40 * MIN);
    // Час с половины вклада (проценты копятся на теле, поэтому точность — до рубля).
    expect(savings() - 100_000).toBeCloseTo(50_000 * VAULT, -1);
    expect(savings() - 100_000).toBeLessThan(100_000 * VAULT * 0.52);
  });

  it('честный заёмщик: сумма долга, платёж и срок кредита прежние', () => {
    give({ balance: '100000' });
    store().recalculateNetWorth(credits);
    const { loan } = store().takeLoan('standard_loan', D(20_000));
    // Рейтинг 600: 10,6% годовых на 30 дней — 0,89% сверху, одним платежом.
    expect(Number(loan!.remainingBalance)).toBeCloseTo(20_177.27, 1);
    expect(loan!.monthlyPayment).toBe(loan!.remainingBalance);
    expect(loan!.dueDate - loan!.startDate).toBe(30 * DAY);
  });
});

describe('отсутствие и часы', () => {
  it('закрытая на неделю вкладка возвращается с одной выплатой за полчаса, а вклад — за 12 часов', async () => {
    give({ balance: '20000', savingsBalance: '100000' });
    store().investInFund('growth_leaders', D(20_000));
    await play(HOUR);
    const paid = bank();
    const vault = savings();
    const save = saveCopy();
    serverNow += 7 * DAY;
    vi.setSystemTime(Date.now() + 7 * DAY);
    await load(save);
    for (let i = 0; i < 5; i++) await step(1000, MIN + 1);
    expect(bank() - paid).toBeCloseTo(160, 0);
    expect(savings() - vault).toBeCloseTo(vault * VAULT * 12, 0);
  });

  it('часы игрока вперёд на год, сколько угодно раз, не приносят ничего', async () => {
    give({ balance: '20000', savingsBalance: '100000' });
    store().investInFund('growth_leaders', D(20_000));
    for (let i = 0; i < 10; i++) await step(0, 365 * DAY);
    expect(bank()).toBe(0);
    expect(savings()).toBe(100_000);
  });

  it('таймеры, поставленные по спешащим часам, встают на время сервера и не молчат', async () => {
    give({ balance: '20000', savingsBalance: '100000' });
    store().investInFund('growth_leaders', D(20_000));
    const ahead = serverNow + 30 * DAY;
    fin.useFinanceStore.setState((s) => ({
      bank: { ...s.bank, lastInterestPaid: ahead },
      lastDividendPayout: ahead,
      incomeAccrual: { ...s.incomeAccrual, at: ahead },
    }));
    await play(HOUR + 5 * MIN);
    expect(bank()).toBeGreaterThan(150);
    expect(savings()).toBeGreaterThan(100_000 + 100_000 * VAULT * 0.9);
  });

  it('взнос, сделанный до ответа сервера, не получает проценты за часы отсутствия', async () => {
    give({ savingsBalance: '1000' });
    await play(5 * MIN);
    const save = saveCopy();
    serverNow += 12 * HOUR;
    vi.setSystemTime(Date.now() + 12 * HOUR);
    await load(save);
    store().depositToBank(D(900_000));
    expect(store().depositToSavings(D(900_000))).toBe(true);
    await step(1000);
    expect(savings() - 901_000).toBeLessThan(1000 * VAULT * 13);
    await play(10 * MIN);
    expect(savings() - 901_000).toBeGreaterThan(400);
  });
});

describe('партия, начатая до новых сроков', () => {
  /** Как в сейве прежней сборки: рост сидит в стоимости пая, поля incomeAccrual нет. */
  const oldSave = (sinceSave: number) => ({
    bank: { balance: '0', savingsBalance: '50000', lastInterestPaid: serverNow - sinceSave },
    fundModel: 2,
    fundInvestments: [{
      fundId: 'tech_innovation', shares: '1000', investedAmount: '100000', currentValue: '100497', unrealizedPnL: '497', investmentDate: 0,
    }],
    positions: [{
      stockId: STOCK.id, shares: String(100_000 / STOCK.basePrice), avgBuyPrice: String(STOCK.basePrice), totalInvested: '100000',
      currentValue: '100000', unrealizedPnL: '0', unrealizedPnLPercent: 0, dividendsReceived: '0', firstPurchaseDate: 0,
    }],
    // Недельная выплата была почти готова.
    lastDividendPayout: serverNow - 6.9 * DAY,
    lastStockUpdate: START - 7 * DAY,
  });

  it('паи стоят столько же, повторная загрузка ничего не добавляет', async () => {
    // 11 суток роста по 16,5% в год — 0,497%.
    await load(oldSave(MIN));
    await step(1000, MIN + 1);
    expect(Number(store().fundInvestments[0].currentValue)).toBeCloseTo(100_497, 0);
    const again = saveCopy();
    await load(again);
    expect(store().fundInvestments[0].shares).toBe(again.fundInvestments[0].shares);
  });

  it('разовой огромной выплаты нет: не больше получаса дохода', async () => {
    await load(oldSave(MIN));
    for (let i = 0; i < 5; i++) await step(1000, MIN + 1);
    expect(bank()).toBeCloseTo((100_497 * 0.022 + 100_000 * 0.0075) / 2, -1);
    expect(bank()).toBeLessThan(2000);
  });

  it('проценты по вкладу за отсутствие — те же, что и раньше', async () => {
    await load(oldSave(3 * HOUR));
    await step(1000, MIN + 1);
    expect(savings() - 50_000).toBeCloseTo(50_000 * VAULT * 3, 6);
  });

  it('битое начисление в сейве не превращает счёт в NaN', async () => {
    await load({ ...oldSave(MIN), incomeAccrual: { at: 'вчера', stocks: { ores: 'NaN', x: null }, funds: [1, 2] } });
    for (let i = 0; i < 3; i++) await step(1000, MIN + 1);
    expect(Number.isFinite(bank())).toBe(true);
  });
});
