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

import type { BuildPanelCategory, DemonId, GameState, MegastructureId, TechnologyId } from '../gameTypes';
import type { PanelSectionId, PrestigeTabId } from '../../features/uiStore';
import { ascensionStatus } from '../constants/ascension';
import {
  CHAPTERS,
  chapterStepsRemaining,
  currentChapter,
  isSectionOpen,
  nextChapter,
  storyPrestigeOf,
  type Chapter,
} from '../constants/chapters';
import { CULTURE_LEVELS } from '../constants/cultureLevels';
import { MEGASTRUCTURES, achievedEndingIds } from '../constants/megastructures';
import { POLICIES, missingTechnologies } from '../constants/policies';
import { readyQuestRewards } from '../constants/quests';
import {
  CHAPTER_FINAL_STEP_ID,
  OWN_PRODUCTION_MIN,
  SCENARIO,
  getScenarioStep,
  caravanEscort,
  hasOwnProduction,
  needsCarbon,
  placedCount,
  totalPlaced,
  type ScenarioStep,
} from '../constants/scenario';
import { CHAPTER_SECTION_LABEL } from '../constants/sectionLabels';
import { SHIP_DEFINITIONS } from '../constants/ships';
import { getMapDefinition } from '../constants/maps';
import { TECHNOLOGIES } from '../constants/technologies';
import { costLabel } from '../i18n/costLabel';
import { plural } from '../i18n/plural';
import { rewardLabel } from '../i18n/rewardLabel';
import { roughTime } from '../i18n/roughTime';
import { D, formatNumber, formatPercent, formatRate } from '../math/format';
import { BASE_SHIELD_ID, BASE_TURRET_ID } from './baseDefenseStatus';
import { formatPoints } from './confirmTexts';
import { demonMasteryProgress, isDemonMastered } from './demonMastery';
import { laggingLine } from './funding';
import type { GoalTarget } from './goalLinks';
import {
  GENERATOR_ID,
  HARVESTER_ID,
  SMELTER_ID,
  blockersOf,
  buildingPlan,
  buildingWait,
  energyStep,
  influenceStep,
  pricePlan,
  productionPlan,
  techTask,
  whole,
  withFirstStep,
  type PlanStep,
} from './goalPlan';
import { formatRemaining, remainingMs } from './jobs';
import { megastructureTechnologies } from './megastructureAccess';
import { currentMegastructure, fundingLines, fundingProgress } from './megastructureFunding';
import { PLATFORM_CREDIT_COST, PLATFORM_INFLUENCE_COST } from './platformCost';
import { platformBuildLock } from './platformDefense';
import { prestigeShop } from './prestigeShop';

/** Меньше — и на добытчик уже не хватает: спрашиваем, прибывает ли энергия. */
const LOW_ENERGY = 100;

// ── Задание шага ────────────────────────────────────────────────────────────

/** Что сказать о шаге прямо сейчас. Незаданное берётся из самого шага. */
export interface StepAim {
  /** Само задание, без «с чего начать». */
  text: string;
  /** Что сделать до него, по порядку (goalPlan.ts). Пусто — ничего не мешает. */
  plan?: PlanStep[];
  why?: string;
  where?: string;
  section?: PanelSectionId;
  /** Место, которое важнее обычной ссылки шага. */
  target?: GoalTarget;
  /** Здание, о котором задание: чего на него не хватает, показывает шапка телефона. */
  buildingId?: string;
}

/** «Поставьте турель»: уже строится — ждём, иначе — чего не хватает и с чего начать. */
function buildAim(state: GameState, buildingId: string, text: string): StepAim {
  const wait = buildingWait(state, buildingId);
  if (wait) return { text: wait.text, target: wait.target ?? undefined };
  return { text, buildingId, plan: buildingPlan(state, buildingId) };
}

/** Счётчик и порядок работающей станции: шаги глав 2 и 5 без неё не засчитываются. */
const productionAim = (state: GameState, why: string): StepAim => ({
  text: `Запустите добычу и переработку: пик ${formatNumber(state.prestige.runPeakValuePerSec)} из ${formatNumber(D(OWN_PRODUCTION_MIN.get()))} ₡/с`,
  plan: productionPlan(state),
  why,
  where: '«Строительство»: «Добыча», затем «Переработка»',
  section: 'build',
});

const maxLevel = (state: GameState): number =>
  Object.values(state.grid.tileLevels ?? {}).reduce((max, level) => Math.max(max, level), 1);

