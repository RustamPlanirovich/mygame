/**
 * Формула QP (Scens/18, §1).
 *
 * Проверяется свойство, а не число: первый забег, в котором нет ни биржи, ни влияния, ни
 * галактик, а очки исследований потрачены на технологии, всё равно даёт престиж. Иначе
 * кнопка «Престиж» серая, шаг «дальше — только через перезапуск» невыполним, и вторая
 * глава недостижима в принципе.
 */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { PRESTIGE_UPGRADES, calculateQuantumPoints, canBuyPrestigeUpgrade, prestigeUpgradeCost } from './prestige';

const firstRun = {
  runCredits: D(45_000),
  researchPoints: D(120),
  influence: D(0),
  megastructuresBuilt: 0,
  endingsAchieved: 0,
  galaxiesUnlocked: 0,
  prestigeCount: 0,
};

describe('первый престиж достижим без биржи и влияния', () => {
  it('честная база первой главы (~14 ₡/с на пике) и 12 технологий дают 7 QP', () => {
    const qp = calculateQuantumPoints({ ...firstRun, peakValuePerSec: D(14), technologiesResearched: 12 });
    expect(qp).toBe(7);
  });

  it('без производства и технологий первый забег по-прежнему даёт ноль — кнопка не бесплатная', () => {
    expect(calculateQuantumPoints(firstRun)).toBe(0);
  });

  /*
   * Scens/19, этап 0.2: раньше слагаемое «1 QP за 10 зданий» давало престиж за десять
   * аварийных генераторов на стартовые кредиты. Зданий в формуле больше нет вообще —
   * платит только то, что база производила.
   */
  it('здания сами по себе не дают QP: пик производства ноль — ноль и очков', () => {
    const qp = calculateQuantumPoints({ ...firstRun, peakValuePerSec: D(0), technologiesResearched: 0 });
    expect(qp).toBe(0);
  });

  it('старые слагаемые не сломаны: галактики и мегаструктуры считаются', () => {
    const qp = calculateQuantumPoints({ ...firstRun, galaxiesUnlocked: 2, megastructuresBuilt: 1 });
    expect(qp).toBe(200);
  });
});


describe('сток QP до вознесения (Scens/18, §6)', () => {
  it('бесконечное улучшение покупается на любом уровне, конечное — упирается в потолок', () => {
    const rich = { lifetimeQuantumPoints: 1e9, availableQuantumPoints: 1e9, prestigeCount: 3, upgrades: { quantum_production: 1, quantum_overdrive: 40 }, stats: {} } as any;
    expect(canBuyPrestigeUpgrade('quantum_overdrive', rich, []).canBuy).toBe(true);
    const capped = { ...rich, upgrades: { quantum_production: PRESTIGE_UPGRADES.quantum_production.maxLevel } };
    expect(canBuyPrestigeUpgrade('quantum_production', capped, []).canBuy).toBe(false);
  });

  it('цена бесконечного растёт геометрически и к 80-му уровню доходит до сотен тысяч', () => {
    expect(prestigeUpgradeCost('quantum_overdrive', 0)).toBe(PRESTIGE_UPGRADES.quantum_overdrive.cost);
    expect(prestigeUpgradeCost('quantum_overdrive', 30)).toBeGreaterThan(400);
    expect(prestigeUpgradeCost('quantum_overdrive', 80)).toBeGreaterThan(300_000);
    // Конечные улучшения — прежняя линейная формула.
    expect(prestigeUpgradeCost('quantum_production', 2)).toBe(PRESTIGE_UPGRADES.quantum_production.cost * 3);
  });
});
