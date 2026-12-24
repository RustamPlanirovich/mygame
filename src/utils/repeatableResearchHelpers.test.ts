import { describe, expect, it } from 'vitest';
import { INITIAL_REPEATABLE_RESEARCH } from '../core/constants/initialState';
import { sumRepeatableLevels } from './repeatableResearchHelpers';

describe('sumRepeatableLevels', () => {
  it('складывает уровни исследований', () => {
    expect(sumRepeatableLevels({ matter_compression: 3, neural_networks: 4 })).toBe(7);
    expect(sumRepeatableLevels(undefined)).toBe(0);
  });

  it('состояние новой игры даёт число, а не «0[object Object]»', () => {
    const total = sumRepeatableLevels(INITIAL_REPEATABLE_RESEARCH.researches);
    expect(total).toBe(0);
    // Если панель снова просуммирует не то поле, вложенный объект в сумму не попадёт.
    expect(sumRepeatableLevels(INITIAL_REPEATABLE_RESEARCH as unknown as Record<string, unknown>)).toBe(0);
  });
});