const inResearch = (id: TechnologyId) => ({
  where: `Панель «Исследования», «${TECHNOLOGIES[id].name}»`,
  section: 'research' as const,
  target: { to: 'technology', technologyId: id } as const,
});

/** Очки на технологию лежат в невыданных наградах — сначала за ними. */
function techAim(state: GameState, id: TechnologyId, purpose = ''): StepAim {
  const ready = isSectionOpen('quests', storyPrestigeOf(state), state.scenario) ? readyQuestRewards(state.quests.activeQuests).researchPoints : 0;
  const short = state.currency.researchPoints.lt(TECHNOLOGIES[id].cost);
  return {
    text: techTask(state, id, purpose),
    plan:
      ready > 0 && short
        ? [{ kind: 'do', text: `Заберите награды в «Поручениях»: там ${formatPoints(ready)} очков исследований`, target: { to: 'section', section: 'quests' } }]
        : [],
  };
}

/** Каравану и бою на мирной планете нужна платформа. Что сделать, чтобы она появилась; `null` — уже есть. */
function platformLead(state: GameState): StepAim | null {
  if (state.galaxies.platforms.length > 0) return null;
  const lock = platformBuildLock(state.research.technologies);
  if (lock) return { ...techAim(state, lock, ' для платформы'), ...inResearch(lock) };
  return {
    text: 'Постройте платформу',
    plan: pricePlan(state, { credits: D(PLATFORM_CREDIT_COST.get()), influence: D(PLATFORM_INFLUENCE_COST.get()) }),
    where: 'Панель «Платформы»',
    section: 'platforms',
  };
}

function shipAim(state: GameState): StepAim {
  const ship = SHIP_DEFINITIONS.fighter;
  if (state.fleet.buildQueue.length > 0) return { text: 'Дождитесь первого корабля: он строится' };
  return { text: `Постройте корабль «${ship.name}»`, plan: pricePlan(state, ship.buildCost) };
}

/** Корабль погиб или разобран — шаги о флоте начинаются с нового. */
const shipLead = (state: GameState): StepAim | null =>
  state.fleet.ships.length > 0 ? null : { ...shipAim(state), where: 'Панель «Флот»', section: 'fleet' };

/** Волны ходят и к базе — на мирной планете только к платформе. */
const isPeacefulPlanet = (state: GameState): boolean =>
  !!state.maps.currentMapId && getMapDefinition(state.maps.currentMapId)?.modifiers.includes('peaceful') === true;

function battleTask(state: GameState): string {
  const { ships, autoDefend } = state.fleet;
  if (ships.some((ship) => ship.inBattle)) return 'Идёт бой: корабль должен из него вернуться';
  if (ships.every((ship) => ship.status === 'repairing')) return 'Корабль в доке: почините его или дождитесь конца ремонта';
  const guard = isPeacefulPlanet(state) ? 'платформе: у базы на этой планете волн нет' : 'базе';
  return autoDefend || ships.some((ship) => ship.assignedTo && ship.status !== 'repairing')
    ? 'Дождитесь волны: корабль встретит её сам'
    : `Включите «Автозащиту» или приставьте корабль к ${guard}`;
}

/** «Сталь, 12.4 %» — вниз: иначе «25 %» стояло бы у невыполненной цели. */
function laggingShare(state: GameState, id: MegastructureId): string {
  const worst = laggingLine(fundingLines(id, state.megastructures.funds[id]));
  return `${costLabel(worst.key)}, ${formatPercent(Math.floor(fundingProgress(id, state.megastructures) * 1000) / 1000, 1)}`;
}

/** Веху держит самая отстающая позиция, и число без её имени ничего не говорит (bigplan 73). */
const sphereTask = (state: GameState, task: string): string => `${task}: отстаёт ${laggingShare(state, 'dyson_sphere')}`;

/** Сталь на турель есть, а орудие уже строится — второй раз его не просим. */
function secondTurretAim(state: GameState): StepAim {
  const ids = [BASE_TURRET_ID, BASE_SHIELD_ID];
  if (ids.reduce((sum, id) => sum + placedCount(state, id), 0) >= 2) {
    const wait = ids.map((id) => buildingWait(state, id)).find(Boolean);
    if (wait) return { text: wait.text, target: wait.target ?? undefined };
  }
  return { text: 'Поставьте вторую турель', buildingId: BASE_TURRET_ID, plan: buildingPlan(state, BASE_TURRET_ID) };
}

