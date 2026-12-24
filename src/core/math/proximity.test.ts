/** Правило соседства словами: в подсказках стояло «({count})» и «(N)» (bigplan 73). */
import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { ruleText } from './proximity';

const rules = BUILDINGS_WITH_PROXIMITY.flatMap((b) => b.proximityRules ?? []);

describe('ruleText', () => {
  it('ни одно правило каталога не показывает место для числа', () => {
    expect(rules.some((rule) => rule.description.includes('{count}'))).toBe(true);
    for (const rule of rules) {
      expect(ruleText(rule)).not.toMatch(/[{}]|\(N\)/);
      expect(ruleText(rule, 2)).not.toMatch(/[{}]/);
    }
  });

  it('засчитанных соседей называет словом, а правило без числа не трогает', () => {
    expect(ruleText({ description: 'Шахта рядом: +15% за каждую ({count})' }, 3)).toBe('Шахта рядом: +15% за каждую — засчитано: 3');
    expect(ruleText({ description: 'Шахта рядом: +15% за каждую ({count})' })).toBe('Шахта рядом: +15% за каждую');
    expect(ruleText({ description: 'Нельзя рядом с жильём' }, 3)).toBe('Нельзя рядом с жильём');
  });
});
