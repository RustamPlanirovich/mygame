/** Новый круг после вознесения начинается с первой цели — и у старых сейвов тоже (bigplan 71). */
import { describe, expect, it } from 'vitest';
import type { GameState } from '../gameTypes';
import type { ScenarioState } from '../gameTypes.tutorial';
import { CHAPTERS, SECTION_CHAPTER, chapterPrestigeOf, chapterReward, sectionsClosedByAscension, storyPrestigeOf } from '../constants/chapters';
import { SCENARIO_IDS, currentScenarioStep, getScenarioStep } from '../constants/scenario';
import { CHAPTER_SECTION_LABEL } from '../constants/sectionLabels';
import { D } from '../math/format';
import { ascensionMessage } from './confirmTexts';
import { reviveScenarioCycle } from './scenarioCycle';

const scenario = (completedIds: string[]): ScenarioState => ({
  currentIndex: completedIds.length, completedIds, collapsed: true, dismissed: false, unlockedAll: false,
});
/** Игрок с пожизненными следами: контракты сданы, культура поднята. */
const veteran = (prestigeCount: number, ascensionCount: number, completedIds: string[] = SCENARIO_IDS) =>
  ({
    prestige: { prestigeCount, paidChapters: [], runPeakValuePerSec: D(100) },
    ascension: { ascensionCount },
    stats: { contractsCompleted: 12, mastery: { manualSales: 5, manualPurchases: 0 } },
    culture: { currentLevel: 4 },
    scenario: scenario(completedIds),
  }) as unknown as GameState;

describe('глава сюжета', () => {
  it('до вознесения считается по уликам, после — по престижам круга', () => {
    expect(storyPrestigeOf(veteran(0, 0))).toBe(chapterPrestigeOf(veteran(0, 0)));
    expect(storyPrestigeOf(veteran(0, 1))).toBe(0);
    expect(storyPrestigeOf(veteran(3, 1))).toBe(3);
    // Разделы те же: биржу и культуру круг не отбирает.
    expect(chapterPrestigeOf(veteran(0, 1))).toBe(SECTION_CHAPTER.culture);
  });

  it('первая глава нового круга ждёт своих шагов, а не платит сразу', () => {
    expect(chapterReward(veteran(0, 1, []))).toBe('steps');
  });
});

describe('сейв, вознёсшийся до правки', () => {
  const revive = (ids: string[], prestigeCount: number, ascensionCount = 1) =>
    reviveScenarioCycle(scenario(ids), { prestigeCount, ascensionCount });

  it('на пустом поле получает первую цель, разделы не запираются', () => {
    const next = revive(SCENARIO_IDS, 0);
    expect(currentScenarioStep(0, next.completedIds)?.id).toBe('energy');
    expect(next.unlockedAll).toBe(true);
  });

  it('посреди круга — цели своей главы, пройденные главы остаются пройденными', () => {
    const next = revive(SCENARIO_IDS, 3);
    expect(currentScenarioStep(3, next.completedIds)?.id).toBe('politics');
    expect(next.completedIds).toContain('market');
    for (const id of next.completedIds) expect(getScenarioStep(id)?.prestigeRequired ?? 0).toBeLessThan(3);
  });

  it('второй раз не срабатывает: прогресс нового круга цел', () => {
    const fresh = scenario(['energy', 'mining', 'chains']);
    expect(reviveScenarioCycle(fresh, { prestigeCount: 0, ascensionCount: 1 })).toBe(fresh);
    const once = revive(SCENARIO_IDS, 3);
    expect(reviveScenarioCycle(once, { prestigeCount: 3, ascensionCount: 1 })).toBe(once);
  });

  it('без вознесения не трогает ничего: ветеран по уликам прошёл шаги честно', () => {
    const ids = scenario(SCENARIO_IDS);
    expect(reviveScenarioCycle(ids, { prestigeCount: 0, ascensionCount: 0 })).toBe(ids);
  });
});

describe('что закроется при вознесении', () => {
  it('названы разделы глав, следов которых не останется', () => {
    const closing = sectionsClosedByAscension(veteran(6, 0));
    expect(closing.map((c) => c.chapter)).toEqual([4, 5, 6, 7]);
    const text = ascensionMessage(1, [], closing);
    expect(text).toContain('глава 5 — Галактики, Платформы, Логистика, Артефакты');
    expect(text).toContain('глава 6 — Флот');
    // Биржа и культура остаются открытыми — обещать их закрытие нечестно.
    expect(text).not.toContain('Рынок');
  });

  it('у каждого раздела главы есть подпись', () => {
    for (const section of CHAPTERS.flatMap((c) => c.sections)) expect(CHAPTER_SECTION_LABEL[section], section).toBeTruthy();
  });
});