function chainsAim(state: GameState): StepAim {
  const text = `Поставьте пять зданий: сейчас ${totalPlaced(state)}`;
  const energy = state.resources.energy.amount.lt(LOW_ENERGY) ? energyStep(state) : null;
  if (!needsCarbon(state)) return { text, plan: energy ? [energy] : [] };
  const harvester = buildAim(state, HARVESTER_ID, 'Поставьте сборщик углерода');
  if (totalPlaced(state) >= 5) return { ...harvester, target: { to: 'deposit', deposit: 'carbon', buildingId: HARVESTER_ID } };
  return {
    text,
    plan: [
      ...(harvester.plan ?? []),
      { kind: 'do', text: 'Поставьте сборщик углерода: без него не сварить сталь', target: { to: 'deposit', deposit: 'carbon', buildingId: HARVESTER_ID } },
    ],
  };
}

function smelterAim(state: GameState): StepAim {
  if (placedCount(state, SMELTER_ID) === 0) return buildAim(state, SMELTER_ID, 'Поставьте плавильню');
  const plan = blockersOf(state, SMELTER_ID);
  return plan.length > 0
    ? { text: 'Получите первую сталь', plan }
    : { text: 'Дождитесь первой стали: плавильня работает' };
}

/** Подпрограмма открывается, когда игрок уже делал это сам: включать пока нечего — говорим, чего ждать. */
function automationAim(state: GameState): StepAim {
  const text = 'Включите любую подпрограмму ИКАРа';
  if ((Object.keys(state.demons.active) as DemonId[]).some((id) => isDemonMastered(id, state.stats))) return { text };
  const { have, need } = demonMasteryProgress('oracle', state.stats);
  return {
    text,
    plan: [{ kind: 'do', text: `Поставьте десять зданий: откроется «Аналитик», сейчас ${have} из ${need}`, target: { to: 'catalog', category: 'all' } }],
  };
}

const LIBRARY_ID = 'library_mk1';

/**
 * После постройки библиотеки карточка продолжала объяснять, где взять пластик и какие технологии изучить: всё это уже
 * сделано, а что теперь надо просто ждать, и сколько, не говорила (bigplan 77).
 */
function cultureAim(state: GameState): StepAim {
  const { culture, culturePerSecond } = state.culture;
  const need = CULTURE_LEVELS.find((level) => level.level === 2)?.requiredCulture ?? D(0);
  const text = `Поднимите культуру до второго уровня: ${whole(culture.floor())} из ${whole(need)}`;
  const inCulture = { where: 'Панель «Культура»', section: 'culture', target: { to: 'section', section: 'culture' } } as const;
  if (culturePerSecond.gt(0)) {
    const seconds = need.sub(culture).max(0).div(culturePerSecond).toNumber();
    return {
      text: `${text} — ещё ${roughTime(seconds)}`,
      why: `Библиотека копит культуру сама, сейчас ${formatRate(culturePerSecond)}. Ещё одна прибавит столько же, а до уровня можно и просто подождать.`,
      ...inCulture,
    };
  }
  if (placedCount(state, LIBRARY_ID) === 0) return buildAim(state, LIBRARY_ID, 'Поставьте библиотеку');
  return {
    text,
    plan: blockersOf(state, LIBRARY_ID),
    why: 'Библиотека копит культуру, пока работает и получает энергию.',
    ...inCulture,
    target: { to: 'placed', buildingId: LIBRARY_ID },
  };
}

const CENTER_ID = 'political_center_mk1';

function politicsAim(state: GameState): StepAim {
  if (state.politics.activePolicies.length > 0) {
    const wait = buildingWait(state, CENTER_ID);
    if (wait) return { text: wait.text, target: wait.target ?? undefined };
    return {
      text: 'Заработайте влияние здесь: сдайте контракт или поставьте Политический центр',
      why: 'Политика уже действует и каждую секунду тратит влияние. Кончится запас — она отключится, поэтому нужен свой приход.',
    };
  }
  const cheapest = Object.values(POLICIES)
    .filter((policy) => missingTechnologies(policy, state.research.technologies).length === 0)
    .reduce((min, policy) => Math.min(min, policy.influenceCost), Infinity);
  const enough = state.currency.influence.gte(cheapest);
  return {
    text: `Примите одну политику${enough ? '' : `: самая доступная стоит ${formatPoints(cheapest)} влияния`}`,
    plan: enough ? [] : [influenceStep(state, D(cheapest))],
  };
}

