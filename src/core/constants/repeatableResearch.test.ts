/**
 * Стоимость повторяемых исследований (Scens/14, разрыв №6).
 *
 * Тест ровно на ту ошибку, которая делала половину бесконечного слоя мёртвой: в baseCost
 * стояли id несуществующих ресурсов — `iron`, `silicon`, `data`, `darkMatter`. Тип этого
 * не ловил (baseCost — словарь строк), а обработчик покупки при незнакомом ключе молча
 * выходил, поэтому три из шести линий не покупались НИ ПРИ КАКОМ запасе.
 */
import { describe, it, expect } from 'vitest';
import { REPEATABLE_RESEARCHES, calculateRepeatableResearchCost } from './repeatableResearch';
import { RESOURCE_LABEL } from './labels';

/** Ключи, которые обработчик покупки понимает помимо ресурсов. */
const SPECIAL_COSTS = new Set(['credits', 'quantumPoints']);

describe('стоимость покупается в принципе', () => {
  it('каждый ключ baseCost — либо валюта, либо существующий ресурс', () => {
    const unknown: string[] = [];
    for (const research of Object.values(REPEATABLE_RESEARCHES)) {
      for (const key of Object.keys(research.baseCost)) {
        if (SPECIAL_COSTS.has(key)) continue;
        if (!(key in RESOURCE_LABEL)) unknown.push(`${research.id}.${key}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it('у каждого исследования стоимость непустая и положительная', () => {
    for (const research of Object.values(REPEATABLE_RESEARCHES)) {
      const entries = Object.entries(research.baseCost);
      expect(entries.length).toBeGreaterThan(0);
      for (const [, amount] of entries) expect(amount).toBeGreaterThan(0);
    }
  });

  it('стоимость растёт с уровнем и остаётся целой', () => {
    for (const research of Object.values(REPEATABLE_RESEARCHES)) {
      const atZero = calculateRepeatableResearchCost(research.id, 0);
      const atFive = calculateRepeatableResearchCost(research.id, 5);
      for (const key of Object.keys(atZero)) {
        expect(atFive[key]).toBeGreaterThan(atZero[key]);
        expect(Number.isInteger(atFive[key])).toBe(true);
      }
    }
  });
});
