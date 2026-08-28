import { describe, it, expect } from 'vitest';
import { D } from '../math/format';
import { computeSavingsInterest, type SavingsInterestInput } from './savingsInterest';

const MIN = 60 * 1000;

/** Настройки «как в игре»: 0.05% за 5 минут, тело 1M, потолок отсутствия 12 ч. */
const base = (over: Partial<SavingsInterestInput> = {}): SavingsInterestInput => ({
  savings: D(1_000_000),
  ratePerPeriod: 0.0005,
  principalCap: D(1_000_000),
  elapsedMs: 5 * MIN,
  intervalMs: 5 * MIN,
  maxElapsedMs: 12 * 60 * MIN,
  ...over,
});

describe('computeSavingsInterest', () => {
  it('не начисляет, пока период не закрылся', () => {
    const r = computeSavingsInterest(base({ elapsedMs: 4 * MIN }));
    expect(r.periods).toBe(0);
    expect(r.interest.eq(0)).toBe(true);
    expect(r.consumedMs).toBe(0);
  });

  it('за один период платит ровно ставку с тела вклада', () => {
    const r = computeSavingsInterest(base());
    expect(r.periods).toBe(1);
    expect(r.interest.toNumber()).toBeCloseTo(500, 6);
  });

  it('остаток меньше периода переносится на следующий раз, а не съедается', () => {
    const r = computeSavingsInterest(base({ elapsedMs: 7 * MIN }));
    expect(r.periods).toBe(1);
    expect(r.consumedMs).toBe(5 * MIN);
  });

  it('отсутствие обрезается офлайн-потолком: месяц платит как 12 часов', () => {
    const month = computeSavingsInterest(base({ elapsedMs: 30 * 24 * 60 * MIN }));
    const half = computeSavingsInterest(base({ elapsedMs: 12 * 60 * MIN }));
    expect(month.periods).toBe(144);
    expect(month.periods).toBe(half.periods);
    expect(month.interest.eq(half.interest)).toBe(true);
    expect(month.skippedPeriods).toBeGreaterThan(0);
  });

  it('срезанное потолком время сгорает, а не выплачивается следующим вызовом', () => {
    const r = computeSavingsInterest(base({ elapsedMs: 30 * 24 * 60 * MIN }));
    expect(r.consumedMs).toBe(30 * 24 * 60 * MIN);
  });

  it('проценты капают только на тело вклада: вклад ×1000 даёт тот же доход', () => {
    const small = computeSavingsInterest(base({ savings: D(1_000_000) }));
    const huge = computeSavingsInterest(base({ savings: D('1e9') }));
    expect(huge.interest.eq(small.interest)).toBe(true);
  });

  it('доход растёт линейно, без экспоненты: сутки онлайна — это ×1.144, а не ×300', () => {
    const savings = D(1_000_000);
    const day = computeSavingsInterest(base({ savings, elapsedMs: 24 * 60 * MIN, maxElapsedMs: 24 * 60 * MIN }));
    const grown = savings.add(day.interest).div(savings).toNumber();
    expect(day.periods).toBe(288);
    expect(grown).toBeCloseTo(1.144, 3);
  });

  it('пустой счёт не начисляет, но время всё равно зачитывает', () => {
    const r = computeSavingsInterest(base({ savings: D(0), elapsedMs: 33 * MIN }));
    expect(r.interest.eq(0)).toBe(true);
    expect(r.consumedMs).toBe(30 * MIN);
  });

  it('битые данные не ломают расчёт: часы «в будущем» и нулевой интервал', () => {
    expect(computeSavingsInterest(base({ elapsedMs: -1e9 })).periods).toBe(0);
    expect(computeSavingsInterest(base({ intervalMs: 0 })).periods).toBe(0);
    expect(computeSavingsInterest(base({ elapsedMs: Number.NaN })).periods).toBe(0);
  });
});
