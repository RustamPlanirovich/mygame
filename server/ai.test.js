/** Профиль риска понимается и от старого клиента (аудит 12.2026, п. 52). */
import { describe, expect, it } from 'vitest';
import { normalizeRiskProfile } from './ai.js';

describe('профиль риска советника', () => {
  it('старые имена переводятся, свои проходят, незнакомые дают сбалансированный', () => {
    expect(['low', 'medium', 'high'].map(normalizeRiskProfile)).toEqual(['conservative', 'balanced', 'aggressive']);
    expect(normalizeRiskProfile('aggressive')).toBe('aggressive');
    for (const bad of [undefined, null, 'yolo', 'toString', 7, {}]) expect(normalizeRiskProfile(bad)).toBe('balanced');
  });
});