const contractAim = (state: GameState): StepAim =>
  hasOwnProduction(state)
    ? { text: 'Сдайте один контракт' }
    : productionAim(state, 'Контракт засчитаю, когда за ним стоит работающая станция: свои добытчики и плавильня, а не купленный груз.');

const expansionAim = (state: GameState): StepAim =>
  hasOwnProduction(state)
    ? { text: 'Откройте вторую галактику или постройте платформу' }
    : productionAim(state, 'Форпосту нужно снабжение, поэтому сначала — работающая станция здесь: добытчики и плавильня.');

/** Шаг → что сделать. Полноту сторожит scenarioGoal.test.ts. */
const STEP_AIMS: Record<string, (state: GameState) => StepAim> = {
  energy: (s) => buildAim(s, GENERATOR_ID, 'Поставьте генератор рядом с рудой'),
  mining: (s) => buildAim(s, 'miner_mk1', 'Поставьте добытчик на рудную жилу'),
  chains: chainsAim,
  research: (s) => techAim(s, 'basic_processing'),
  processing: smelterAim,
  defense: (s) => buildAim(s, BASE_TURRET_ID, 'Поставьте турель у базы'),
  storage: (s) => buildAim(s, 'warehouse_mk1', 'Поставьте склад'),
  automation: automationAim,
  levels: (s) => ({ text: `Улучшите любое здание до третьего уровня: сейчас ${maxLevel(s)}` }),
  scale: (s) => {
    const energy = s.resources.energy.amount.lt(LOW_ENERGY) ? energyStep(s) : null;
    return { text: `Доведите станцию до 30 зданий: сейчас ${totalPlaced(s)}`, plan: energy ? [energy] : [] };
  },
  second_turret: secondTurretAim,
  market: () => ({ text: 'Продайте или купите что-нибудь на рынке' }),
  contracts: contractAim,
  culture: cultureAim,
  politics: politicsAim,
  expansion: expansionAim,
  fleet: shipAim,
  fleet_battle: (s) => shipLead(s) ?? (isPeacefulPlanet(s) ? platformLead(s) : null) ?? { text: battleTask(s) },
  fleet_escort: (s) =>
    platformLead(s) ?? shipLead(s) ?? { text: caravanEscort(s) ? 'Караван идёт под охраной' : 'Отправьте караван с кораблём охраны' },
  mega_orbit: (s) => techAim(s, 'space_stations'),
  mega_blueprint: (s) => techAim(s, 'megastructures'),
  mega_first: () => ({ text: 'Внесите первый взнос на Сферу Дайсона: любой ресурс, сколько есть' }),
  mega_quarter: (s) => ({ text: sphereTask(s, 'Внесите четверть каждой позиции Сферы Дайсона') }),
  mega_half: (s) => ({ text: sphereTask(s, 'Внесите половину каждой позиции Сферы Дайсона') }),
  mega_three_quarters: (s) => ({ text: sphereTask(s, 'Внесите три четверти каждой позиции Сферы Дайсона') }),
  megastructure: (s) => ({
    // Именно Сфера: другая мегаструктура в очереди главу не закроет.
    text: s.megastructures.constructionQueue.some((job) => job.megastructureId === 'dyson_sphere')
      ? 'Дождитесь Сферы Дайсона: она строится'
      : sphereTask(s, 'Внесите всё на Сферу Дайсона'),
  }),
};

/*
 * Карточку, кнопку и список дел спрашивают порознь об одном и том же состоянии, а разбор нехватки обходит поле.
 * Состояние стора неизменяемо: новое — новый объект, и прежний ответ уходит вместе с ним.
 */
const aims = new WeakMap<GameState, Map<string, StepAim>>();

/** Что сказать о шаге прямо сейчас. У шага без своих слов — его заголовок. */
export function stepAim(step: Pick<ScenarioStep, 'id' | 'title'>, state: GameState): StepAim {
  let known = aims.get(state);
  if (!known) aims.set(state, (known = new Map()));
  let aim = known.get(step.id);
  if (!aim) known.set(step.id, (aim = STEP_AIMS[step.id]?.(state) ?? { text: step.title }));
  return aim;
}

/** Одной строкой: что сделать и с чего начать. */
export function stepTask(step: ScenarioStep, state: GameState): string {
  const { text, plan = [] } = stepAim(step, state);
  return withFirstStep(text, plan);
}

