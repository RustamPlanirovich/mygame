import { beforeEach, describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { SHIP_DEFINITIONS } from '../constants/ships';
import { getTechnologyForBuilding, isBuildingUnlocked } from '../constants/technologies';
import { producersOf } from '../plans/planChain';
import { D } from '../math/format';
import type { ShipType, TechnologyId } from '../gameTypes';
import { useGameStore } from '../../features/gameStore';
import { SHIP_REPAIR_SHARE, canPay, costLines, shipRepairCost, shipUpgradeGain, shortageLines, sourceHint } from './shipCost';

const nothing = {} as Record<TechnologyId, boolean>;

describe('цена корабля и нехватка (bigplan 71, Б19)', () => {
  it('нехватка — разница, а не вся цена', () => {
    const lines = costLines({ steel: D(100), credits: D(5000) }, (id) => (id === 'steel' ? D(40) : D(5000)));
    expect(canPay(lines)).toBe(false);
    expect(shortageLines(lines, { buildings: BUILDINGS_WITH_PROXIMITY, researched: nothing })[0]).toMatch(/^Сталь 60/);
    expect(shortageLines(lines, { buildings: BUILDINGS_WITH_PROXIMITY, researched: nothing })).toHaveLength(1);
  });

  it('технология названа, пока ни один завод ресурса не открыт, а потом — сам завод', () => {
    const locked = sourceHint('weapon', { buildings: BUILDINGS_WITH_PROXIMITY, researched: nothing });
    expect(locked).toContain('нужна технология «');
    const producer = producersOf('weapon', BUILDINGS_WITH_PROXIMITY)[0];
    const researched = { [getTechnologyForBuilding(producer.id)!.id]: true } as Record<TechnologyId, boolean>;
    expect(isBuildingUnlocked(producer.id, researched)).toBe(true);
    expect(sourceHint('weapon', { buildings: BUILDINGS_WITH_PROXIMITY, researched })).toBe(`делает «${producer.name}»`);
  });

  it('у каждого ресурса каждого корабля есть подсказка, и в ней нет сырых id', () => {
    for (const type of Object.keys(SHIP_DEFINITIONS) as ShipType[]) {
      const lines = costLines(SHIP_DEFINITIONS[type].buildCost, () => D(0));
      for (const text of shortageLines(lines, { buildings: BUILDINGS_WITH_PROXIMITY, researched: nothing })) {
        expect(text, type).not.toMatch(/[a-z]_[a-z]/);
        if (!text.startsWith('Кредиты')) expect(text, type).toContain(' — ');
      }
    }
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
