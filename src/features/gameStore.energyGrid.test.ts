/**
 * Энергобаланс шапки не считает здания вне энергосети (жалоба Rustam на «Цепочки»: «дефицит
 * 12/с», а накопитель полный и не расходуется). Тик такие здания пропускает, баланс — нет;
 * здесь проверяется связка на настоящем тике, чистая часть — в core/systems/energyBalance.test.ts.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';

const place = (tiles: Record<string, string>) =>
  useGameStore.setState((s) => {
    const counts: Record<string, number> = {};
    for (const id of Object.values(tiles)) counts[id] = (counts[id] ?? 0) + 1;
    return {
      grid: { ...s.grid, tiles, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '500' } } },
      buildings: s.buildings.map((b) => ({ ...b, count: counts[b.id] ?? 0 })),
    };
  });

beforeEach(() => {
  useGameStore.getState().resetGame();
});

describe('здания вне энергосети', () => {
  it('в расход шапки не входят', () => {
    // Генератор в углу, шапка — в противоположном: радиус сети до неё не дотягивается.
    place({ '1,1': 'generator_mk1', '16,16': 'miner_mk1' });
    useGameStore.getState().tick(1);
    expect(useGameStore.getState().energyConsumption.toNumber()).toBe(0);
  });

  it('то же здание в зоне сети — входит', () => {
    place({ '1,1': 'generator_mk1', '2,1': 'miner_mk1' });
    useGameStore.getState().tick(1);
    expect(useGameStore.getState().energyConsumption.toNumber()).toBeGreaterThan(0);
  });
});