/** Шаги с заданием — для теста. */
export const STEPS_WITH_TASK: readonly string[] = Object.keys(STEP_AIMS);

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
  /** Задание и с чего начать — первая строка, видна и в свёрнутом виде. */
  task: string;
  /** Само задание, без «с чего начать»: порядок действий под ним стоит списком. */
  brief: string;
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
  return rewardLabel(reward);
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

/** Ради чего перезапускать: следующая глава и награда за пройденную, если её ещё не платили (bigplan 77). */
export function chapterPrize(state: GameState): string[] {
  const opens = restartOpens(state);
  const final = SCENARIO.find((step) => step.id === CHAPTER_FINAL_STEP_ID);
  const paid = state.scenario.completedIds.includes(CHAPTER_FINAL_STEP_ID);
  return [
    ...(opens ? [opens] : []),
    ...(final?.reward && !paid ? [`за пройденную главу: ${rewardText(final.reward)}`] : []),
  ];
}

function restartGoal(state: GameState, chapter: Chapter, next: Chapter): Pick<ScenarioGoal, 'task' | 'brief' | 'title' | 'why' | 'where'> {
  const restarts = Math.max(1, next.prestigeRequired - state.prestige.prestigeCount);
  const opens = chapterOpens(next, state.buildings);
  const target = `главу ${next.number} «${next.title}»${opens ? `: ${opens}` : ''}`;
  const task = `Глава ${chapter.number} пройдена. Дальше — перезапуск`;
  return {
    task,
    brief: task,
    title: 'Дальше — только через перезапуск',
    where: 'Панель «Престиж», вкладка «Перезапуск»',
    why:
      restarts === 1
        ? `Перезапуск откроет ${target}. Станция начнётся заново, Quantum Points и улучшения престижа останутся.`
        : // Главу дали улики, а не престижи (ветеран до появления глав): одного перезапуска мало.
          `${restarts} ${plural(restarts, 'перезапуск откроет', 'перезапуска откроют', 'перезапусков откроют')} ${target}. Каждый начинает станцию заново и приносит Quantum Points.`,
  };
}

// ── Вознесение ──────────────────────────────────────────────────────────────

/**
 * Ступени к вознесению (bigplan 77). После последней главы карточка писала «Вознесение: 12 348 из 100 000 QP» и
 * молчала о том, что делать сейчас, — а сейчас стоял пустой забег с непотраченными QP. Ступени по порядку: сначала
 * потратить очки и поднять станцию, потом перезапуски, и лишь за последним — мегаструктуры: перезапуск их сносит. В
 * счётчике карточки — ступень, а не «7/7» пройденной главы.
 */
const RUNGS = 5;

export interface AscensionAim extends StepAim {
  /** Пройдено ступеней и всего. */
  done: number;
  total: number;
}

const toPrestige = (tab: PrestigeTabId, name: string) => ({ where: `Панель «Престиж», вкладка «${name}»`, target: { to: 'prestige', tab } }) as const;

/** Мегаструктуры забега: есть куда вносить — что отстаёт, строится — ждём, закрыта — какой технологией. */
function megastructureAim(state: GameState, have: number, need: number): StepAim | null {
  const inBuild = { where: 'Панель «Мегаструктуры», вкладка «Стройка»', target: { to: 'megastructures', tab: 'build' } } as const;
  const why = `Нужны все ${need} мегаструктуры в одном забеге, построено ${have}. Каждая ведёт и к своей концовке, а концовка прибавляет к престижу.`;
  const technologiesOf = (id: MegastructureId) => megastructureTechnologies(id, state.research.technologies, state.politics.activePolicies);
  const current = currentMegastructure(state.megastructures, technologiesOf);
  if (current) return { text: `Внесите на «${MEGASTRUCTURES[current].name}»: отстаёт ${laggingShare(state, current)}`, why, ...inBuild };
  const [job] = state.megastructures.constructionQueue;
  if (job) {
    const left = formatRemaining(remainingMs(job, Date.now()));
    return { text: `Дождитесь: «${MEGASTRUCTURES[job.megastructureId].name}» строится, ещё ${left}`, why, ...inBuild };
  }
  const closed = (Object.keys(MEGASTRUCTURES) as MegastructureId[]).find((id) => !state.megastructures.built[id]);
  if (!closed) return null;
  const { requiredTechnology, name } = MEGASTRUCTURES[closed];
  return { ...techAim(state, requiredTechnology, ` для «${name}»`), why, ...inResearch(requiredTechnology) };
}

