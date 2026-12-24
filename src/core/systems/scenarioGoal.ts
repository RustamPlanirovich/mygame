/**
 * ЧТО НАПИСАНО НА КАРТОЧКЕ ЦЕЛИ (bigplan 71).
 *
 * Заголовок шага — реплика ИКАРа: «Что-то одно тормозит всю станцию». Она объясняет, зачем, но не
 * говорит, ЧТО сделать, а карточка приходила свёрнутой в одну эту строку. Поэтому первой строкой
 * теперь стоит задание — со счётчиком или с тем, чего не хватает, — а реплика идёт под ней.
 *
 * Отсюда же — что дальше, когда шаги главы кончились: перезапуск и глава, которую он откроет, а
 * после последней главы — вознесение. Раньше на этом месте было «Цели этой главы пройдены», и
 * дорогу в «Престиж» игрок угадывал сам.
 *
 * Все поля плоские: карточка сравнивает их через useShallow и перерисовывается, когда поменялась
 * строка, а не пять раз в секунду.
 */

import type Decimal from 'break_eternity.js';
import type { BuildPanelCategory, GameState } from '../gameTypes';
import type { PanelSectionId } from '../../features/uiStore';
import { ascensionStatus } from '../constants/ascension';
import { CHAPTERS, chapterStepsRemaining, currentChapter, nextChapter, storyPrestigeOf, type Chapter } from '../constants/chapters';
import { CULTURE_LEVELS } from '../constants/cultureLevels';
import {
  CHAPTER_FINAL_STEP_ID,
  OWN_PRODUCTION_MIN,
  SCENARIO,
  getScenarioStep,
  hasOwnProduction,
  placedCount,
  totalPlaced,
  type ScenarioStep,
} from '../constants/scenario';
import { CHAPTER_SECTION_LABEL } from '../constants/sectionLabels';
import { SHIP_DEFINITIONS } from '../constants/ships';
import { TECHNOLOGIES } from '../constants/technologies';
import { costLabel } from '../i18n/costLabel';
import { plural } from '../i18n/plural';
import { D, formatNumber } from '../math/format';
import { formatPoints } from './confirmTexts';
import { buildCreditCost } from './construction';
import { buildingCostMultiplierOf, nextCopyCost } from './buildingPrice';

// ── Задание шага ────────────────────────────────────────────────────────────

/** Счётное — целым: «Сталь 5», а не «Сталь 5.00», как печатает formatNumber до сотни. */
const whole = (n: Decimal): string => (n.lt(1e6) ? formatPoints(n.toNumber()) : formatNumber(n));

/** «Сталь 5, Кредиты 444» — чего не хватает до цены; пусто, если хватает всего. */
function lacking(state: GameState, cost: Partial<Record<string, Decimal>>): string {
  return Object.entries(cost)
    .flatMap(([id, need]) => {
      const have = id === 'credits' ? state.currency.credits : state.resources[id as keyof GameState['resources']]?.amount;
      const lack = (need ?? D(0)).sub(have ?? D(0));
      return lack.gt(0) ? [`${costLabel(id)} ${whole(lack.ceil())}`] : [];
    })
    .join(', ');
}

const withLack = (task: string, lack: string): string => (lack ? `${task}: не хватает — ${lack}` : task);

/** «Поставьте турель» — и чего на неё не хватает по нынешней цене. */
function buildTask(state: GameState, buildingId: string, task: string): string {
  const building = state.buildings.find((b) => b.id === buildingId);
  if (!building) return task;
  const multiplier = buildingCostMultiplierOf(state);
  return withLack(task, lacking(state, { ...nextCopyCost(building, multiplier), credits: buildCreditCost(building, multiplier) }));
}

/** Счётчик или работающее производство: шаги глав 2, 4 и 5 без него не засчитываются. */
const productionTask = (state: GameState): string =>
  `Запустите добычу и переработку: пик ${formatNumber(state.prestige.runPeakValuePerSec)} из ${formatNumber(D(OWN_PRODUCTION_MIN.get()))} ₡/с`;

