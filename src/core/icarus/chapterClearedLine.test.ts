/**
 * Реплика конца главы (Scens/19, этап 4.3): звучит, когда шаги главы пройдены, молчит до
 * того, и в первой главе говорит своими словами — что улетать не обязательно.
 */
import { describe, expect, it } from 'vitest';
import type { GameState } from '../gameTypes';
import { D } from '../math/format';
import { selectIcarusLine } from './icarus';
import { ICARUS_LINES, PROLOGUE_LINES } from './lines';
import { availableScenarioSteps } from '../constants/scenario';

const prologueDone = Object.fromEntries(PROLOGUE_LINES.map((line) => [line.id, 1]));

function stateWith(overrides: Record<string, unknown> = {}): GameState {
  const base = {
    grid: { tiles: {}, deposits: {}, depositReserves: {} },
    resources: { energy: { amount: D(500), max: D(500), production: D(0) } },
    currency: { credits: D(0), researchPoints: D(0), influence: D(0) },
    research: { technologies: { basic_mining: true }, levels: {} },
    combat: { enemies: [], baseHp: D(100), baseMaxHp: D(100), shieldMaxHp: D(0), nextWaveAt: 0, waveEndsAt: 0 },
    stats: { attacksDefended: 0, contractsCompleted: 0 },
    prestige: { prestigeCount: 0 },
    politics: { activePolicies: [] },
    scenario: { completedIds: [], unlockedAll: true },
  };
  return { ...base, ...overrides } as unknown as GameState;
}

const pick = (state: GameState) =>
  selectIcarusLine({ state, said: prologueDone, nowMs: 1_000_000, verbosity: 'all', lastSpokeAt: 0 });

describe('конец главы', () => {
  const firstRun = availableScenarioSteps(0).filter((s) => s.id !== 'endless').map((s) => s.id);

  it('пока остался хоть один шаг главы — молчит', () => {
    const state = stateWith({ scenario: { completedIds: firstRun.slice(0, -1), unlockedAll: true } });
    expect(pick(state)?.line.id).not.toBe('chapter_cleared');
  });

  it('шаги первой главы пройдены — говорит и обещает, что станция останется', () => {
    const state = stateWith({ scenario: { completedIds: firstRun, unlockedAll: true } });
    const picked = pick(state);
    expect(picked?.line.id).toBe('chapter_cleared');
    expect(picked!.line.dynamicText!(state)).toContain('Улетать не обязательно');
  });

  it('во второй главе — общий текст, без слов про первый мир', () => {
    // Условие проверяем напрямую: в очереди раньше стоит вступительная реплика второй главы.
    const line = ICARUS_LINES.find((l) => l.id === 'chapter_cleared')!;
    const before = stateWith({
      prestige: { prestigeCount: 1 },
      scenario: { completedIds: [...firstRun, 'market'], unlockedAll: true },
    });
    expect(line.when(before)).toBe(false);
    const state = stateWith({
      prestige: { prestigeCount: 1 },
      scenario: { completedIds: [...firstRun, 'market', 'contracts'], unlockedAll: true },
    });
    expect(line.when(state)).toBe(true);
    expect(line.dynamicText!(state)).not.toContain('Этот мир');
  });
});