function ascensionRung(state: GameState): [done: number, aim: StepAim] {
  if (!hasOwnProduction(state)) {
    const shop = prestigeShop(state.prestige, achievedEndingIds(state));
    const count = shop.filter((item) => item.group === 'affordable' && item.cost > 0).length;
    if (count > 0) {
      return [0, {
        text: `Потратьте Quantum Points: ${formatPoints(state.prestige.availableQuantumPoints)} QP, хватает на ${count} ${plural(count, 'улучшение', 'улучшения', 'улучшений')}`,
        why: 'Улучшения действуют с первой минуты забега: покупать их выгоднее сейчас, пока станция пуста.',
        ...toPrestige('upgrades', 'Улучшения'),
      }];
    }
    return [1, productionAim(state, 'Забег начинается с пустой станции. Сначала — своё производство: оно и приносит Quantum Points.')];
  }
  const { prestiges, quantumPoints, megastructures } = ascensionStatus(state);
  if (!prestiges.met) {
    return [2, {
      text: `Перезапустите протокол: престижей ${prestiges.have} из ${prestiges.need}`,
      why: 'Мегаструктуры перезапуск сносит, поэтому сначала — все нужные перезапуски, а стройка — в последнем забеге.',
      ...toPrestige('prestige', 'Перезапуск'),
    }];
  }
  const building = megastructures.met ? null : megastructureAim(state, megastructures.have, megastructures.need);
  if (building) return [3, building];
  if (!quantumPoints.met) {
    return [4, {
      text: `Доведите Quantum Points до ${formatPoints(quantumPoints.need)}: сейчас ${formatPoints(quantumPoints.have)}`,
      why: 'В счёт идут и очки, которые дал бы престиж сейчас: перезапускать ради них не нужно, а срок назван на вкладке «Вознесение».',
      ...toPrestige('ascension', 'Вознесение'),
    }];
  }
  return [RUNGS, { text: 'Всё готово к вознесению', ...toPrestige('ascension', 'Вознесение') }];
}

const rungs = new WeakMap<GameState, AscensionAim>();

export function ascensionAim(state: GameState): AscensionAim {
  let aim = rungs.get(state);
  if (!aim) {
    const [done, rung] = ascensionRung(state);
    rungs.set(state, (aim = { ...rung, done, total: RUNGS }));
  }
  return aim;
}

function ascensionGoal(state: GameState): Pick<ScenarioGoal, 'task' | 'brief' | 'title' | 'why' | 'where' | 'done' | 'total'> {
  const { text, plan = [], why, where, done, total } = ascensionAim(state);
  return {
    task: withFirstStep(text, plan),
    brief: text,
    title: 'История рассказана. Мы — нет',
    // Что открывает круг — performAscension, unlocks: первые три дают новое, дальше растут бонусы.
    why:
      why ??
      (state.ascension.ascensionCount >= 3
        ? 'Вознесение начинает новый круг — с очками вознесения и бонусами сильнее прежних.'
        : 'Вознесение начинает новый круг, и первые три открывают новое: повторяемые исследования, эволюцию зданий, процедурные галактики.'),
    where: where ?? '',
    done,
    total,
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

/**
 * Не было больше суток: карточка цели приходит раскрытой, а ИКАР первой репликой напоминает, на чём остановились
 * (bigplan 77). Раньше неделю спустя игрока встречала обрезанная строка цели и речь о потерях на волне.
 */
export const isLongAway = (state: Pick<GameState, 'offlineMining'>): boolean =>
  (state.offlineMining?.elapsedSeconds ?? 0) >= 24 * 3600;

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

  const step = remaining.find((s) => s.urgent?.(state)) ?? remaining[0];
  if (step) {
    const aim = stepAim(step, state);
    return {
      ...counters,
      kind: 'step',
      stepId: step.id,
      task: stepTask(step, state),
      brief: aim.text,
      title: step.title,
      why: aim.why ?? step.why,
      where: aim.where ?? step.where ?? '',
      section: aim.section ?? step.section,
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
    section: 'prestige',
    buildCategory: undefined,
    button: 'Открыть «Престиж»',
    reward: next && !completedIds.includes(CHAPTER_FINAL_STEP_ID) ? rewardText(final?.reward) : '',
  };
}
