import { describe, expect, it } from 'vitest';
import { D } from '../core/math/format';
import type { Contract, GameState } from '../core/gameTypes';
import { analyzeContract } from './contractHelpers';

const contract = (steel: number): Contract => ({
  id: 'c', title: '', description: '', tier: 'hard', acceptedAt: Date.now(), expiresAt: Date.now() + 300_000,
  requirements: { steel: D(steel) }, rewards: { credits: D(1) },
});
const state = (have: number, max: number, production = 100) =>
  ({
    grid: { buffers: { base: { steel: String(have) } } },
    resources: { steel: { amount: D(have), max: D(max), production: D(production) } },
  }) as unknown as GameState;

describe('разбор контракта', () => {
  it('груз больше склада — не «не успеете», а «не поместится», с обоими числами (bigplan 71)', () => {
    const analysis = analyzeContract(contract(800), state(100, 500));
    expect(analysis.overallStatus).toBe('no_room');
    expect(analysis.suggestion).toContain('Сталь');
    expect(analysis.suggestion).toContain('500');
    expect(analysis.suggestion).toContain('800');
  });

  it('лежащее сверх лимита — уже на складе: такой заказ сдаётся', () => {
    expect(analyzeContract(contract(800), state(900, 500)).overallStatus).toBe('ready');
  });

  it('помещается — прежние ответы', () => {
    expect(analyzeContract(contract(400), state(100, 500)).overallStatus).toBe('on_track');
    expect(analyzeContract(contract(400), state(100, 500, 0)).overallStatus).toBe('will_fail');
  });
});
