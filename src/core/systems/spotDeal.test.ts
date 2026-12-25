import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { buyDeal, pieces, sellDeal } from './spotDeal';

const sell = (want: number, have: number) => sellDeal({ want: D(want), have: D(have), unitPrice: D(2) });
const buy = (want: number, over: Partial<Record<'have' | 'cap' | 'credits', number>> = {}, lock: string | null = null) =>
  buyDeal({ want: D(want), have: D(over.have ?? 0), cap: D(over.cap ?? 1000), credits: D(over.credits ?? 1e6), unitPrice: D(3), lock });

describe('кнопки «Торговли» говорят, что сделают (bigplan 73)', () => {
  it('продажа: набрали больше запаса — на кнопке запас и строка почему', () => {
    expect(sell(100, 1000)).toMatchObject({ refusal: null, note: null });
    expect(sell(100, 1000).credits.toNumber()).toBe(200);
    const all = sell(1000, 80);
    expect(all.amount.toNumber()).toBe(80);
    expect(all.credits.toNumber()).toBe(160);
    expect(all.note).toBe('На складе только 80.');
  });

  it('покупка: предел — место или деньги, и назван тот, что сработал', () => {
    expect(buy(100)).toMatchObject({ refusal: null, note: null });
    expect(buy(100, { have: 960 }).note).toMatch(/свободно 40/);
    expect(buy(100, { have: 960 }).credits.toNumber()).toBe(120);
    expect(buy(100, { credits: 30 }).note).toMatch(/не хватит кредитов/);
    expect(buy(100, { credits: 30 }).amount.toNumber()).toBe(10);
  });

  it('серая кнопка всегда с причиной', () => {
    expect(sell(5, 0).refusal).toMatch(/нет/);
    expect(sell(0, 10).refusal).toMatch(/Укажите/);
    expect(buy(0).refusal).toMatch(/Укажите/);
    expect(buy(10, { have: 1000 }).refusal).toMatch(/Склад полон/);
    expect(buy(10, { credits: 0 }).refusal).toMatch(/Не хватает 30/);
    expect(buy(10, {}, 'Изучите «Нефтедобыча».').refusal).toBe('Изучите «Нефтедобыча».');
    for (const deal of [sell(5, 0), sell(0, 10), buy(0), buy(10, { credits: 0 })]) expect(deal.amount.toNumber()).toBe(0);
  });

  it('штуки без ложных дробей', () => {
    expect(pieces(D(100))).toBe('100');
    expect(pieces(D(1000)).replace(/\s/g, ' ')).toBe('1 000');
    expect(pieces(D(43.27))).toBe('43.3');
  });

  it('запас дрожит у предела склада — запись одна и та же (bigplan 77)', () => {
    const plain = (n: number) => pieces(D(n)).replace(/\s/g, ' ');
    expect(plain(39_499.8)).toBe('39 499');
    expect(plain(39_500)).toBe('39 500');
    expect(plain(999_999.9)).toBe('999 999');
    expect(plain(1_500_000)).toBe('1.50M');
  });
});