const maxLevel = (state: GameState): number =>
  Object.values(state.grid.tileLevels ?? {}).reduce((max, level) => Math.max(max, level), 1);

/** Шаг → что сделать, одной строкой. Полноту сторожит scenarioGoal.test.ts. */
const STEP_TASKS: Record<string, (state: GameState) => string> = {
  energy: (s) => buildTask(s, 'generator_mk1', 'Поставьте генератор рядом с рудой'),
  mining: (s) => buildTask(s, 'miner_mk1', 'Поставьте добытчик на рудную жилу'),
  chains: (s) => `Поставьте пять зданий: сейчас ${totalPlaced(s)}`,
  research: (s) => {
    const tech = TECHNOLOGIES.basic_processing;
    const points = s.currency.researchPoints;
    return points.gte(tech.cost)
      ? `Изучите «${tech.name}» — очков хватает`
      : `Изучите «${tech.name}»: очков исследований ${whole(points.floor())} из ${whole(D(tech.cost))}`;
  },
  processing: (s) =>
    placedCount(s, 'steel_smelter_mk1') > 0
      ? 'Дождитесь первой стали: плавильне нужны руда и углерод'
      : buildTask(s, 'steel_smelter_mk1', 'Поставьте плавильню'),
  defense: (s) => buildTask(s, 'turret_mk1', 'Поставьте турель у базы'),
  storage: (s) => buildTask(s, 'warehouse_mk1', 'Поставьте склад'),
  automation: () => 'Включите любую подпрограмму ИКАРа',
  levels: (s) => `Улучшите любое здание до третьего уровня: сейчас ${maxLevel(s)}`,
  scale: (s) => `Доведите станцию до 30 зданий: сейчас ${totalPlaced(s)}`,
  market: () => 'Продайте или купите что-нибудь на рынке',
  contracts: (s) => (hasOwnProduction(s) ? 'Сдайте один контракт' : productionTask(s)),
  culture: (s) => {
    const need = CULTURE_LEVELS.find((level) => level.level === 2)?.requiredCulture ?? D(0);
    if (s.culture.culturePerSecond.gt(0)) {
      return `Поднимите культуру до второго уровня: ${whole(s.culture.culture.floor())} из ${whole(need)}`;
    }
    return buildTask(s, 'library_mk1', 'Поставьте библиотеку');
  },
  politics: (s) =>
    s.politics.activePolicies.length > 0
      ? 'Заработайте влияние здесь: сдайте контракт или поставьте Политический центр'
      : 'Примите одну политику',
  expansion: (s) => (hasOwnProduction(s) ? 'Откройте вторую галактику или постройте платформу' : productionTask(s)),
  fleet: (s) => {
    const ship = SHIP_DEFINITIONS.fighter;
    return s.fleet.buildQueue.length > 0
      ? 'Дождитесь первого корабля: он строится'
      : withLack(`Постройте корабль «${ship.name}»`, lacking(s, ship.buildCost));
  },
  megastructure: (s) =>
    s.megastructures.constructionQueue.length > 0
      ? 'Дождитесь мегаструктуры: она строится'
      : 'Постройте Сферу Дайсона: вносите взносы',
};

/** Что сделать, чтобы закрыть шаг. У шага без задания — его заголовок. */
export function stepTask(step: ScenarioStep, state: GameState): string {
  return STEP_TASKS[step.id]?.(state) ?? step.title;
}

/** Шаги с заданием — для теста. */
export const STEPS_WITH_TASK: readonly string[] = Object.keys(STEP_TASKS);

// ── Что откроет глава ───────────────────────────────────────────────────────

