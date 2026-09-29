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
    // Подпрограммы открываются мастерством (Scens/19, этап 5); здесь проверяется аренда, а не замок.
    stats: { ...s.stats, mastery: { ...s.stats.mastery, manualSales: 3, buildingsPlaced: 10 } },
  }));
});

describe('замок мастерства', () => {
  it('без ручных действий подпрограмма не включается, с ними — включается', () => {
    useGameStore.setState((s) => ({ stats: { ...s.stats, mastery: { ...s.stats.mastery, minersPlaced: 2 } } }));
    useGameStore.getState().toggleDemon('geologist');
    expect(useGameStore.getState().demons.active.geologist).toBe(false);

    useGameStore.setState((s) => ({ stats: { ...s.stats, mastery: { ...s.stats.mastery, minersPlaced: 3 } } }));
    useGameStore.getState().toggleDemon('geologist');
    expect(useGameStore.getState().demons.active.geologist).toBe(true);
    // Выключить можно всегда.
    useGameStore.getState().toggleDemon('geologist');
    expect(useGameStore.getState().demons.active.geologist).toBe(false);
  });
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
