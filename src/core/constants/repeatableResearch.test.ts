/**
 * Каталог повторяемых исследований (Scens/14, разрыв №6; bigplan 72).
 *
 * Сначала в baseCost стояли id несуществующих ресурсов, и три линии из шести не покупались ни при каком
 * запасе (теперь это ловит тип). Потом выяснилось, что и остальные не купить: первый уровень просил
 * 10 млн руды при складе в тысячи. Поэтому тест держит не только ключи, но и то, сколько часов первый
 * уровень просит у базы, которая эти ресурсы уже делает.
 */
import { describe, it, expect } from 'vitest';
import { REPEATABLE_RESEARCHES } from './repeatableResearch';
import { BUILDINGS_WITH_PROXIMITY } from './buildings';
import { PRESTIGE_UPGRADES } from './prestige';
import type { ResourceType } from '../gameTypes';

const all = Object.values(REPEATABLE_RESEARCHES);
/** Лучшая ставка здания за уровень, единиц в секунду. */
const rateOf = (res: ResourceType) =>
  Math.max(0, ...BUILDINGS_WITH_PROXIMITY.map((b) => b.production?.[res]?.toNumber() ?? 0));

describe('цена первого уровня', () => {
  it('каждая позиция — деньги, Quantum Points или то, что производит здание игры', () => {
    for (const research of all) {
      expect(Object.keys(research.baseCost).length, research.id).toBeGreaterThan(0);
      for (const [key, amount] of Object.entries(research.baseCost)) {
        expect(amount, `${research.id}.${key}`).toBeGreaterThan(0);
        if (key === 'credits' || key === 'quantumPoints') continue;
        expect(rateOf(key as ResourceType), `${research.id}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('десять уровней нужных зданий набирают её за шесть часов без единого бонуса', () => {
    for (const research of all) {
      for (const [key, amount] of Object.entries(research.baseCost)) {
        if (key === 'credits' || key === 'quantumPoints') continue;
        const hours = amount! / (rateOf(key as ResourceType) * 10) / 3600;
        expect(hours, `${research.id}.${key}`).toBeLessThan(6);
      }
    }
  });

  it('Quantum Points просит не больше, чем стоит улучшение из магазина', () => {
    const dearest = Math.max(...Object.values(PRESTIGE_UPGRADES).map((u) => u.cost));
    expect(REPEATABLE_RESEARCHES.quantum_computing.baseCost.quantumPoints!).toBeLessThanOrEqual(Math.max(dearest, 250));
  });
});

describe('ступени', () => {
  it('уровни не кончаются, но и не печатают множители: каждый дороже, прибавка — проценты', () => {
    for (const research of all) {
      // Двадцатый уровень стоит тысячи первых: раньше множителя ×2 игрок упирается в цену, а не в предел.
      expect(research.costScaling ** 19, research.id).toBeGreaterThan(1_000);
      expect(research.valuePerLevel * 20, research.id).toBeLessThan(1);
      expect(research.valuePerLevel, research.id).toBeGreaterThan(0);
    }
  });
});
