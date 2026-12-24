/** Новый круг после вознесения начинается с первой цели — и у старых сейвов тоже (bigplan 71). */
import { describe, expect, it } from 'vitest';
import type { GameState } from '../gameTypes';
import type { ScenarioState } from '../gameTypes.tutorial';
import { CHAPTERS, SECTION_CHAPTER, chapterPrestigeOf, chapterReward, chapterStepsRemaining, sectionsClosedByAscension, storyPrestigeOf } from '../constants/chapters';
import { SCENARIO, SCENARIO_IDS, SCENARIO_STEP_SET, currentScenarioStep, getScenarioStep } from '../constants/scenario';
import { CHAPTER_SECTION_LABEL } from '../constants/sectionLabels';
import { D } from '../math/format';
import { closedSectionsText } from './restartSummary';
import { reviveScenarioCycle, settleAddedSteps } from './scenarioCycle';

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

describe('шаги, добавленные в идущую партию (bigplan 72)', () => {
  const old = SCENARIO.filter((s) => !s.addedIn);
  /** Шаги, которые были в сейве до правки: все до главы с этим престижем включительно. */
  const oldUpTo = (prestige: number) => old.filter((s) => (s.prestigeRequired ?? 0) <= prestige).map((s) => s.id);
  const settle = (prestigeCount: number, completedIds: string[], ascensionCount = 0, over: Partial<ScenarioState> = {}) => {
    const state = veteran(prestigeCount, ascensionCount, completedIds);
    return settleAddedSteps({ ...state.scenario, ...over }, state);
  };
  const left = (story: number, next: ScenarioState) => chapterStepsRemaining(story, next.completedIds).map((s) => s.id);
  const SIXTH = ['fleet', 'fleet_battle', 'fleet_escort'];
  const MILESTONES = ['mega_orbit', 'mega_blueprint', 'mega_first', 'mega_quarter', 'mega_half', 'mega_three_quarters'];

  it('первая глава: пройдена — «Престиж» открыт, ещё идёт — вторая турель впереди (bigplan 73)', () => {
    // Сейв прошлого набора: шаги шестой главы сверены, этого шага ещё не знает.
    const newcomer = (prestigeCount: number, completedIds: string[]) => {
      const state = { ...veteran(prestigeCount, 0, completedIds), stats: { contractsCompleted: 0 }, culture: { currentLevel: 0 } } as unknown as GameState;
      return settleAddedSteps({ ...state.scenario, stepSet: 1 }, state);
    };
    expect(left(0, newcomer(0, oldUpTo(0)))).toEqual([]);
    expect(left(0, newcomer(0, oldUpTo(0).filter((id) => id !== 'scale')))).toEqual(['scale', 'second_turret']);
    // Ушедшего дальше цель первой главы не догоняет.
    expect(newcomer(1, oldUpTo(0)).completedIds).toContain('second_turret');
  });

  it('шестая глава пройдена, «Престиж» ещё не нажат — кнопка остаётся открытой', () => {
    expect(left(5, settle(5, oldUpTo(5)))).toEqual([]);
  });

  it('шестая глава ещё идёт — новые шаги видны, как у всех', () => {
    expect(left(5, settle(5, oldUpTo(4)))).toEqual(SIXTH);
  });

  it('седьмая глава: к шагам шестой не возвращает, вехи Сферы остаются открытыми', () => {
    const next = settle(6, oldUpTo(5));
    expect(left(5, next)).toEqual([]);
    expect(currentScenarioStep(6, next.completedIds)?.id).toBe('mega_orbit');
    expect(left(6, next)).toEqual([...MILESTONES, 'megastructure']);
  });

  it('Сфера уже построена и засчитана — вехи пройдены, и на любом следующем престиже тоже', () => {
    for (const prestige of [6, 7, 12]) expect(left(prestige, settle(prestige, oldUpTo(6)))).toEqual([]);
  });

  it('вознёсшаяся партия: глава — по престижам круга', () => {
    // Круг дошёл до четвёртой главы: шаги шестой и седьмой впереди и подарены не будут.
    const fourth = settle(3, oldUpTo(2), 2);
    expect(fourth.completedIds).toEqual([...oldUpTo(2), 'second_turret']);
    expect(left(5, settle(5, oldUpTo(5), 2))).toEqual([]);
    expect(left(5, settle(6, oldUpTo(5), 2))).toEqual([]);
    expect(left(6, settle(6, oldUpTo(5), 2))).toEqual([...MILESTONES, 'megastructure']);
  });

  describe('веха «три четверти», выделенная из «Половины» (bigplan 73)', () => {
    /** Седьмая глава идёт: сейв прошлого набора знает все вехи, кроме новой. */
    const known = (last: string) => {
      const chapter = [...MILESTONES.filter((id) => id !== 'mega_three_quarters'), 'megastructure'];
      return [...SCENARIO.filter((s) => (s.prestigeRequired ?? 0) < 6).map((s) => s.id), ...chapter.slice(0, chapter.indexOf(last) + 1)];
    };
    const reopened = (last: string) => settle(6, known(last), 0, { stepSet: 1 });

    it('«Половина» закрыта — новая веха засчитана: за обе уже заплачено', () => {
      expect(left(6, reopened('mega_half'))).toEqual(['megastructure']);
    });

    it('«Половина» впереди — впереди и новая', () => {
      expect(left(6, reopened('mega_quarter'))).toEqual(['mega_half', 'mega_three_quarters', 'megastructure']);
    });

    it('Сфера построена — глава пройдена, «Престиж» открыт', () => {
      expect(left(6, reopened('megastructure'))).toEqual([]);
    });
  });

  it('сверка — один раз: корабль, построенный после неё, остальную главу не закрывает', () => {
    const met = settle(5, oldUpTo(4));
    expect(met.stepSet).toBe(SCENARIO_STEP_SET);
    const later = veteran(5, 0, [...met.completedIds, 'fleet']);
    const reopened = settleAddedSteps({ ...later.scenario, stepSet: met.stepSet }, later);
    expect(left(5, reopened)).toEqual(['fleet_battle', 'fleet_escort']);
  });
});

describe('что закроется при вознесении', () => {
  it('названы разделы глав, следов которых не останется', () => {
    const closing = sectionsClosedByAscension(veteran(6, 0));
    expect(closing.map((c) => c.chapter)).toEqual([4, 5, 6, 7]);
    const text = closedSectionsText(closing);
    expect(text).toContain('глава 5 — Галактики, Платформы, Караваны, Артефакты');
    expect(text).toContain('глава 6 — Флот');
    // Биржа и культура остаются открытыми — обещать их закрытие нечестно.
    expect(text).not.toContain('Рынок');
  });

  it('у каждого раздела главы есть подпись', () => {
    for (const section of CHAPTERS.flatMap((c) => c.sections)) expect(CHAPTER_SECTION_LABEL[section], section).toBeTruthy();
  });
});
