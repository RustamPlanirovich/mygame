import { describe, expect, it } from 'vitest';
import type { PanelSectionId } from '../../features/uiStore';
import { canOpenSection, type SectionAccessState } from './sectionAccess';

const game = (over: Record<string, unknown> = {}): SectionAccessState =>
  ({
    prestige: { prestigeCount: 0 },
    scenario: { completedIds: [], unlockedAll: false, waveNear: false },
    daily: { day: null, seed: null, startedAt: 0, submittedScore: null },
    npcTrader: { met: false },
    icarus: { archive: [], log: [] },
    ...over,
  }) as unknown as SectionAccessState;

const open = (state: SectionAccessState, sections: PanelSectionId[]) => sections.filter((s) => canOpenSection(state, s));

describe('открыт ли раздел', () => {
  it('новичку закрыто то, что ещё не пришло шагом или главой', () => {
    expect(open(game(), ['build', 'inspector', 'contact', 'market', 'finance', 'demons', 'achievements', 'daily', 'guild'])).toEqual([
      'build', 'inspector', 'contact',
    ]);
  });

  it('во второй главе открыты рынок и финансы, но не флот', () => {
    expect(open(game({ prestige: { prestigeCount: 1 } }), ['market', 'finance', 'demons', 'fleet'])).toEqual(['market', 'finance', 'demons']);
  });

  it('в забеге карты дня её раздел открыт с первой секунды — и только он', () => {
    const run = game({ daily: { day: '2026-12-24', seed: 1, startedAt: 0, submittedScore: null } });
    expect(open(run, ['daily', 'achievements', 'rewards'])).toEqual(['daily']);
  });

  it('торговец — после знакомства, журнал — когда есть что читать', () => {
    const later = { prestige: { prestigeCount: 3 } };
    expect(open(game(later), ['trader', 'archive'])).toEqual([]);
    expect(open(game({ ...later, npcTrader: { met: true }, icarus: { archive: [], log: [{ id: 'x' }] } }), ['trader', 'archive'])).toEqual([
      'trader', 'archive',
    ]);
  });
});
