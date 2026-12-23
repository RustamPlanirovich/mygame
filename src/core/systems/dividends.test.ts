/** Дивиденды: раз в неделю и с ограниченной суммы (аудит 12.2026, п. 40). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { clampDividendYield, computeDividends, dividendTimer } from './dividends';

const WEEK = 7 * 24 * 60 * 60 * 1000;
const CAP = D(1_000_000);

describe('сумма выплаты', () => {
  it('ниже потолка — ставка от стоимости', () => {
    const { total } = computeDividends([{ stockId: 'a', value: D(10_000), weeklyYield: 0.03 }], CAP);
    expect(total.toNumber()).toBeCloseTo(300, 9);
  });

  it('портфель в миллиард приносит столько же, сколько в миллион', () => {
    const { total } = computeDividends([{ stockId: 'a', value: D(1e9), weeklyYield: 0.03 }], CAP);
    expect(total.toNumber()).toBeCloseTo(30_000, 6);
  });

  it('потолок срезает бумаги пропорционально, порядок в списке не важен', () => {
    const a = { stockId: 'a', value: D(3_000_000), weeklyYield: 0.02 };
    const b = { stockId: 'b', value: D(1_000_000), weeklyYield: 0.04 };
    const direct = computeDividends([a, b], CAP);
    expect(direct.byStock.get('a')!.toNumber()).toBeCloseTo(15_000, 6);
    expect(direct.byStock.get('b')!.toNumber()).toBeCloseTo(10_000, 6);
    expect(computeDividends([b, a], CAP).total.toNumber()).toBeCloseTo(direct.total.toNumber(), 6);
  });

  it('бумага без дивидендов не занимает место под потолком', () => {
    const { total } = computeDividends(
      [{ stockId: 'a', value: D(1e9), weeklyYield: 0 }, { stockId: 'b', value: D(1000), weeklyYield: 0.05 }],
      CAP,
    );
    expect(total.toNumber()).toBeCloseTo(50, 9);
  });

  it('ставка от модели: выше потолка — потолок, мусор — ноль', () => {
    expect(clampDividendYield(5)).toBe(0.06);
    for (const bad of ['3%', NaN, -1, null, undefined]) expect(clampDividendYield(bad)).toBe(0);
  });
});

describe('таймер', () => {
  it('неделя не прошла — молчит; прошла — платит и не съедает остаток', () => {
    expect(dividendTimer(1000, 1000 + WEEK - 1, WEEK)).toEqual({ due: false, nextLastPayout: null });
    expect(dividendTimer(1000, 1000 + WEEK + 500, WEEK)).toEqual({ due: true, nextLastPayout: 1000 + WEEK });
  });

  it('за год отсутствия — одна выплата', () => {
    const now = 1000 + 52 * WEEK + 777;
    const first = dividendTimer(1000, now, WEEK);
    expect(first.due).toBe(true);
    expect(dividendTimer(first.nextLastPayout!, now, WEEK).due).toBe(false);
  });

  it('время ушло назад — отсчёт с нуля, без выплаты', () => {
    expect(dividendTimer(10 * WEEK, 1000, WEEK)).toEqual({ due: false, nextLastPayout: 1000 });
  });
});
