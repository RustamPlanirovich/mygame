/**
 * ЦЕПОЧКА ЦЕЛЕЙ И НОВЫЙ КРУГ (bigplan 71).
 *
 * Вознесение возвращает игрока на пустое поле к первой главе, а пройденные шаги оставались: карточка
 * говорила «Цели этой главы пройдены» над голой землёй, и ни одна глава круга больше ничего не
 * просила. Теперь круг начинается с первого шага. Награды это не печатает: каждый шаг платит один
 * раз за круг, а круг стоит шести перезапусков, порога Quantum Points и всех мегаструктур.
 */

import type { GameState, PrestigeState } from '../gameTypes';
import type { ScenarioState } from '../gameTypes.tutorial';
import { currentChapter, storyPrestigeOf, type StoryState } from '../constants/chapters';
import { CHAPTER_FINAL_STEP_ID, SCENARIO, SCENARIO_STEP_SET, chapterCountersNow } from '../constants/scenario';

type CycleState = Pick<GameState, 'scenario' | 'stats' | 'culture' | 'ascension'>;

/**
 * Сценарий сразу после престижа: шаги остаются, новая глава считает сделанное в ней, а игроку
 * показывают окно «Глава N» — если она и правда новая. Раньше новый забег начинался молча: пустое
 * поле и лишние пункты в меню (bigplan 71).
 */
export function scenarioAfterPrestige(state: CycleState & Pick<GameState, 'prestige'>, prestige: PrestigeState): ScenarioState {
  const { stats, culture, ascension } = state;
  const before = currentChapter(storyPrestigeOf(state)).number;
  // Что переживает сброс, то и остаётся уликой: контракты и культура.
  const after = currentChapter(storyPrestigeOf({ prestige, ascension, stats, culture })).number;
  return {
    ...state.scenario,
    // Счётчики сделок и контрактов пожизненные (аудит 12.2026, п. 144).
    chapterStart: chapterCountersNow(state),
    introChapter: after > before ? after : undefined,
  };
}

/**
 * Сценарий сразу после вознесения. Разделы первого забега не запираются: вернувшийся всё знает —
 * поэтому `unlockedAll`. Свёрнутость и «не показывать» — выбор игрока, их круг не трогает.
 */
export function scenarioAfterAscension(state: Pick<GameState, 'scenario' | 'stats'>): ScenarioState {
  return {
    ...state.scenario,
    currentIndex: 0,
    completedIds: [],
    unlockedAll: true,
    // Счётчики сделок и контрактов пожизненные: шаг нового круга считает сделанное в нём.
    chapterStart: chapterCountersNow(state),
    introChapter: 1,
  };
}

/**
 * Сейв, вознёсшийся ДО этой правки: шаги прошлого круга в нём помечены пройденными.
 *
 * Признак — пройден шаг главы, до которой новый круг ещё не дошёл: сам он такого не засчитает (шаги
 * идут по престижам круга, storyPrestigeOf). Прошлые главы круга считаем пройденными, текущую и
 * следующие — нет. Сейвы, где такого шага нет, возвращаются как есть, поэтому правка срабатывает
 * один раз и не требует ни нового поля, ни новой версии сейва.
 */
export function reviveScenarioCycle(
  scenario: ScenarioState,
  cycle: { prestigeCount: number; ascensionCount: number },
): ScenarioState {
  if (cycle.ascensionCount === 0) return scenario;
  const requiredOf = new Map(
    SCENARIO.map((step) => [step.id, step.id === CHAPTER_FINAL_STEP_ID ? 1 : (step.prestigeRequired ?? 0)]),
  );
  const stale = scenario.completedIds.some((id) => (requiredOf.get(id) ?? 0) > cycle.prestigeCount);
  if (!stale) return scenario;
  const completedIds = scenario.completedIds.filter((id) => {
    if (id === CHAPTER_FINAL_STEP_ID) return cycle.prestigeCount > 0;
    return (requiredOf.get(id) ?? 0) < cycle.prestigeCount;
  });
  return { ...scenario, completedIds, currentIndex: completedIds.length, unlockedAll: true };
}

/**
 * Сейв, начатый до того, как в главы добавили шаги (bigplan 72).
 *
 * Ворота престижа требуют все шаги главы, поэтому новый шаг закрыл бы кнопку тому, кто главу уже прошёл
 * и собирался её нажать, а ушедшего дальше вернул бы к целям прошлой главы. Правило: глава пройдена —
 * пройдены и её новые шаги. Без награды: она за работу, а этой работы игрок не делал.
 *
 * То же с шагом, выделенным из пройденного (`splitFrom`): прежний уже заплатил за оба.
 *
 * Глава ещё идёт — новые шаги открыты, как у всех. Что из них уже выполнено, ближайшая проверка засчитает
 * сама и заплатит один раз. Номер набора пишется в сейв, поэтому второй раз сверка не сработает: иначе
 * новая партия, построившая корабль, перезагрузкой страницы проходила бы остаток шестой главы.
 */
export function settleAddedSteps(scenario: ScenarioState, state: StoryState): ScenarioState {
  const known = scenario.stepSet ?? 0;
  if (known >= SCENARIO_STEP_SET) return scenario;
  const chapter = currentChapter(storyPrestigeOf(state)).prestigeRequired;
  const done = new Set(scenario.completedIds);
  const requiredOf = (step: (typeof SCENARIO)[number]) => step.prestigeRequired ?? 0;
  const isAdded = (step: (typeof SCENARIO)[number]) => (step.addedIn ?? 0) > known;
  const before = SCENARIO.filter(
    (step) => requiredOf(step) === chapter && step.id !== CHAPTER_FINAL_STEP_ID && !isAdded(step),
  );
  const chapterPassed = before.length > 0 && before.every((step) => done.has(step.id));
  const passed = SCENARIO.filter(
    (step) =>
      isAdded(step) &&
      !done.has(step.id) &&
      (requiredOf(step) < chapter ||
        (requiredOf(step) === chapter && (chapterPassed || (step.splitFrom !== undefined && done.has(step.splitFrom))))),
  ).map((step) => step.id);
  const settled = { ...scenario, stepSet: SCENARIO_STEP_SET };
  if (passed.length === 0) return settled;
  const completedIds = [...scenario.completedIds, ...passed];
  return { ...settled, completedIds, currentIndex: completedIds.length };
}
