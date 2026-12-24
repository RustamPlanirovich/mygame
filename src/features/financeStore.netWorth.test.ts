/** Сейф биржи и займы между игроками доходят до «Чистой стоимости» из настоящих сторов (bigplan 73). */
import { beforeEach, expect, it, vi } from 'vitest';
import { D } from '../core/math/format';

type Finance = typeof import('./financeStore');
type Market = typeof import('./marketStore');

let fin: Finance;
let market: Market;
let online: boolean;
const asked: string[] = [];

const loan = (remainingBalance: string, status = 'active') => ({ id: remainingBalance, remainingBalance, status, collateralCredits: '3000' });

beforeEach(async () => {
  vi.resetModules();
  asked.length = 0;
  online = true;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    asked.push(String(url));
    if (!online) throw new Error('нет связи');
    const body = url.endsWith('/market/vault')
      ? { ok: true, credits: { resource: '__credits__', available: '1000', locked: '3000' }, balances: [] }
      : url.endsWith('/loans-as-lender')
        ? { ok: true, loans: [loan('500')] }
        : url.endsWith('/loans-as-borrower')
          ? { ok: true, loans: [loan('3000'), loan('10', 'defaulted'), loan('9999', 'paid')] }
          : { ok: true, offers: [], profile: { score: 500 } };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  }));
  fin = await import('./financeStore');
  market = await import('./marketStore');
  await import('./advisorStore');
  // Первая загрузка сторов на занятой машине дольше десяти секунд по умолчанию.
}, 60_000);

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const store = () => fin.useFinanceStore.getState();

it('сейф целиком и выданное — плюс, долг игрокам — минус; предел кредита от сейфа не растёт', async () => {
  online = false;
  store().recalculateNetWorth(D(10_000));
  const { maxLoanCapacity } = store();
  online = true;
  vi.setSystemTime(Date.now() + 61_000);
  store().recalculateNetWorth(D(10_000));
  await settle();
  store().recalculateNetWorth(D(10_000));
  expect(Number(store().netWorth)).toBe(10_000 + 4000 + 500 - 3010);
  expect(store().maxLoanCapacity).toBe(maxLoanCapacity);
  expect(fin.currentNetWorthRows().whole).toBe(true);
});

it('пока сервер молчит, история не пишется: точка без сейфа выглядела бы обвалом', async () => {
  online = false;
  store().recalculateNetWorth(D(10_000));
  await settle();
  store().recalculateNetWorth(D(10_000));
  expect(Number(store().netWorth)).toBe(10_000);
  expect(store().netWorthHistory).toHaveLength(0);
  online = true;
  vi.setSystemTime(Date.now() + 61_000);
  store().recalculateNetWorth(D(10_000));
  await settle();
  store().recalculateNetWorth(D(10_000));
  expect(store().netWorthHistory).toEqual([{ timestamp: Date.now(), value: '11490', whole: true }]);
});

it('сервер спрашивают раз в пять минут, а не на каждый пересчёт; рендер не спрашивает вовсе', async () => {
  fin.currentNetWorthRows();
  expect(asked).toEqual([]);
  for (let i = 0; i < 200; i++) store().recalculateNetWorth(D(i));
  await settle();
  for (let i = 0; i < 200; i++) store().recalculateNetWorth(D(i));
  expect(asked.filter((url) => url.endsWith('/market/vault'))).toHaveLength(1);
  vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
  store().recalculateNetWorth(D(1));
  await settle();
  expect(asked.filter((url) => url.endsWith('/market/vault'))).toHaveLength(2);
  expect(market.useMarketStore.getState().vaultCredits.locked).toBe('3000');
});
