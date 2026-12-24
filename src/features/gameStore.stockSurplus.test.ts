/**
 * Уменьшение лимита склада не сжигает запасы (аудит 12.2026, п. 122).
 *
 * Правки редактора доходят до всех, кто в игре, сразу: администратор, набравший «5» по пути к
 * «50000», срезал склады до пяти единиц, и вернуть их было нечем. Излишек обязан остаться,
 * тратиться и не расти — а новый лимит действовать для всего, что приходит сверху.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { D } from '../core/math/format';
import { setTuningOverrides } from '../core/tuning/tuning';
import { useGameStore } from './gameStore';
import { debitGameState } from './vaultBridge';

const S = () => useGameStore.getState();
const inBuffer = (r: string) => D((S().grid.buffers.base as Record<string, string>)?.[r] ?? 0).toNumber();
const shown = (r: 'ore' | 'ice' | 'energy') => S().resources[r].amount.toNumber();

const put = (stock: Record<string, number>) =>
  useGameStore.setState((s) => ({
    grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ...Object.fromEntries(Object.entries(stock).map(([k, v]) => [k, String(v)])) } } },
    resources: Object.fromEntries(Object.entries(s.resources).map(([k, res]) =>
      [k, stock[k] === undefined ? res : { ...res, amount: D(stock[k]) }])) as typeof s.resources,
  }));
const setCap = (r: string, value: number) => setTuningOverrides({ [`storage.base_max.${r}`]: value });

beforeEach(() => {
  setTuningOverrides({});
  S().resetGame();
});
afterEach(() => {
  setTuningOverrides({});
  vi.restoreAllMocks();
});

describe('лимит уменьшили посреди игры', () => {
  it('запас переживает и правку, и тики', () => {
    const full = S().resources.ore.max.toNumber();
    put({ ore: full });
    setCap('ore', 5);
    expect(S().resources.ore.max.toNumber()).toBe(5);
    expect(shown('ore')).toBe(full);
    for (let i = 0; i < 20; i += 1) S().tick(0.05);
    expect(shown('ore')).toBe(full);
    expect(inBuffer('ore')).toBe(full);
  });

  it('сверх лимита не растёт ни от награды, ни от выдачи', () => {
    put({ ore: 400 });
    setCap('ore', 5);
    S().addResource('ore', D(100));
    S().applyAdminGrant('surplus-1', { 'resources.ore': '1000' });
    S().tick(0.05);
    expect(inBuffer('ore')).toBe(400);
  });

  it('потраченное из излишка обратно не набирается', () => {
    put({ ore: 400 });
    setCap('ore', 5);
    S().addResource('ore', D(-150));
    S().tick(0.05);
    S().addResource('ore', D(100));
    S().tick(0.05);
    expect(inBuffer('ore')).toBe(250);
  });

  it('вывод единицы на биржу не сжигает остальной излишек', () => {
    put({ ore: 400 });
    setCap('ore', 5);
    expect(debitGameState('ore', '1')).toBe(true);
    S().tick(0.05);
    expect(inBuffer('ore')).toBe(399);
    expect(shown('ore')).toBe(399);
  });

  it('излишек можно продать на локальном рынке до последней единицы', () => {
    put({ ore: 400 });
    setCap('ore', 5);
    S().sellResource('ore', D(400));
    S().tick(0.05);
    expect(inBuffer('ore')).toBe(0);
  });
});

describe('лимит действует как раньше, пока запас в его пределах', () => {
  it('начисленное сверх вместимости не копится', () => {
    setCap('ore', 50);
    put({ ore: 40 });
    // Так приходит выпуск: в буфер базы, мимо зеркала resources.
    useGameStore.setState((s) => ({
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ore: '540' } } },
    }));
    S().tick(0.05);
    expect(inBuffer('ore')).toBe(50);
  });

  it('новая партия начинается без чужого излишка', () => {
    put({ ore: 400 });
    setCap('ore', 5);
    S().resetGame();
    expect(inBuffer('ore')).toBeLessThanOrEqual(5);
  });
});