/** «Рынок, Финансы, Чат, новые технологии» — что глава прибавляет к прежним. */
export function chapterOpens(chapter: Chapter, buildings: GameState['buildings']): string {
  const before = CHAPTERS.find((c) => c.number === chapter.number - 1);
  return [
    ...chapter.sections.map((id) => CHAPTER_SECTION_LABEL[id]),
    ...(chapter.features?.includes('maps') ? ['выбор планеты'] : []),
    ...(chapter.buildings ?? []).map((id) => {
      const name = buildings.find((b) => b.id === id)?.name;
      return name && `«${name}»`;
    }),
    ...(before && chapter.maxEra > before.maxEra ? ['новые технологии'] : []),
  ]
    .filter(Boolean)
    .join(', ');
}

// ── Карточка ────────────────────────────────────────────────────────────────

export type GoalReward = ScenarioStep['reward'];

export interface ScenarioGoal {
  kind: 'step' | 'restart' | 'ascension';
  stepId: string | null;
  /** Номер главы сюжета — по нему карточка решает, приходить ли развёрнутой. */
  chapter: number;
  /** Задание — первая строка, видна и в свёрнутом виде. */
  task: string;
  /** Реплика ИКАРа. */
  title: string;
  why: string;
  where: string;
  section: PanelSectionId | undefined;
  buildCategory: BuildPanelCategory | undefined;
  /** Подпись кнопки перехода. */
  button: string;
  reward: string;
  /** Шагов главы пройдено и всего. */
  done: number;
  total: number;
}

