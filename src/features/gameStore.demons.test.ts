/**
 * Аренда подпрограмм (Ядро ИКАРа → Автоматика) — постоянная плата, а не разовая (сообщил Rustam).
 *
 * Списание в тике было и раньше, но его не было видно: энергобаланс в шапке считал только
 * здания, а при полном накопителе генераторы тут же доливали списанное. Выглядело так, будто
 * демон заплачен один раз. Здесь закреплено, что аренда уходит на КАЖДОМ шаге и что шаг
 * отдаёт её витрине (`energyDemonRent`), из которой её показывают шапка и панели.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { DEMON_DEFS } from '../core/constants/progression';
import { D } from '../core/math/format';

const baseEnergy = () => Number(useGameStore.getState().grid.buffers.base?.energy ?? 0);

beforeEach(() => {
  useGameStore.getState().resetGame();
  // Пустое поле: ни выработки, ни расхода зданий — меняет накопитель только аренда.
  useGameStore.setState((s) => ({
    grid: { ...s.grid, tiles: {}, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '500' } } },
    resources: { ...s.resources, energy: { ...s.resources.energy, amount: D(500), max: D(1000) } },
  }));
});

describe('аренда подпрограмм', () => {
  it('списывается на каждом шаге, пока подпрограмма включена', () => {
    useGameStore.getState().toggleDemon('oracle');
    const rent = DEMON_DEFS.oracle.energyPerSecond.toNumber();

    const start = baseEnergy();
    for (let i = 0; i < 4; i++) useGameStore.getState().tick(1);

    expect(start - baseEnergy()).toBeCloseTo(rent * 4, 6);
    expect(useGameStore.getState().demons.rentPaid.oracle).toBe(true);
  });

  it('шаг отдаёт аренду витрине энергобаланса — сумму включённых', () => {
    useGameStore.getState().toggleDemon('oracle');
    useGameStore.getState().toggleDemon('smart_broker');
    useGameStore.getState().tick(0.5);

    const expected = DEMON_DEFS.oracle.energyPerSecond.add(DEMON_DEFS.smart_broker.energyPerSecond).toNumber();
    expect(useGameStore.getState().energyDemonRent.toNumber()).toBeCloseTo(expected, 6);
  });

  it('выключенная подпрограмма не стоит ничего', () => {
    useGameStore.getState().toggleDemon('oracle');
    useGameStore.getState().tick(1);
    useGameStore.getState().toggleDemon('oracle');

    const start = baseEnergy();
    useGameStore.getState().tick(1);
    expect(baseEnergy()).toBeCloseTo(start, 6);
    expect(useGameStore.getState().energyDemonRent.toNumber()).toBe(0);
  });
});
