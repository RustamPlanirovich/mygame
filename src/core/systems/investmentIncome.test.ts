/** Доход с вложений: сроки по длине забега и без печати денег (аудит 12.2026, п. 40; bigplan 72). */
import { afterEach, describe, expect, it } from 'vitest';
import { DIVIDEND_PRINCIPAL_CAP, FUND_PRINCIPAL_CAP } from '../constants/financeParams';
import { FUND_DEFINITIONS, getFundDefinition, oldFundGrowth } from '../constants/funds';
import { FINANCE_CONFIG } from '../gameTypes.finance';
import { D } from '../math/format';
import { seededRng } from '../math/seededRng';
import { setTuningOverrides } from '../tuning/tuning';
import {
  addPending,
  clampDividendYield,
  creditedHours,
  DIVIDEND_YIELD_CAP,
  dividendHourlyRate,
  fundHourlyRate,
  incomePerHour,
  type IncomeSource,
  pendingTotal,
  unsecuredDebt,
  withoutDebt,
} from './investmentIncome';

const MIN = 60_000;
const HOUR = 60 * MIN;
const PAYOUT = 30 * MIN;
const CAP = D(200_000);
const VAULT_HOURLY = FINANCE_CONFIG.SAVINGS_INTEREST_RATE * (HOUR / FINANCE_CONFIG.INTEREST_INTERVAL_MS);
/** Все бумаги за сутки сдвинулись на `percent` процентов. */
const moved = (fundId: string, percent: number) =>
  getFundDefinition(fundId)!.composition.map((c) => ({ id: c.stockId, dayChange: percent }));

afterEach(() => setTuningOverrides({}));

describe('ставка за час', () => {
  it('бумага: 4% — это 1% в час; мусор — ноль, сверх потолка — потолок', () => {
    expect(dividendHourlyRate(0.04)).toBeCloseTo(0.01, 12);
    expect(clampDividendYield(5)).toBe(DIVIDEND_YIELD_CAP);
    for (const bad of ['3%', NaN, -1, null, undefined]) expect(dividendHourlyRate(bad)).toBe(0);
  });

  it('фонд: спокойный рынок — ставка с карточки, рост бумаг на 1% — выплата больше на 20%', () => {
    const fund = getFundDefinition('growth_leaders')!;
    expect(fundHourlyRate(fund, moved(fund.id, 0))).toBeCloseTo(0.016, 12);
    expect(fundHourlyRate(fund, moved(fund.id, 1))).toBeCloseTo(0.016 * 1.2, 12);
    expect(fundHourlyRate(fund, moved(fund.id, -2))).toBeCloseTo(0.016 * 0.6, 12);
  });

  it('пределы — от нуля до двойной: обвал не отбирает деньги, взлёт их не печатает', () => {
    for (const fund of FUND_DEFINITIONS) {
      expect(fundHourlyRate(fund, moved(fund.id, -90))).toBe(0);
      expect(fundHourlyRate(fund, moved(fund.id, 900))).toBeCloseTo(fund.hourlyIncome * 2, 12);
      expect(fundHourlyRate(fund, [])).toBeCloseTo(fund.hourlyIncome, 12);
    }
  });

  it('любой фонд обычно платит больше вклада, и чем выше риск, тем больше', () => {
    const byRisk = [...FUND_DEFINITIONS].sort((a, b) => a.riskLevel - b.riskLevel);
    for (const fund of byRisk) expect(fund.hourlyIncome, fund.id).toBeGreaterThan(VAULT_HOURLY);
    for (let i = 1; i < byRisk.length; i++) {
      if (byRisk[i].riskLevel > byRisk[i - 1].riskLevel) {
        expect(byRisk[i].hourlyIncome).toBeGreaterThan(byRisk[i - 1].hourlyIncome);
      }
    }
  });
});

describe('доход за час', () => {
  it('ниже потолка — ставка от стоимости; за час видно: 20 000 ₡ в фонде роста — 320 ₡', () => {
    expect(incomePerHour([{ id: 'a', value: D(20_000), hourlyRate: 0.016 }], CAP).total.toNumber()).toBeCloseTo(320, 9);
  });

  it('портфель в миллиард приносит столько же, сколько портфель под потолок', () => {
    const at = (value: number) => incomePerHour([{ id: 'a', value: D(value), hourlyRate: 0.02 }], CAP).total.toNumber();
    expect(at(1e9)).toBeCloseTo(at(200_000), 6);
    expect(at(1e9)).toBeCloseTo(4000, 6);
  });

  it('потолок срезает всех пропорционально, порядок не важен, бесплатные бумаги места не занимают', () => {
    const a = { id: 'a', value: D(600_000), hourlyRate: 0.01 };
    const b = { id: 'b', value: D(200_000), hourlyRate: 0.02 };
    const free = { id: 'c', value: D(1e9), hourlyRate: 0 };
    const direct = incomePerHour([a, b, free], CAP);
    expect(direct.byId.get('a')!.toNumber()).toBeCloseTo(1500, 6);
    expect(direct.byId.get('b')!.toNumber()).toBeCloseTo(1000, 6);
    expect(incomePerHour([free, b, a], CAP).total.toNumber()).toBeCloseTo(direct.total.toNumber(), 6);
  });
});