export function rewardText(reward: GoalReward): string {
  if (!reward) return '';
  return [
    reward.credits && `+${whole(D(reward.credits))} ₡`,
    reward.researchPoints && `+${whole(D(reward.researchPoints))} иссл.`,
    reward.influence && `+${whole(D(reward.influence))} вл.`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Куда ведёт перезапуск — для панели «Престиж»; `null`, когда новых глав больше нет. */
export function restartOpens(state: GameState): string | null {
  const chapter = nextChapter(storyPrestigeOf(state));
  if (!chapter) return null;
  const left = Math.max(1, chapter.prestigeRequired - state.prestige.prestigeCount);
  const opens = chapterOpens(chapter, state.buildings);
  const name = `глава ${chapter.number} «${chapter.title}»${opens ? `: ${opens}` : ''}`;
  return left === 1 ? `Откроется ${name}` : `До следующей главы перезапусков: ${left}. Потом — ${name}`;
}

function restartGoal(state: GameState, chapter: Chapter, next: Chapter): Pick<ScenarioGoal, 'task' | 'title' | 'why'> {
  const restarts = Math.max(1, next.prestigeRequired - state.prestige.prestigeCount);
  const opens = chapterOpens(next, state.buildings);
  const target = `главу ${next.number} «${next.title}»${opens ? `: ${opens}` : ''}`;
  return {
    task: `Глава ${chapter.number} пройдена. Дальше — перезапуск`,
    title: 'Дальше — только через перезапуск',
    why:
      restarts === 1
        ? `Перезапуск откроет ${target}. Станция начнётся заново, Quantum Points и улучшения престижа останутся.`
        : // Главу дали улики, а не престижи (ветеран до появления глав): одного перезапуска мало.
          `${restarts} ${plural(restarts, 'перезапуск откроет', 'перезапуска откроют', 'перезапусков откроют')} ${target}. Каждый начинает станцию заново и приносит Quantum Points.`,
  };
}

function ascensionGoal(state: GameState): Pick<ScenarioGoal, 'task' | 'title' | 'why'> {
  const { prestiges, quantumPoints, megastructures, met } = ascensionStatus(state.prestige, state.megastructures);
  const left = [
    !quantumPoints.met && `Quantum Points ${formatPoints(quantumPoints.have)} из ${formatPoints(quantumPoints.need)} — их приносит каждый престиж`,
    !prestiges.met && `престижей ${prestiges.have} из ${prestiges.need}`,
    !megastructures.met && `мегаструктур ${megastructures.have} из ${megastructures.need}, все в одном забеге`,
  ].filter(Boolean);
  return {
    task: met
      ? 'Всё готово к вознесению'
      : !quantumPoints.met
        ? `Вознесение: ${formatPoints(quantumPoints.have)} из ${formatPoints(quantumPoints.need)} QP`
        : !prestiges.met
          ? `Вознесение: престижей ${prestiges.have} из ${prestiges.need}`
          : `Вознесение: мегаструктур ${megastructures.have} из ${megastructures.need}`,
    title: 'История рассказана. Мы — нет',
    why: [
      // Что открывает круг — performAscension, unlocks: первые три дают новое, дальше растут бонусы.
      state.ascension.ascensionCount >= 3
        ? 'Главы этого круга кончились. Вознесение начинает новый — с очками вознесения и бонусами сильнее прежних.'
        : 'Главы кончились, игра — нет. Вознесение начинает новый круг, и первые три открывают новое: повторяемые исследования, эволюцию зданий, процедурные галактики.',
      left.length > 0 ? `Осталось: ${left.join('; ')}.` : '',
      'Концовки собирают в «Мегаструктурах» — их четыре, и каждая прибавляет к престижу.',
    ]
      .filter(Boolean)
      .join(' '),
  };
}

/** Окно новой главы: что она открыла и с чего начать. */
export interface ChapterIntro {
  title: string;
  subtitle: string;
  line: string;
  opens: string;
}

/** `null` — показывать нечего. Поля плоские, как у карточки: окно подписано на стор через useShallow. */
export function chapterIntro(state: GameState): ChapterIntro | null {
  const chapter = CHAPTERS.find((c) => c.number === state.scenario.introChapter);
  if (!chapter) return null;
  const newCycle = chapter.number === 1;
  return {
    title: `Глава ${chapter.number}. ${chapter.title}`,
    subtitle: newCycle ? 'Вознесение: новый круг' : 'Перезапуск: новая глава',
    line: chapter.line,
    opens: newCycle
      ? 'Quantum Points и главы — заново, цели и их награды придут снова. Разделы, которые закрылись, вернутся каждый со своей главой.'
      : `Открыто: ${chapterOpens(chapter, state.buildings)}.`,
  };
}

/** Что показать на карточке цели прямо сейчас. */
export function scenarioGoal(state: GameState): ScenarioGoal {
  const story = storyPrestigeOf(state);
  const chapter = currentChapter(story);
  const { completedIds } = state.scenario;
  const total = SCENARIO.filter(
    (s) => (s.prestigeRequired ?? 0) === chapter.prestigeRequired && s.id !== CHAPTER_FINAL_STEP_ID,
  ).length;
  // Шаги своей главы, а не первый невыполненный из всех: перезапуск запирают именно они.
  const remaining = chapterStepsRemaining(story, completedIds);
  const counters = { chapter: chapter.number, done: total - remaining.length, total };

  const step = remaining[0];
  if (step) {
    return {
      ...counters,
      kind: 'step',
      stepId: step.id,
      task: stepTask(step, state),
      title: step.title,
      why: step.why,
      where: step.where ?? '',
      section: step.section,
      buildCategory: step.buildCategory,
      button: 'Показать где',
      reward: rewardText(step.reward),
    };
  }

  const next = nextChapter(story);
  const final = getScenarioStep(CHAPTER_FINAL_STEP_ID);
  return {
    ...counters,
    kind: next ? 'restart' : 'ascension',
    stepId: null,
    ...(next ? restartGoal(state, chapter, next) : ascensionGoal(state)),
    where: next ? 'Панель «Престиж»' : 'Панель «Престиж», вкладка «Вознесение»',
    section: 'prestige',
    buildCategory: undefined,
    button: 'Открыть «Престиж»',
    reward: next && !completedIds.includes(CHAPTER_FINAL_STEP_ID) ? rewardText(final?.reward) : '',
  };
}
