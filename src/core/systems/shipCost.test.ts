import { beforeEach, describe, expect, it } from 'vitest';
import { SHIP_DEFINITIONS } from '../constants/ships';
import { D } from '../math/format';
import { useGameStore } from '../../features/gameStore';
import { SHIP_REPAIR_SHARE, canPay, costLines, shipRepairCost, shipUpgradeGain } from './shipCost';

describe('цена корабля (bigplan 71, Б19)', () => {
  it('нехватка отмечена у каждой строки отдельно', () => {
    const lines = costLines({ steel: D(100), credits: D(5000) }, (id) => (id === 'steel' ? D(40) : D(5000)));
    expect(canPay(lines)).toBe(false);
    expect(lines.map(({ id, short }) => [id, short])).toEqual([['steel', true], ['credits', false]]);
  });
});

describe('показанное совпадает с тем, что сделает стор', () => {
  beforeEach(() => {
    useGameStore.getState().resetGame();
  });

  const giveShip = (hpShare: number) => {
    const def = SHIP_DEFINITIONS.fighter;
    useGameStore.setState((s) => ({
      currency: { ...s.currency, credits: D(100_000) },
      grid: {
        ...s.grid,
        buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, steel: '1000', weapon: '100', jet_engine: '100' } },
      },
      fleet: {
        ...s.fleet,
        ships: [{
          id: 's1', type: 'fighter', name: 'Тест', level: 1, upgradeLevel: 0, experience: 0, status: 'idle',
          maxHp: def.baseHp, hp: def.baseHp.mul(hpShare), dps: def.baseDps, armor: def.baseArmor, speed: def.baseSpeed,
        }],
      },
    }));
    return useGameStore.getState().fleet.ships[0];
  };

  it('улучшение: «было → станет»', () => {
    const gain = shipUpgradeGain(giveShip(1));
    useGameStore.getState().upgradeShip('s1');
    const after = useGameStore.getState().fleet.ships[0];
    expect(after.maxHp.toNumber()).toBe(gain.maxHp.to.toNumber());
    expect(after.dps.toNumber()).toBe(gain.dps.to.toNumber());
    expect(after.armor.toNumber()).toBe(gain.armor.to.toNumber());
    expect(gain.dps.to.gt(gain.dps.from)).toBe(true);
  });

  it('цена ремонта — по доле урона, а не одна на царапину и на пробоину (bigplan 73)', () => {
    const credits = (hp: number) => D(shipRepairCost({ type: 'fighter', hp: D(hp), maxHp: D(100) }).credits!).toNumber();
    const full = SHIP_REPAIR_SHARE.get() * D(SHIP_DEFINITIONS.fighter.buildCost.credits!).toNumber();
    expect(credits(0)).toBeCloseTo(full, 6);
    expect(credits(50)).toBeCloseTo(full / 2, 6);
    expect(credits(92)).toBeCloseTo(full * 0.08, 6);
    expect(credits(100)).toBe(0);
  });

  it('ремонт списывает показанную цену', () => {
    const hurt = giveShip(0.3);
    const before = useGameStore.getState().currency.credits;
    useGameStore.getState().repairShip('s1');
    const s = useGameStore.getState();
    expect(s.fleet.ships[0].hp.eq(s.fleet.ships[0].maxHp)).toBe(true);
    expect(before.sub(s.currency.credits).toNumber()).toBeCloseTo(D(shipRepairCost(hurt).credits!).toNumber(), 6);
  });
});
