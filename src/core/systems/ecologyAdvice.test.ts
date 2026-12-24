/**
 * Совет об экологии обязан быть выполнимым (bigplan 73): «Постройте Переработчик» звучало, пока тот был
 * закрыт технологией, а «Включите Санитара» — пока подпрограмма не освоена и кнопка у неё не нажимается.
 */
import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { QUANTUM_BLUEPRINTS } from '../constants/blueprints';
import { TECHNOLOGIES } from '../constants/technologies';
import { ecologyAdvice, RECYCLER_ID, type EcologyState } from './ecologyAdvice';

const RECYCLER_TECH = Object.values(TECHNOLOGIES).find((t) => t.unlocks?.buildings?.includes(RECYCLER_ID))!.id;

const state = ({ demolished = 0, active = false, tech = false } = {}) => ({
  buildings: BUILDINGS_WITH_PROXIMITY,
  research: { technologies: tech ? { [RECYCLER_TECH]: true } : {} },
  scenario: { completedIds: [], unlockedAll: true, waveNear: false },
  culture: { currentLevel: 1 },
  demons: { active: { scrubber: active } },
  prestige: { prestigeCount: 4, blueprints: QUANTUM_BLUEPRINTS.map((b) => b.id) },
  stats: { mastery: { manualDemolitions: demolished } },
}) as unknown as EcologyState;

describe('чем убрать мусор прямо сейчас', () => {
  it('освоенного «Санитара» зовут включить, даже если переработчик открыт', () => {
    expect(ecologyAdvice(state({ demolished: 3, tech: true }))).toMatchObject({ action: 'scrubber', text: expect.stringContaining('Включите') });
  });

  it('не освоен — переработчик, а если и он закрыт — чем «Санитара» открыть', () => {
    expect(ecologyAdvice(state({ demolished: 1, tech: true })).action).toBe('recycler');
    const locked = ecologyAdvice(state({ demolished: 1 }));
    expect(locked.text).toContain('сделано 1 из 3');
    expect(locked.text).not.toContain('Включите');
  });

  it('«Санитар» уже работает, а строить нечего — кнопки нет', () => {
    expect(ecologyAdvice(state({ demolished: 3, active: true })).action).toBeNull();
  });
});