describe('долг вычитается из вложенного', () => {
  const income = (sources: IncomeSource[], debt: number, cap = CAP) =>
    incomePerHour(withoutDebt(sources, D(debt)), cap).total.toNumber();

  it('сначала из самого доходного; больше вложенного не вычтешь', () => {
    const sources = [{ id: 'vault', value: D(100), hourlyRate: 0.01 }, { id: 'fund', value: D(100), hourlyRate: 0.02 }];
    expect(income(sources, 0)).toBeCloseTo(3, 12);
    expect(income(sources, 100)).toBeCloseTo(1, 12);
    expect(income(sources, 150)).toBeCloseTo(0.5, 12);
    expect(income(sources, 1e9)).toBe(0);
    expect(income(sources, -50)).toBeCloseTo(3, 12);
  });

  it('то, что и так лежит сверх потолка, долг съедает первым', () => {
    const sources = [{ id: 'a', value: D(500_000), hourlyRate: 0.01 }];
    expect(income(sources, 300_000)).toBeCloseTo(income(sources, 0), 9);
    expect(income(sources, 400_000)).toBeCloseTo(income(sources, 0) / 2, 9);
  });

  it('занял сколько угодно и вложил куда угодно — доход не больше, чем без займа', () => {
    const rnd = seededRng(72);
    const rates = [VAULT_HOURLY, ...FUND_DEFINITIONS.map((f) => f.hourlyIncome), 0.015, 0];
    let same = 0;
    for (let i = 0; i < 5000; i++) {
      const own = rates.map((hourlyRate, id) => ({
        id: String(id), hourlyRate: hourlyRate * rnd() * 2, value: D(rnd() < 0.5 ? 0 : rnd() * 400_000),
      }));
      const borrowed = rnd() * 1_000_000;
      const target = Math.floor(rnd() * own.length);
      const invested = own.map((s, k) => (k === target ? { ...s, value: s.value.add(borrowed) } : s));
      const cap = rnd() < 0.5 ? CAP : D(1e12);
      const alone = income(own, 0, cap);
      const leveraged = income(invested, borrowed, cap);
      expect(leveraged, `шаг ${i}`).toBeLessThanOrEqual(alone * (1 + 1e-9) + 1e-9);
      if (Math.abs(leveraged - alone) < 1e-6) same++;
    }
    // Иначе тест не отличал бы «заём бесполезен» от «любой долг обнуляет доход».
    expect(same).toBeGreaterThan(100);
  });

  it('заём у игрока под залог своих кредитов в сейфе вложений не уменьшает, без залога — уменьшает', () => {
    const debt = unsecuredDebt([
      { remainingBalance: '1000', collateralCredits: '1200' },
      { remainingBalance: '700', collateralCredits: '0' },
      { remainingBalance: '300' },
      { remainingBalance: '0' },
    ]);
    expect(debt.toNumber()).toBe(1000);
  });
});

describe('время', () => {
  it('за неделю отсутствия — один период, часы назад — ноль', () => {
    expect(creditedHours(0, 7 * 24 * HOUR, PAYOUT)).toBe(0.5);
    expect(creditedHours(0, 5 * MIN, PAYOUT)).toBeCloseTo(5 / 60, 12);
    expect(creditedHours(HOUR, 0, PAYOUT)).toBe(0);
  });

  it('частота начислений итога не меняет', () => {
    const perHour = new Map([['a', D(1200)]]);
    let often = {};
    for (let i = 0; i < 6; i++) often = addPending(often, perHour, creditedHours(i * 5 * MIN, (i + 1) * 5 * MIN, PAYOUT));
    const once = addPending({}, perHour, creditedHours(0, 30 * MIN, PAYOUT));
    expect(pendingTotal(often).toNumber()).toBeCloseTo(600, 6);
    expect(pendingTotal(once).toNumber()).toBeCloseTo(600, 6);
  });
});

/*
 * Сколько ₡ в сутки выпускает аккаунт, оставленный включённым. Мера — база второй главы: 23 ₡/с,
 * это 2 млн в сутки. Пределы ниже — теоретические (бумаги весь день на пике); на движке биржи
 * фонды дают вдвое меньше: 43–115 тыс. ₡ в сутки с полного потолка.
 */
describe('выпуск денег за сутки', () => {
  const BASE_PER_DAY = 23 * 86_400;
  const vault = Number(FINANCE_CONFIG.SAVINGS_INTEREST_PRINCIPAL_CAP) * VAULT_HOURLY * 24;
  const funds = () => FUND_PRINCIPAL_CAP.get() * 2 * Math.max(...FUND_DEFINITIONS.map((f) => f.hourlyIncome)) * 24;
  const dividends = () => DIVIDEND_PRINCIPAL_CAP.get() * dividendHourlyRate(DIVIDEND_YIELD_CAP) * 24;

  it('вклад, фонды и дивиденды вместе даже на пике — меньше четверти базы второй главы', () => {
    expect(vault + funds() + dividends()).toBeLessThan(BASE_PER_DAY / 4);
  });

  it('с прежним миллионом под дивиденды и фонды было бы больше половины — потолки нужны', () => {
    setTuningOverrides({ 'finance.fund_principal_cap': 1_000_000, 'finance.dividend_principal_cap': 1_000_000 });
    expect(vault + funds() + dividends()).toBeGreaterThan(BASE_PER_DAY / 2);
  });
});

describe('пай старого сейва', () => {
  it('рост — по прежней формуле, а дата из будущего больше 15 января 2027 его не раздувает', () => {
    const start = Date.UTC(2026, 11, 23);
    const day = 24 * HOUR;
    expect(oldFundGrowth('tech_innovation', start)).toBe(1);
    expect(oldFundGrowth('tech_innovation', start + 2 * day)).toBeCloseTo(1 + (0.165 * 2) / 365, 12);
    expect(oldFundGrowth('tech_innovation', start + 36_500 * day)).toBeLessThan(1.011);
    expect(oldFundGrowth('tech_innovation', 0)).toBe(1);
    expect(oldFundGrowth('нет такого', start + day)).toBe(1);
  });
});
