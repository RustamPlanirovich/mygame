/** «Чистая стоимость»: слагаемые и сутки истории (bigplan 73). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { addNetWorthPoint, netWorthDay, netWorthRows, netWorthTotal, type OwnMoney } from './netWorth';

const own = (part: Partial<Record<keyof OwnMoney, number>> = {}): OwnMoney => ({
  credits: D(0), account: D(0), savings: D(0), stocks: D(0), funds: D(0), bankDebt: D(0),
  ...Object.fromEntries(Object.entries(part).map(([key, value]) => [key, D(value)])),
});
const HOUR = 3_600_000;
const NOW = 100 * HOUR;
const point = (hoursAgo: number, value: number, whole = true) => ({ timestamp: NOW - hoursAgo * HOUR, value: String(value), ...(whole && { whole: true as const }) });

describe('слагаемые', () => {
  const total = (o: OwnMoney, vault: number, lent = 0, borrowed = 0) =>
    netWorthTotal(netWorthRows(o, { vault: D(vault), lent: D(lent), borrowed: D(borrowed) })).toNumber();

  it('перенос в сейф биржи, залог и выданный заём суммы не меняют', () => {
    expect(total(own({ credits: 10_000 }), 0)).toBe(10_000);
    expect(total(own({ credits: 6000 }), 4000)).toBe(10_000);
    expect(total(own({ credits: 6000 }), 1000, 3000)).toBe(10_000);
  });

  it('занял у игрока или у банка — богаче не стал', () => {
    expect(total(own({ credits: 10_000 }), 3000, 0, 3000)).toBe(10_000);
    expect(total(own({ credits: 35_000, bankDebt: 25_000 }), 0)).toBe(10_000);
  });

  it('пустых строк нет, долги — со знаком минус, без ответа сервера сейф не выдумывается', () => {
    const rows = netWorthRows(own({ credits: 5, bankDebt: 2 }), null);
    expect(rows.map((r) => [r.id, r.amount.toNumber()])).toEqual([['credits', 5], ['bankDebt', -2]]);
  });
});

describe('сутки', () => {
  it('нынешнее значение входит и в максимум, и в минимум', () => {
    expect(netWorthDay([point(1, 60), point(0.5, 61)], D(67), NOW)).toMatchObject({ high: D(67), low: D(60), spanMs: HOUR });
    expect(netWorthDay([point(1, 60)], D(50), NOW).low.toNumber()).toBe(50);
  });

  it('старше суток — не считается, пустая история — без изменений', () => {
    const day = netWorthDay([point(30, 1000), point(2, 100)], D(150), NOW);
    expect([day.high.toNumber(), day.change.toNumber(), day.changePercent]).toEqual([150, 50, 50]);
    expect(netWorthDay([], D(7), NOW)).toMatchObject({ spanMs: 0, changePercent: 0 });
  });

  it('точки прежних сборок, где сейфа нет, с новыми не смешиваются', () => {
    const history = addNetWorthPoint([point(1, 10, false), point(0.5, 90)], { timestamp: NOW, value: '95' }, 10);
    expect(history.map((p) => p.value)).toEqual(['90', '95']);
    expect(addNetWorthPoint([point(2, 1), point(1, 2)], { timestamp: NOW, value: '3' }, 2)).toHaveLength(2);
  });
});
