import { describe, it, expect } from 'vitest';
import { initialState, stepEconomy, RESOURCES, STEP_MS } from './engine.js';
import { dbUnits, fromUnits, VAULT_CREDITS } from '../market-vault.js';

const now = 1800000000000;
const balances = { ...Object.fromEntries(RESOURCES.map(r => [r, '600'])), [VAULT_CREDITS]: '50000' };

describe('Хозяйство торговой гильдии', () => {
  it('даёт обеспеченные предложения в обе стороны и сохраняет исходное состояние', () => {
    const state = initialState(now, 42);
    const next = stepEconomy(state, balances, {}, now);
    expect(next.orders).toHaveLength(8);
    expect(state.project).toBeNull();
    for (const resource of RESOURCES) {
      const buy = next.orders.find(o => o.resource === resource && o.type === 'buy');
      const sell = next.orders.find(o => o.resource === resource && o.type === 'sell');
      expect(dbUnits(buy.pricePerUnit)).toBeLessThan(dbUnits(sell.pricePerUnit));
    }
    expect(stepEconomy(state, balances, {}, now)).toEqual(next);
    expect(stepEconomy(next.state, balances, {}, now)).toBeNull();
  });

  it('не создаёт необеспеченных закупок при пустой казне и не уходит в минус', () => {
    const empty = { ...Object.fromEntries(RESOURCES.map(r => [r, '0'])), [VAULT_CREDITS]: '0' };
    const result = stepEconomy(initialState(now, 1), empty, {}, now);
    expect(result.orders.filter(o => o.type === 'buy')).toHaveLength(0);
    const remaining = Object.fromEntries(Object.entries(empty).map(([r, q]) => [r, dbUnits(q)]));
    for (const change of result.changes) {
      remaining[change.resource] += dbUnits(change.amount);
      expect(remaining[change.resource]).toBeGreaterThanOrEqual(0n);
    }
  });

  it('ограничивает догоняющее производство сутками, не создаёт пачку проектов', () => {
    const state = initialState(now, 42);
    const day = stepEconomy(state, balances, {}, now + 288 * STEP_MS);
    const year = stepEconomy(state, balances, {}, now + 365 * 288 * STEP_MS);
    expect(year.changes).toEqual(day.changes);
    expect(year.state.completed).toBe(0);
    expect(year.state.events.filter(e => e.text.startsWith('Открыта закупка'))).toHaveLength(1);
    expect(year.state.events.length).toBeLessThanOrEqual(2);
  });

  it('проект расходует материалы до строительства, результат выдаётся однократно', () => {
    const rich = { ...balances, steel: '5000', carbon: '5000' };
    const first = stepEconomy(initialState(now, 3), rich, {}, now);
    expect(first.state.project.finishAt).toBeGreaterThan(now);
    expect(first.changes.filter(c => c.reason === 'guild_project_material').map(c => c.amount)).toEqual(['-1200', '-600']);
    const completed = stepEconomy(first.state, balances, {}, first.state.project.finishAt);
    expect(completed.state.completed).toBe(1);
    expect(stepEconomy(completed.state, balances, {}, first.state.project.finishAt)).toBeNull();
  });

  it('не позволяет поддельной котировке снять ценовые ограничения', () => {
    const state = initialState(now, 2);
    const normal = stepEconomy(state, balances, {}, now);
    const extreme = stepEconomy(state, balances, { ore: 1e99, ice: -1, carbon: NaN, steel: Infinity }, now);
    for (const order of extreme.orders) {
      const before = normal.orders.find(o => o.resource === order.resource && o.type === order.type);
      expect(Number(order.pricePerUnit) / Number(before.pricePerUnit)).toBeLessThanOrEqual(1.031);
    }
  });

  it('богатая гильдия с полными складами продолжает закупки', () => {
    const full = { ...Object.fromEntries(RESOURCES.map(r => [r, '5000'])), [VAULT_CREDITS]: '1000000' };
    const state = { ...initialState(now, 7), completed: 9 };
    // Остатки старых версий могут превышать нынешнюю вместимость. Несколько циклов
    // должны освободить место без списания всего склада при запуске.
    let result;
    let current = state;
    for (let i = 0; i < 100; i++) {
      result = stepEconomy(current, full, {}, now + i * STEP_MS);
      for (const change of result.changes) full[change.resource] = fromUnits(dbUnits(full[change.resource]) + dbUnits(change.amount));
      current = result.state;
    }
    expect(result.orders.filter(o => o.type === 'buy').length).toBe(4);
  });

  it('30 дней без игроков: развитие продолжается, базовые партии и баланс сохраняются', () => {
    let state = initialState(now, 7);
    const stock = { ...balances };
    let last;
    for (let tick = 0; tick < 288 * 30; tick++) {
      last = stepEconomy(state, stock, {}, now + tick * STEP_MS);
      for (const change of last.changes) {
        stock[change.resource] = fromUnits(dbUnits(stock[change.resource]) + dbUnits(change.amount));
        if (dbUnits(stock[change.resource]) < 0n) throw new Error('Отрицательный остаток');
      }
      state = last.state;
    }
    expect(state.completed).toBe(9);
    expect(last.orders.filter(o => o.type === 'buy')).toHaveLength(4);
    expect(last.orders.filter(o => o.type === 'sell')).toHaveLength(4);
    expect(state.events.length).toBeLessThanOrEqual(8);
  }, 15000);

  it('чужая ликвидность сокращает дополнительные закупки, но сохраняет базовые', () => {
    const state = initialState(now, 42);
    const emptyBook = stepEconomy(state, balances, {}, now);
    const busyBook = stepEconomy(state, balances, {}, now, { 'steel:buy': '1000' });
    expect(emptyBook.orders.find(o => o.resource === 'steel' && o.type === 'buy').quantity).toBe('200');
    expect(busyBook.orders.find(o => o.resource === 'steel' && o.type === 'buy').quantity).toBe('100');
  });
});
