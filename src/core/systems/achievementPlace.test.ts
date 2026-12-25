/** «Достижения»: где делают, открыто ли, за что взяться сейчас (bigplan 77). */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import { createAchievementMeter } from '../../utils/achievementsHelpers';
import { ACHIEVEMENTS } from '../constants/achievements';
import type { GameState } from '../gameTypes';
import { achievementRows } from './achievementList';
import { achievementBlocked, achievementLock, achievementPlace, readyToStart } from './achievementPlace';
import { targetSection } from './goalLinks';

const S = () => useGameStore.getState();
const set = (patch: (s: GameState) => Partial<GameState>) => useGameStore.setState(patch(S()));
const byId = (id: string) => ACHIEVEMENTS.find((a) => a.id === id)!;
const unlockAll = (prestigeCount = 6) =>
  set((s) => ({ prestige: { ...s.prestige, prestigeCount }, scenario: { ...s.scenario, unlockedAll: true } }));
const ready = () =>
  readyToStart(achievementRows(ACHIEVEMENTS, {}, createAchievementMeter(S())), (a) => achievementBlocked(a, S()));

beforeEach(() => S().resetGame());

describe('закрытое', () => {
  it('открытое вознесением говорит, после какого, и перестаёт, когда открыто', () => {
    unlockAll();
    expect(achievementLock(byId('first_repeatable'), S())).toBe('откроется после первого вознесения');
    expect(achievementLock(byId('first_procedural'), S())).toBe('откроется после третьего вознесения');
    set((s) => ({ ascension: { ...s.ascension, unlocks: { ...s.ascension.unlocks, infiniteResearch: true } } }));
    expect(achievementLock(byId('first_repeatable'), S())).toBeNull();
  });

  it('в первой главе закрытый раздел назван, в открытой — ничего не мешает', () => {
    const politician = ACHIEVEMENTS.find((a) => a.requirement.customCheck === 'policies_activated')!;
    expect(achievementLock(politician, S())).toMatch(/откроется вместе с разделом «Политик/);
    unlockAll();
    expect(achievementLock(politician, S())).toBeNull();
  });
});

describe('«Можно начать сейчас»', () => {
  it('до трёх нетронутых, коротких и открытых; одно нажатие в «Политике» — среди них', () => {
    unlockAll();
    const rows = ready();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(3);
    for (const { achievement, progress } of rows) {
      expect(progress!.current).toBe(0);
      expect(progress!.target).toBeLessThanOrEqual(10);
      expect(achievementLock(achievement, S())).toBeNull();
      expect(achievementPlace(achievement)).not.toBeNull();
    }
    expect(rows.map(({ achievement }) => achievement.requirement.customCheck)).toContain('policies_activated');
    // Здание, до которого полдерева технологий, — не «сейчас».
    expect(achievementLock(byId('nuclear_engineer'), S())).toBeNull();
    expect(achievementBlocked(byId('nuclear_engineer'), S())).toBe(true);
  });
});

describe('место', () => {
  it('у каждого закрываемого вознесением достижения есть раздел', () => {
    for (const a of ACHIEVEMENTS.filter(({ requirement }) => requirement.type === 'custom' && requirement.customCheck === undefined)) {
      const lock = achievementLock(a, S());
      if (lock?.includes('вознесения')) expect(targetSection(achievementPlace(a)!), a.id).not.toBeNull();
    }
  });
});
