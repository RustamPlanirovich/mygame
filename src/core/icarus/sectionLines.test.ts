/**
 * Реплики «раздел открылся» (Scens/19, этап 1.4).
 *
 * Реплика обязана совпадать с кнопкой: звучит ровно тогда, когда раздел появился в меню
 * первого забега, — и не звучит у ветерана и у нажавшего «Открыть всё».
 */
import { describe, expect, it } from 'vitest';
import type { GameState } from '../gameTypes';
import { D } from '../math/format';
import { obsoleteLines, selectIcarusLine } from './icarus';
import { ICARUS_LINES, PROLOGUE_LINES } from './lines';
import { availableScenarioSteps } from '../constants/scenario';

const prologueDone = Object.fromEntries(PROLOGUE_LINES.map((line) => [line.id, 1]));

function stateWith(overrides: Record<string, unknown> = {}): GameState {
  const base = {
    grid: { tiles: {} },
    resources: { energy: { amount: D(500), max: D(500), production: D(0) } },
    currency: { credits: D(0), researchPoints: D(0), influence: D(0) },
    research: { technologies: { basic_mining: true }, levels: {} },
    combat: { enemies: [], baseHp: D(100), baseMaxHp: D(100), shieldMaxHp: D(0), nextWaveAt: 0 },
    stats: { attacksDefended: 0, contractsCompleted: 0 },
    prestige: { prestigeCount: 0 },
    politics: { activePolicies: [] },
    scenario: { completedIds: [], unlockedAll: false },
  };
  return { ...base, ...overrides } as unknown as GameState;
}

const pick = (state: GameState, said: Record<string, number> = prologueDone) =>
  selectIcarusLine({ state, said, nowMs: 1_000_000, verbosity: 'all', lastSpokeAt: 0 });

/** Шаги до указанного — «дошёл до него». */
const upTo = (id: string) => {
  const steps = availableScenarioSteps(0);
  return steps.slice(0, steps.findIndex((s) => s.id === id)).map((s) => s.id);
};

describe('реплики открытия разделов', () => {
  it('на старте раздел исследований закрыт — ИКАР про него молчит', () => {
    expect(pick(stateWith())?.line.id).not.toBe('section_research');
  });

  it('дошёл до шага про исследования — звучит реплика про исследования', () => {
    const state = stateWith({ scenario: { completedIds: upTo('research'), unlockedAll: false } });
    // Все более ранние реплики уже сказаны, чтобы очередь не заслонила проверяемую.
    const said = { ...prologueDone, section_chains: 1 };
    expect(pick(state, said)?.line.id).toBe('section_research');
  });

  it('ветеран и нажавший «Открыть всё» реплик не слышат — они гаснут молча', () => {
    const veteran = stateWith({ prestige: { prestigeCount: 1 } });
    const unlocked = stateWith({ scenario: { completedIds: [], unlockedAll: true } });
    const sectionIds = ICARUS_LINES.filter((l) => l.id.startsWith('section_')).map((l) => l.id);
    for (const state of [veteran, unlocked]) {
      const gone = obsoleteLines(state, prologueDone).map((l) => l.id);
      for (const id of sectionIds) expect(gone, id).toContain(id);
    }
  });
});
