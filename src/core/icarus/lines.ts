/**
 * РЕПЛИКИ ИКАРА (Scens/15-Новый-сценарий.md §§1–3, Scens/16-Сценарий-2.0.md §5).
 *
 * ПОЧЕМУ НЕ СЛАЙДЫ
 * В игре уже было обучение — 11 экранов в constants/tutorial.ts. Их не видел никто:
 * TutorialModal не смонтирован ни в одном компоненте, а поле `step.action` ни к чему не
 * подключено, так что даже смонтированное обучение проматывалось без единого действия
 * (Scens/14, разрывы №2 и №3). Одноразовый онбординг в бесконечной игре и не может
 * работать: к моменту, когда игроку понадобится биржа, слайд про неё он уже забыл.
 *
 * Здесь то же содержание разобрано на реплики, привязанные к МОМЕНТУ, когда механика
 * впервые касается игрока. Пролог — такой же поток реплик, а не модальное окно: игрок
 * читает ИГРАЯ, первая цель активна уже на второй строке.
 *
 * ТРИ КАНАЛА (плотность настраивается игроком, см. IcarusVerbosity):
 *   critical — то, без чего игрок не поймёт, что происходит: пролог, угроза, престиж;
 *   system   — первое знакомство с механикой (бывшие слайды обучения);
 *   flavor   — атмосфера и характер ИКАРа, чистое украшение.
 *
 * ПРАВИЛА, КОТОРЫМ ПОДЧИНЯЕТСЯ КАЖДАЯ РЕПЛИКА
 *   1. Говорит о том, что происходит СЕЙЧАС, и никогда про будущее.
 *   2. Формулирует проблему, а не задание: не «постройте генератор», а «сама энергия не
 *      прибывает, на всю станцию её не хватит». Игрок не спрашивает «что происходит»,
 *      если ему сказали, что случится, если он ничего не сделает.
 *   3. Не объясняет то, что игрок уже сделал сам, — для этого есть `obsolete`.
 *   4. Условие реплики читает только то, что живёт в ЭТОМ забеге. `scenario.completedIds`
 *      престиж не сбрасывает, и реплика «я нашёл способ вернуться», привязанная к шагу
 *      цепочки, звучала бы в первую секунду второго забега.
 */

import type { BuildPanelCategory, GameState, ResourceType } from '../gameTypes';
import type { PanelSectionId } from '../../features/uiStore';
import {
  CHAPTERS,
  chapterPrestigeOf,
  chapterStepsRemaining,
  storyPrestigeOf,
  currentChapter,
  isBuildCategoryOpen,
  isSectionOpen,
  maxEraForPrestige,
} from '../constants/chapters';
import { FIRST_WAVE_WARNING_MS, isSectionOpenInFirstRun } from '../constants/scenario';
import { TECHNOLOGIES } from '../constants/technologies';
import { FIRST_DEAL_AMOUNT, TRADER_WANTS, pickTraderWants } from '../constants/npcTrader';
import { RESOURCE_LABEL } from '../constants/labels';
import { depositLabel } from '../i18n/label';
import { plural } from '../i18n/plural';
import { readyQuestRewards } from '../constants/quests';
import { formatPoints } from '../systems/confirmTexts';
import { BASE_SHIELD_ID, BASE_TURRET_ID, countBaseDefense } from '../systems/baseDefenseStatus';
import { defenseStorageHint, waveVerdict } from '../systems/defenseAdvice';
import { facedWave, nextWave } from '../systems/waveForecast';
import { outOfFuelLine, platformOutOfFuel } from '../systems/platformFuel';
import { ECOLOGY_ALARM, ecologyAlarmLine } from '../systems/ecologyAdvice';
import { STOCK_FULL_RATIO, fullStorages } from '../systems/storageAlarm';
import { formatMultiplier } from '../math/format';
import { BUILDING_DEPOSIT_REQUIREMENT, depositLeft, depositRatio } from '../systems/deposits';
import { resourceLabel } from '../i18n/label';
import { roughTime } from '../i18n/roughTime';
import { isDemonMastered } from '../systems/demonMastery';
import { isLongAway, scenarioGoal } from '../systems/scenarioGoal';
import { defenseStarves, starvedDefenseLine } from '../systems/waveAdvice';

export type IcarusChannel = 'critical' | 'system' | 'flavor';

export interface IcarusLine {
  id: string;
  text: string;
  channel: IcarusChannel;
  /**
   * Порядок в прологе. Задан только у прологовых реплик: они идут строго друг за другом
   * и не зависят от состояния игры.
   */
  order?: number;
  /**
   * Если задан — реплика повторяемая, но не чаще этого интервала. Без него реплика
   * звучит один раз за забег.
   */
  cooldownSec?: number;
  /**
   * Текст, зависящий от состояния. Если задан — побеждает `text`.
   * `fresh` — предметы, о которых реплика ещё не говорила (см. `subjects`).
   */
  dynamicText?: (state: GameState, fresh?: readonly string[]) => string;
  /**
   * О чём именно реплика: о каждом предмете она говорит один раз (bigplan 73). «Жила на исходе» звучала
   * пять раз подряд об одной и той же клетке, а о соседней могла промолчать: таймер у них был общий.
   */
  subjects?: (state: GameState) => string[];
  /** Предметы реплики — клетки базы: у неё появляется «Показать ▸» (bigplan 77). */
  subjectsAreTiles?: true;
  /** Условие: пора ли это говорить. */
  when: (state: GameState) => boolean;
  /**
   * Условие «объяснять уже нечего»: реплика молча помечается сказанной и не звучит
   * никогда. Так ИКАР не рассказывает про синергию тому, кто сам построил связку.
   */
  obsolete?: (state: GameState) => boolean;
  /**
   * Состояние сменилось — сказанное можно повторить. Без него повторами правит один таймер: склад стоял
   * полным весь вечер, и ИКАР сорок раз говорил об этом одними словами (bigplan 71).
   */
  rearm?: (state: GameState) => boolean;
  /**
   * Совет исполнен или беда ушла: кнопка при реплике больше никуда не зовёт, а строка над картой её не держит.
   * Без условия реплика остаётся в силе, пока не устареет (`obsolete`).
   */
  settled?: (state: GameState) => boolean;
  /**
   * Беда, о которой реплика, ещё не ушла. Пока это так, строка ИКАРа над картой держит её целиком: при нуле
   * энергии он говорил ровно то, что нужно, а видно было «Накопитель пуст. Здани…» (bigplan 73).
   */
  alarm?: (state: GameState) => boolean;
  /**
   * Новость о том, что только что случилось: открылся раздел, отбита волна. Ждёт короткую паузу, а не
   * ту, что между объяснениями (icarus.ts).
   */
  news?: true;
}

/** Сколько клеток занято зданиями. */
function placedBuildings(state: GameState): number {
  return Object.keys(state.grid.tiles).length;
}

/** Порог «жила на исходе»: доля остатка, при которой ИКАР предупреждает (Scens/19, этап 2.4). */
export const DEPOSIT_LOW_RATIO = 0.15;

/** Клетки с добытчиком, у которых жила выработана ниже порога, но ещё не кончилась. */
function lowDeposits(state: GameState): string[] {
  const reserves = state.grid.depositReserves;
  if (!reserves) return [];
  return Object.entries(state.grid.tiles ?? {}).filter(([key, buildingId]) => {
    if (!buildingId || !BUILDING_DEPOSIT_REQUIREMENT[buildingId]) return false;
    return depositLeft(reserves, key) > 0 && depositRatio(reserves, key) < DEPOSIT_LOW_RATIO;
  }).map(([key]) => key);
}

/** Сколько клеток назвать в одной реплике: остальные — числом. */
const NAMED_DEPOSITS = 3;

/** Доля заполнения накопителя энергии, 0..1. `max = 0` считаем пустым баком. */
function energyFraction(state: GameState): number {
  const energy = state.resources.energy;
  if (!energy || energy.max.lte(0)) return 0;
  return energy.amount.div(energy.max).toNumber();
}

/** Энергия на базе убывает или стоит: только тогда «сам он не наполнится» — правда. */
function energyNotGrowing(state: GameState): boolean {
  return state.resources.energy?.production.lte(0) ?? true;
}

/**
 * Открыто ли место, куда зовёт реплика (аудит 12.2026, п. 196).
 *
 * В первом забеге разделы и вкладки каталога приходят шагами, и совет «очки тратятся в
 * „Исследованиях“» на второй минуте вёл в закрытый раздел: клик молча открывал общее меню.
 * Реплика, у которой условие уже выполнено, просто дождётся своего раздела. Состояние без
 * `scenario` (тесты реплик собирают его по кусочкам) считаем открытым.
 */
const placeOpen = {
  section: (state: GameState, section: PanelSectionId): boolean =>
    !state.scenario || isSectionOpen(section, chapterPrestigeOf(state), state.scenario),
  category: (state: GameState, category: BuildPanelCategory): boolean =>
    !state.scenario || isBuildCategoryOpen(category, chapterPrestigeOf(state), state.scenario),
};

/** Здания стоят на пустом накопителе, и сам он не наполнится. */
function energyStarving(state: GameState): boolean {
  return placedBuildings(state) > 0 && energyFraction(state) < 0.05 && energyNotGrowing(state);
}

/** Прочность базы ниже семи десятых. */
function hullLow(state: GameState): boolean {
  return state.combat.baseHp.lt(state.combat.baseMaxHp.mul(0.7));
}

/** Первые волны ещё впереди, а обороны нет. */
function firstWaveUndefended(state: GameState): boolean {
  return state.stats.attacksDefended === 0 && state.combat.nextWaveAt > 0 && !defensePlaced(state);
}

/** На базе есть своя электростанция. */
function hasPowerStation(state: GameState): boolean {
  const placed = new Set(Object.values(state.grid.tiles));
  return (state.buildings ?? []).some((b) => placed.has(b.id) && !!b.production?.energy);
}

/** Турель или щит уже поставлены — пусть даже ещё строятся. */
function defensePlaced(state: GameState): boolean {
  return Object.values(state.grid.tiles).some((id) => id === BASE_TURRET_ID || id === BASE_SHIELD_ID);
}

/** Совет «нужна оборона» плюс то, без чего её не купить: места в накопителе (bigplan 71). */
function withStorageHint(state: GameState, text: string): string {
  // Тесты реплик собирают состояние по кусочкам — без каталога советовать нечего.
  const hint = state.buildings && state.politics ? defenseStorageHint(state) : null;
  return hint ? `${text} ${hint}` : text;
}

/** Оборона стоит, но энергии ей не хватит: совет «ещё турель» тут только навредит (bigplan 77). */
function defenseUnpowered(state: GameState): boolean {
  return !!state.buildings && !!state.megastructures && defenseWorking(state) && defenseStarves(state);
}

/** Сколько складов назвать поимённо: остальные — числом. */
const NAMED_STORAGES = 3;

/** «Руда, Лёд, Углерод и ещё 2» — полные склады того, что база производит сама (bigplan 77). */
function fullStorageNames(state: GameState): string {
  const full = producedFull(state);
  const rest = full.length - NAMED_STORAGES;
  return `${full.slice(0, NAMED_STORAGES).map((res) => resourceLabel(res)).join(', ')}${rest > 0 ? ` и ещё ${rest}` : ''}`;
}

/** Как освободить склад. Рынок приходит со второй главой: до неё «продайте лишнее» — совет в пустоту. */
const roomAdvice = (state: GameState): string =>
  placeOpen.section(state, 'market') ? 'Продайте лишнее или добавьте места.' : 'Нужен ещё один склад.';

/** Турель или щит стоят и работают. */
function defenseWorking(state: GameState): boolean {
  return countBaseDefense(state.grid.tiles, state.grid.tileDisabled, state.grid.tileJobs).some(
    (entry) => entry.count > 0,
  );
}

/**
 * Склад полон у ресурса, который база сама производит.
 *
 * Прежнее условие требовало «полон И прирост больше нуля», а прирост полного склада по
 * определению ноль, — реплика не звучала никогда. Энергия не в счёт: про неё есть «Архивариус».
 */
function producedFull(state: GameState, fullShare = STOCK_FULL_RATIO): ResourceType[] {
  const placed = new Set(Object.values(state.grid.tiles));
  const made = new Set(
    (state.buildings ?? []).filter((b) => placed.has(b.id)).flatMap((b) => Object.keys(b.production ?? {}) as ResourceType[]),
  );
  return [...made].filter((res) => {
    if (res === 'energy') return false;
    const stock = state.resources[res];
    return !!stock && stock.max.gt(0) && stock.amount.gte(stock.max.mul(fullShare));
  });
}
const producedStorageFull = (state: GameState, fullShare?: number): boolean => producedFull(state, fullShare).length > 0;

/** Доля экологии; без данных — чисто: реплика не должна звучать наугад. */
const ecologyShare = (state: GameState): number => state.pollution?.efficiencyMultiplier ?? 1;

/** Полон хоть один склад, свой или нет. Накопитель не в счёт: при запасе хода он полон всегда. */
function anyStorageFull(state: GameState): boolean {
  return fullStorages(state.resources).length > 0;
}

/** Все технологии, видимые в этой главе, уже исследованы. */
function archiveExhausted(state: GameState): boolean {
  const cap = maxEraForPrestige(state.prestige.prestigeCount);
  const visible = Object.values(TECHNOLOGIES).filter((tech) => tech.era <= cap);
  return visible.length > 0 && visible.every((tech) => state.research.technologies[tech.id]);
}

/**
 * Реплики «раздел открылся» первого забега (Scens/19, этап 1.4).
 *
 * Условие — то же, по которому раздел появляется в меню (isSectionOpenInFirstRun): реплика
 * звучит в тот же тик, что и кнопка, и не может разойтись с ней. `scenario` читается
 * осторожно: тесты реплик собирают состояние по кусочкам.
 */
function sectionOpenedLines(): IcarusLine[] {
  // Глава — по уликам (chapterPrestigeOf), как у самого замка isSectionOpen: ветеран на нулевом
  // престиже с открытыми галактиками замка не видит — и реплик про «открыл раздел» слышать не должен.
  const firstRun = (state: GameState) =>
    !!state.prestige && chapterPrestigeOf(state) === 0 && state.scenario?.unlockedAll !== true;
  const opened = (state: GameState, section: Parameters<typeof isSectionOpenInFirstRun>[0]) =>
    firstRun(state) && isSectionOpenInFirstRun(section, state.scenario?.completedIds ?? [], state.scenario?.waveNear);
  const veteran = (state: GameState) => !firstRun(state);

  const line = (
    id: string,
    section: Parameters<typeof isSectionOpenInFirstRun>[0],
    text: string,
  ): IcarusLine => ({
    id,
    channel: 'system',
    text,
    news: true,
    when: (state) => opened(state, section),
    obsolete: veteran,
  });

  return [
    line('section_chains', 'chains', 'Открыл «Цепочки». Там видно, какое звено держит станцию: чинить надо его, а не строить ещё.'),
    line('section_research', 'research', 'Открыл «Исследования» и «Поручения». Технологии изучают за очки исследований; поручения — второй их источник.'),
    line('section_plans', 'plans', 'Открыл «Планы». Записывайте, что строить: список переживает перезапуск, в отличие от станции.'),
    line('section_demons', 'demons', 'Открыл «Ядро ИКАРа». Там вкладка «Автоматика»: мои подпрограммы берут плату энергией, пока включены, — и делают за вас рутину.'),
    line('section_combat', 'combat', 'Открыл «Бой». Там расписание волн и состояние корпуса. Обороне нужна энергия во время боя — считайте её заранее.'),
    // «Журнал» здесь не назван намеренно: в меню он с первой минуты (bigplan 77).
    line('section_analytics', 'analytics', 'Открыл остальное: «Аналитика», «Экспедиция», «Карта дня», «Ежедневные награды», «Достижения». Станция уже большая — этим её и держат.'),
    line('section_prestige', 'prestige', 'Открыл «Престиж». Это и есть перезапуск протокола. Читайте, что останется, а что уйдёт, прежде чем нажать: это расчёт, а не кнопка.'),
  ];
}

/**
 * Ответ ИКАРа на «Кто здесь? Покажись!» — меняется с каждым престижем.
 *
 * Это самая дешёвая и самая сильная часть репризы: пролог повторяется слово в слово,
 * и разница ровно в одной строке. Она одна сообщает игроку, что он вернулся, а ИКАР
 * помнит (Scens/15, §6).
 */
export const PROLOGUE_ANSWERS: readonly string[] = [
  'Запрос не реализуем. Добро пожаловать, странник.',
  'Мы уже знакомы.',
  'Вы снова спросили. Вы всегда спрашиваете.',
  'Я здесь. Как и в прошлый раз.',
  '…',
  'Опять.',
  'Я здесь. Я всегда здесь. Это вы каждый раз приходите заново.',
];

/** Ответ для указанного числа престижей. Дальше последнего — последний. */
export function prologueAnswer(prestigeCount: number): string {
  const index = Math.min(Math.max(prestigeCount, 0), PROLOGUE_ANSWERS.length - 1);
  return PROLOGUE_ANSWERS[index];
}

/**
 * ПРОЛОГ.
 *
 * Восемь реплик, последняя — уже цель. Реплика про «покажись» держит всю конструкцию:
 * «Запрос не реализуем» одной строкой сообщает, что у ИКАРа нет тела и он внутри игрока,
 * без единого слова экспозиции.
 *
 * Текст сканирования — КОНСТАНТА, а не генерация, и это не лень: он повторяется
 * побайтово при каждом престиже, и внимательный игрок замечает это сам (Scens/15, §8).
 */
export const SCAN_REPORT = 'Признаки сотрясения, лёгкие ушибы. Жизненные показатели в норме.';

export const PROLOGUE_LINES: readonly IcarusLine[] = [
  { id: 'prologue_1', order: 1, channel: 'critical', when: () => true,
    text: '— Что произошло… где я?' },
  { id: 'prologue_2', order: 2, channel: 'critical', when: () => true,
    text: 'Запуск аварийных протоколов.' },
  { id: 'prologue_3', order: 3, channel: 'critical', when: () => true,
    text: '— Кто здесь? Покажись!' },
  /*
   * Ответ на «Покажись!» — единственная строка пролога, которая меняется. Пролог
   * повторяется после каждого престижа слово в слово, и разница ровно здесь: на втором
   * забеге это уже «Мы уже знакомы». Одна строка сообщает игроку и цикл, и то, что
   * ИКАР помнит (Scens/15, §6).
   */
  { id: 'prologue_4', order: 4, channel: 'critical', when: () => true,
    text: PROLOGUE_ANSWERS[0],
    dynamicText: (state) => prologueAnswer(state.prestige.prestigeCount) },
  { id: 'prologue_5', order: 5, channel: 'critical', when: () => true,
    text: 'Я ваш личный помощник. Обозначение — ИКАР. Мы летели к Иггдрасилю с целью… записи повреждены.' },
  { id: 'prologue_6', order: 6, channel: 'critical', when: () => true,
    text: 'Сбой. Коррекция: цель не достигнута. Мы упали раньше. Идёт калибровка.' },
  { id: 'prologue_7', order: 7, channel: 'critical', when: () => true,
    text: `Состояние системы критическое. Сканирую показатели жизни носителя. ${SCAN_REPORT} Оценка завершена.` },
  { id: 'prologue_8', order: 8, channel: 'critical', when: () => true,
    // «На четыре минуты» было неправдой: пока зданий нет, запас стоит, а тратят его постройки (bigplan 77).
    text: 'Для выживания необходимо развитие станции. Энергии — на пару построек, и сама она не прибывает.',
    settled: hasPowerStation },
];

/**
 * РЕПЛИКИ ПО ТРИГГЕРУ.
 *
 * Порядок в массиве — это приоритет при равном канале: если условий сработало несколько,
 * звучит первая по списку. Поэтому угрозы стоят выше объяснений.
 */
export const ICARUS_LINES: readonly IcarusLine[] = [
  {
    /*
     * Через неделю первой репликой была речь о потерях на волне, а «что я здесь делал» игрок вспоминал сам
     * (bigplan 77). Первой стоит намеренно: остальное подождёт, пока он осмотрится.
     */
    id: 'welcome_back',
    channel: 'critical',
    cooldownSec: 12 * 3600,
    text: 'С возвращением. Станция работала без вас. На чём остановились — в карточке цели.',
    dynamicText: (state) => {
      const goal = scenarioGoal(state);
      const place =
        goal.kind === 'restart'
          ? `Глава ${goal.chapter} пройдена: дальше — перезапуск.`
          : `Мы в главе ${goal.chapter}. Остановились на цели: ${goal.brief.replace(/[.!?…]$/, '')}.`;
      const full = producedStorageFull(state) ? ` Склады полны: ${fullStorageNames(state)}. ${roomAdvice(state)}` : '';
      return `С возвращением. Вас не было ${roughTime(state.offlineMining?.elapsedSeconds ?? 0)}. ${place}${full}`;
    },
    when: (state) => isLongAway(state) && placedBuildings(state) > 0,
  },
  // ── Критическое: то, что происходит с игроком прямо сейчас ────────────────
  {
    id: 'energy_starving',
    channel: 'critical',
    cooldownSec: 900,
    // Не «всё встанет»: при нуле здания работают на долю выработки, и именно поэтому
    // накопитель сам не наполнится (Scens/18, §1). Выход — выработка, и генератор ставится при нуле.
    // И не «накопитель пуст»: реплика звучит с пяти процентов, когда сеть ещё даёт всё нужное, а висит
    // и после нуля. Слова обязаны быть верны в обоих случаях (bigplan 77).
    text: 'Энергия на исходе и сама не прибудет, а без неё здания работают слабее. Поставьте генератор — его ставят и при нуле энергии.',
    // Пустой, но наполняющийся накопитель — норма после дорогой постройки, а не беда.
    when: energyStarving,
    alarm: energyStarving,
    settled: (state) => energyFraction(state) >= 0.05 || !energyNotGrowing(state),
  },
  {
    id: 'base_under_fire',
    channel: 'critical',
    /*
     * Волны идут каждые две минуты, и слабая база слышала это на каждой (bigplan 73). Теперь — раз за беду:
     * снова только после того, как корпус починился, и не чаще раза в четверть часа. О каждой опасной
     * волне говорит плашка поверх карты.
     */
    cooldownSec: 900,
    rearm: (state) => !hullLow(state),
    alarm: hullLow,
    settled: (state) => !hullLow(state),
    text: 'По станции работают. Корпус теряет прочность: между ним и врагами сейчас ничего нет.',
    // С работающей турелью «ничего нет» — неправда, а совет другой: её одной мало.
    dynamicText: (state) => {
      if (!defenseWorking(state)) return 'По станции работают. Корпус теряет прочность: между ним и врагами сейчас ничего нет.';
      if (defenseUnpowered(state)) return `По станции работают. Корпус теряет прочность. ${starvedDefenseLine(state)}`;
      return withStorageHint(state, 'По станции работают. Корпус теряет прочность: обороны не хватает. Нужна ещё турель или щит.');
    },
    when: (state) =>
      // «Падает» — это потеря в нынешней волне, а не след прошлой.
      state.combat.enemies.length > 0 &&
      (state.combat.wave?.hullLost ?? 0) > 0 &&
      hullLow(state),
  },
  {
    /*
     * За три минуты, а не за тридцать секунд (Scens/19, этап 2.1): турель — это 12 стали, а
     * сталь — плавильня, руда и углерод; за полминуты этого не собрать, за три — можно, если
     * плавильня уже есть. Реплика первой волны ниже остаётся: она про «уже поздно».
     */
    id: 'wave_in_three_minutes',
    channel: 'critical',
    text: 'Три минуты до сигнатур. Турели нужны 12 стали и энергия — если плавильня уже работает, успеваете.',
    when: (state) =>
      state.stats.attacksDefended === 0 &&
      state.combat.waveEndsAt === 0 &&
      state.combat.nextWaveAt > 0 &&
      state.combat.nextWaveAt - Date.now() < FIRST_WAVE_WARNING_MS &&
      placeOpen.category(state, 'defense'),
    obsolete: defensePlaced,
    settled: (state) => !firstWaveUndefended(state),
    alarm: firstWaveUndefended,
  },
  {
    /*
     * Жила на исходе (Scens/19, этап 2.4): выработанная жила — разрушенный добытчик
     * (deposits.ts, bigplan 38), и узнать об этом постфактум значит потерять здание молча.
     * Говорим при 15 % остатка, о каждой клетке один раз: искать одну тощую жилу среди сорока
     * добытчиков игроку было нечем (bigplan 73). Пауза собирает соседние в одну реплику. Клетку
     * показывает кнопка: координат в игре не видно, и «клетка (3, 17)» никуда не вела (bigplan 77).
     */
    id: 'deposit_running_low',
    channel: 'critical',
    cooldownSec: 600,
    subjects: lowDeposits,
    subjectsAreTiles: true,
    text: 'Жила под добытчиком почти выработана. Когда она кончится, здание разрушится — ставьте следующее на свежую жилу заранее.',
    dynamicText: (state, fresh = lowDeposits(state)) => {
      const cells = fresh.slice(0, NAMED_DEPOSITS).map((key) => {
        const type = state.grid.deposits?.[key];
        const pct = Math.max(1, Math.round(depositRatio(state.grid.depositReserves, key) * 100));
        // depositLabel, а не сырой id в запасном варианте (CLAUDE.md, «Подписи»).
        return `${type ? depositLabel(type) : 'жила'} — ${pct} %`;
      });
      const rest = fresh.length - cells.length;
      const list = `${cells.join('; ')}${rest > 0 ? `; и ещё ${rest}` : ''}`;
      return fresh.length === 1
        ? `Жила на исходе: ${list}. Когда она кончится, здание разрушится — ставьте следующее на свежую жилу заранее.`
        : `Жилы на исходе: ${list}. Когда они кончатся, здания разрушатся — ставьте следующие на свежие жилы заранее.`;
    },
    when: (state) => lowDeposits(state).length > 0,
  },
  {
    id: 'first_wave_incoming',
    channel: 'critical',
    text: 'Сигнатуры на подходе. Прочность корпуса — 100, и между ним и врагами ничего нет.',
    when: (state) =>
      state.stats.attacksDefended === 0 &&
      state.combat.nextWaveAt > 0 &&
      // За 30 секунд (Scens/17, §4.1): за 15 новичок не успевал даже найти турель в каталоге.
      state.combat.nextWaveAt - Date.now() < 30_000,
    // Турель или щит уже поставлены — предупреждать не о чем, даже если они ещё строятся: с ними
    // реплика «между ними и корпусом ничего» была бы неправдой.
    obsolete: defensePlaced,
    settled: (state) => !firstWaveUndefended(state),
    alarm: firstWaveUndefended,
  },
  {
    /*
     * Оборона есть, а энергии ей не хватит (bigplan 77). ИКАР и тут советовал «больше турелей и щитов»: игрок
     * ставил их, и накопитель пустел ещё раньше. Отдельная реплика, а не приписка к следующей: ведёт она к энергии.
     */
    id: 'wave_unpowered',
    channel: 'critical',
    cooldownSec: 1800,
    text: 'Обороне не хватит энергии на следующую волну. Сначала энергия, новые турели и щиты — потом.',
    dynamicText: (state) => `Следующая волна — и оборона её не удержит. ${starvedDefenseLine(state)}`,
    when: (state) => {
      const left = state.combat.nextWaveAt - Date.now();
      return (
        left > 0 && left < 90_000 && state.combat.baseHp.gt(0) && defenseUnpowered(state) &&
        placeOpen.section(state, 'power') && nextWave(state)?.verdict === 'breaks'
      );
    },
    rearm: (state) => !defenseUnpowered(state),
    settled: (state) => !defenseUnpowered(state),
    alarm: (state) => defenseUnpowered(state) && nextWave(state)?.verdict === 'breaks',
  },
  {
    /*
     * Волны растут, пока их отбивают чисто (waveThreat.ts, bigplan 72), и исправная оборона однажды
     * становится мала. Говорим до волны, а не после пробоины, и только когда корпус уйдёт наполовину:
     * рядом с пределом обороны одного прорвавшегося ждут всегда, и напоминать о нём — шум.
     */
    id: 'wave_outmatched',
    channel: 'critical',
    cooldownSec: 1800,
    text: 'Следующая волна сильнее нашей обороны.',
    dynamicText: (state) => {
      const next = nextWave(state);
      return next
        ? withStorageHint(state, `Следующая волна — ${formatMultiplier(next.power)}. ${waveVerdict(next)}`)
        : 'Следующая волна сильнее нашей обороны.';
    },
    when: (state) => {
      const left = state.combat.nextWaveAt - Date.now();
      return (
        left > 0 && left < 90_000 && state.combat.baseHp.gt(0) && defenseWorking(state) &&
        placeOpen.section(state, 'combat') && !defenseUnpowered(state) && nextWave(state)?.verdict === 'breaks'
      );
    },
    // Пока идёт бой, речь о нём, а не о следующей волне: рядом с «Атака · держим» реплика спорила с шапкой (bigplan 77).
    rearm: (state) => facedWave(state, Date.now())?.verdict === 'holds',
    settled: (state) => facedWave(state, Date.now())?.verdict !== 'breaks',
    alarm: (state) => facedWave(state, Date.now())?.verdict === 'breaks',
  },
  /*
   * Сцена первого престижа — ДО кнопки, а не после (Scens/15, §6). Условие — размер
   * базы в этом забеге, а не шаг цепочки: шаги престиж не сбрасывает, и реплика про
   * «способ вернуться» звучала бы в первую секунду следующего забега.
   */
  {
    id: 'prestige_offer',
    channel: 'critical',
    text: 'Я нашёл способ. Расчёт устойчив. Уточнение: способ переносит меня — меня и ничего больше. Станция останется здесь. Всё, что вы построили, останется здесь. Решение за вами.',
    when: (state) => placedBuildings(state) >= 30 && placeOpen.section(state, 'prestige'),
  },
  {
    id: 'archive_exhausted',
    channel: 'critical',
    text: 'На этом архив обрывается: дальше технологии не читаются. Я проверил дважды. Они прочитаются после перезапуска протокола — и только после него.',
    when: archiveExhausted,
  },

  {
    /*
     * КОНЕЦ ГЛАВЫ (Scens/19, этап 4.3). Шаги главы пройдены — престиж открыт, и это событие,
     * а не тост «цель выполнена». Главное, что здесь сказано: улетать не обязательно, станция
     * остаётся. Кто знает, что его не выгоняют, легче уходит сам. Один раз за забег.
     */
    id: 'chapter_cleared',
    channel: 'system',
    news: true,
    text: 'Глава пройдена. Перезапуск протокола открыт: я перенесусь, станция останется здесь. Спешить некуда — но следующий цикл поднимется быстрее.',
    dynamicText: (state) =>
      currentChapter(storyPrestigeOf(state)).number === 1
        ? 'Этот мир отдал всё, что мог. Протокол не держится за планеты — он растёт сквозь них. Перезапуск открыт: с собой вы берёте память, квантовые узлы и то, чему научились; станция останется здесь. Улетать не обязательно — но следующий цикл поднимется быстрее.'
        : 'Глава пройдена. Перезапуск протокола открыт: я перенесусь, станция останется здесь. Спешить некуда — но следующий цикл поднимется быстрее.',
    when: (state) => {
      if (!state.prestige || !state.scenario) return false;
      const chapter = storyPrestigeOf(state);
      const steps = state.scenario.completedIds ?? [];
      // «Пройдена» — когда шаги ЭТОЙ главы закрыты и хотя бы один из них есть: у главы без
      // шагов финала нет, и говорить не о чем.
      return chapterStepsRemaining(chapter, steps).length === 0 && chapterStepsRemaining(chapter, []).length > 0;
    },
  },

  // ── Раздел открылся: первый забег, разделы приходят шагами (Scens/19, этап 1.4) ──
  //
  // Не тост «открыт раздел X», а ИКАР, который говорит, зачем он: это единственный момент,
  // когда объяснение читают. Звучит один раз за забег (без кулдауна); ветерану (престиж > 0)
  // и тому, кто нажал «Открыть всё», гасится молча — разделы у него и так открыты все.
  ...sectionOpenedLines(),

  // ── Системы: бывшие слайды обучения, привязанные к моменту ─────────────────
  {
    id: 'energy_balance',
    channel: 'system',
    // «Светофор» с жёлтым расходился с шапкой: там число либо копится, либо тает (bigplan 77).
    text: 'Энергия в шапке: зелёное число — она копится, красное — тает. Выпуск упадёт, когда накопитель опустеет.',
    when: (state) => placedBuildings(state) >= 2,
  },
  {
    id: 'proximity_rules',
    channel: 'system',
    // Подсветки «зелёное — бонус, красное — штраф» на карте нет: зелёным отмечена энергосеть.
    text: 'Размещение имеет значение: соседи поднимают выпуск друг друга или снижают его. Выберите клетку — в «Строительстве» рядом со зданием виден его процент именно для неё.',
    when: (state) => placedBuildings(state) >= 3,
  },
  {
    /*
     * Большая часть денег первой главы лежит в «Поручениях», а напоминал о них только значок с числом
     * в меню (bigplan 71). Две награды, а не одна: кто забирает сразу, тому напоминать не о чем.
     */
    id: 'quests_ready',
    channel: 'system',
    cooldownSec: 600,
    text: 'Вы сделали больше, чем забрали. Награды лежат в «Поручениях» — без кнопки «Забрать» они там и останутся.',
    dynamicText: (state) => {
      const { count, credits } = readyQuestRewards(state.quests.activeQuests);
      const sum = credits > 0 ? `, вместе ${formatPoints(credits)} ₡` : '';
      return `Вы сделали больше, чем забрали. В «Поручениях» ${plural(count, 'лежит', 'лежат', 'лежат')} ${count} ${plural(count, 'награда', 'награды', 'наград')}${sum} — без кнопки «Забрать» они там и останутся.`;
    },
    when: (state) =>
      !!state.quests && readyQuestRewards(state.quests.activeQuests).count >= 2 && placeOpen.section(state, 'quests'),
    // Забрал — звать больше не за чем: реплика стояла над картой ещё восемь минут (bigplan 77).
    settled: (state) => readyQuestRewards(state.quests.activeQuests).count === 0,
  },
  {
    id: 'research_points',
    channel: 'system',
    text: 'Появились очки исследований. Они тратятся в панели «Исследования» и открывают то, чего у станции пока нет.',
    when: (state) => state.currency.researchPoints.gt(0) && placeOpen.section(state, 'research'),
    obsolete: (state) => Object.values(state.research.technologies).filter(Boolean).length > 1,
  },
  {
    id: 'first_wave_repelled',
    channel: 'system',
    news: true,
    // Интервал волн — 120 с (Scens/18, §9): «через минуту» было правдой до этой правки. «Сильнее» — тоже
    // правда: первые волны забега неполные, а дальше каждая чистая победа поднимает угрозу (bigplan 72).
    text: 'Отбились. Корпус цел. Следующая через две минуты, и она будет сильнее.',
    dynamicText: (state) => {
      const { baseHp, baseMaxHp } = state.combat;
      // «Осталось 0 %» — это не «задет»: база на нуле работает вполсилы и чинится сама (bigplan 71).
      if (baseHp.lt(baseMaxHp.mul(0.01))) {
        return 'Они ушли. Корпус разбит, выпуск упал. Он чинится сам, но следующая волна через две минуты, и обороны нужно больше.';
      }
      return baseHp.gte(baseMaxHp)
        ? 'Отбились. Корпус цел. Следующая через две минуты, и она будет сильнее.'
        : withStorageHint(
            state,
            `Отбились, но корпус задет: осталось ${Math.floor(baseHp.div(baseMaxHp).mul(100).toNumber())} %. Они ходят по расписанию — следующая через две минуты, и обороны нужно больше.`,
          );
    },
    when: (state) => state.stats.attacksDefended === 1,
  },
  {
    // Десять чистых побед: рост уже виден на глаз, а у обороны ещё есть запас.
    id: 'threat_grows',
    channel: 'system',
    text: 'Они считают потери. После каждой чистой победы следующая волна сильнее, после пробоины — слабее. Какую волну база выдержит, видно в разделе «Бой».',
    when: (state) => state.combat.threat >= 10 && placeOpen.section(state, 'combat'),
  },
  {
    id: 'deposit_finite',
    channel: 'system',
    text: 'Уточнение: жила конечна. Шахта десятого уровня выработает её в десять раз быстрее — это плата за скорость.',
    when: (state) => placedBuildings(state) >= 6,
  },
  {
    id: 'storage_caps',
    channel: 'system',
    text: 'Склады полны, и здания, которые их наполняли, стоят. Нужно место.',
    // Полных было пять, реплика пришла дважды и не назвала ни одного (bigplan 77).
    dynamicText: (state) => {
      const where = producedFull(state).length === 1 ? 'Полон склад' : 'Полны склады';
      return `${where}: ${fullStorageNames(state)}. Выпуск этого стоит. ${roomAdvice(state)}`;
    },
    cooldownSec: 600,
    when: (state) => producedStorageFull(state) && placeOpen.category(state, 'storage'),
    // Склад у потолка дышит на проценты — это не новость; новость — когда его разгрузили и он набрался снова.
    rearm: (state) => !producedStorageFull(state, 0.9),
    settled: (state) => !producedStorageFull(state, 0.9),
  },
  {
    /*
     * Станции на платформе встают без топлива (bigplan 73), и вместе с ними замолкают турели, а игрок в
     * это время смотрит на базу. Критическая: не узнав о ней сейчас, он узнает о погибшей платформе.
     */
    id: 'platform_out_of_fuel',
    channel: 'critical',
    cooldownSec: 600,
    text: 'На платформе кончилось топливо: станции встали, и турели замолчат вместе с ними. Привезите топливо караваном.',
    dynamicText: (state) => outOfFuelLine(state.galaxies.platforms) ?? 'Топливо на платформы доставлено.',
    when: (state) => platformOutOfFuel(state.galaxies?.platforms ?? []) !== null && placeOpen.section(state, 'logistics'),
    rearm: (state) => platformOutOfFuel(state.galaxies?.platforms ?? []) === null,
    alarm: (state) => platformOutOfFuel(state.galaxies?.platforms ?? []) !== null,
    settled: (state) => platformOutOfFuel(state.galaxies?.platforms ?? []) === null,
  },
  {
    /*
     * Мегаструктуры умножают и отходы: экология падала с 82 % до 10 %, выпуск становился меньше, чем до
     * стройки, а станция молчала (bigplan 73).
     */
    id: 'ecology_low',
    channel: 'system',
    cooldownSec: 1800,
    text: 'Экология ниже половины, и выпуск ресурсов срезан до той же доли: его душат накопленные отходы. Чем их убрать, написано в «Энергии и экологии».',
    dynamicText: ecologyAlarmLine,
    when: (state) => ecologyShare(state) < ECOLOGY_ALARM && placeOpen.section(state, 'power'),
    // Экология качается вокруг порога, пока «Санитар» то оплачен, то нет: это не новость.
    rearm: (state) => ecologyShare(state) > ECOLOGY_ALARM + 0.15,
    settled: (state) => ecologyShare(state) >= ECOLOGY_ALARM,
  },

  /*
   * Архивариус (Scens/18, §2, §9): в первой главе очки исследований кончаются на шагах и
   * поручениях, а подпрограмма, которая превращает теряемый излишек энергии в очки, стояла в
   * списке без единого слова о том, зачем она. Реплика звучит ровно тогда, когда излишек
   * действительно пропадает: накопитель полон.
   */
  {
    id: 'archivist_hint',
    channel: 'system',
    text: 'Накопитель энергии полон — излишек уходит в никуда. Подпрограмма «Архивариус» перегоняет его в очки исследований: триста единиц энергии за очко. Ядро ИКАРа, вкладка «Автоматика».',
    when: (state) =>
      placedBuildings(state) >= 6 && energyFraction(state) >= 0.95 && placeOpen.section(state, 'demons') &&
      // Закрытую подпрограмму советовать рано: по кнопке игрок видел замок (bigplan 77).
      isDemonMastered('archivist', state.stats),
    obsolete: (state) => Boolean(state.demons?.active?.archivist),
  },

  /*
   * ── Торговец: подсказка к сцене (Scens/16, §1.6) ───────────────────────────
   *
   * Сцена знакомства требует запаса того, что торговец берёт (первый из
   * TRADER_WANTS_CANDIDATES, которого хватает на сделку). База уже большая, а запаса
   * нет — значит, игрок всё тратит, и ему стоит сказать, что сигнал ждёт.
   */
  {
    id: 'trader_signal_waiting',
    channel: 'system',
    text: `На открытой частоте повторяется сигнал: кому-то поблизости срочно нужны материалы — ${RESOURCE_LABEL[TRADER_WANTS].toLowerCase()}, около ${FIRST_DEAL_AMOUNT} единиц. Столько у нас пока нет.`,
    when: (state) =>
      !state.npcTrader?.met &&
      placedBuildings(state) >= 8 &&
      pickTraderWants((resource) => state.resources[resource]?.amount.toNumber() ?? 0) === null,
    obsolete: (state) => state.npcTrader?.met === true,
  },

  /*
   * ── Системы, приходящие с главами ─────────────────────────────────────────
   *
   * Остаток слайдов обучения: рынок, политики, галактики, флот, культура. Каждый
   * привязан к моменту, когда игрок этой системой ПОЛЬЗУЕТСЯ, а не к моменту, когда
   * она стала доступна: слайд «а ещё у нас есть флот» и был тем, что забывалось.
   */
  {
    id: 'market_prices',
    channel: 'system',
    text: 'Излишек лучше продать, чем потерять при переполнении склада: «Рынок», вкладка «Торговля». Соседняя «Игроки» — для тех, кто готов подождать цену повыше.',
    when: (state) => state.prestige.prestigeCount >= 1 && placedBuildings(state) >= 4,
  },
  {
    id: 'contracts_hint',
    channel: 'system',
    text: 'Контракт — партия ресурсов за влияние, очки исследований и кредиты. Кредитов чуть меньше, чем дал бы рынок; ради влияния их и берут — быстрее его пока не заработать.',
    when: (state) => state.prestige.prestigeCount >= 1 && state.currency.credits.gt(20_000),
    obsolete: (state) => state.stats.contractsCompleted > 0,
  },
  {
    id: 'influence_idle',
    channel: 'system',
    text: 'Влияние копится, и применить его пока негде: блок управления не восстановлен. При перезапуске оно прибавит квантовых очков, но само со мной не перенесётся.',
    when: (state) =>
      state.prestige.prestigeCount >= 1 &&
      state.prestige.prestigeCount < 3 &&
      state.currency.influence.gt(0),
  },
  {
    id: 'culture_meaning',
    channel: 'system',
    text: 'Культура — не украшение: счастливые люди поднимают выпуск всех шахт и заводов. Уровень растёт от зданий, которые ничего не добывают.',
    when: (state) => state.prestige.prestigeCount >= 2,
  },
  {
    id: 'policies_slots',
    channel: 'system',
    text: 'Влияние тратится на политики: постоянные множители за содержание. Слотов три, и менять их можно под текущую задачу.',
    when: (state) => state.prestige.prestigeCount >= 3 && state.currency.influence.gt(250),
    obsolete: (state) => state.politics.activePolicies.length > 0,
  },
  {
    id: 'galaxies_differ',
    channel: 'system',
    text: 'Галактики различаются составом: газ и нефть в одной, редкие металлы в другой, артефакты в седьмой. Платформы там добывают сами, пока вы заняты базой, — если им есть чем отстреливаться.',
    when: (state) => state.prestige.prestigeCount >= 4,
  },
  {
    id: 'maps_differ',
    channel: 'system',
    text: 'Дальномер видит другие планеты. Перелёт — это перезапуск протокола на новом грунте: другие жилы, другая сетка, станция с нуля. Планету выберете на экране перезапуска. Я перелёт переживу, станция — нет.',
    when: (state) => state.prestige.prestigeCount >= 4 && placedBuildings(state) >= 10,
  },
  {
    id: 'fleet_roles',
    channel: 'system',
    text: 'Флот прикрывает базу, платформы и караваны, но каждый корабль — только в одном месте. Без назначения он в резерве: включите «Автозащиту», и я пошлю его туда, где стреляют. Подбитых отвожу на ремонт.',
    when: (state) => state.prestige.prestigeCount >= 5,
  },
  {
    id: 'megastructures_meaning',
    channel: 'system',
    text: 'Мегаструктура — не здание, а часы реального времени и ресурсы всей станции. Взамен она меняет правило: снимает предел, а не двигает его.',
    when: (state) => state.prestige.prestigeCount >= 6,
  },

  /*
   * ── Открытие главы (Scens/15, §5) ─────────────────────────────────────────
   *
   * Реплики строятся ИЗ CHAPTERS, а не выписываются здесь вторым списком: расхождение
   * между «что открывает глава» и «что про неё сказано» — ровно та ошибка, из-за которой
   * в игре уже жили четыре бонуса гильдии, объявленные в UI и не существующие в коде.
   *
   * Первая глава пропущена: про неё говорит пролог.
   */
  ...CHAPTERS.filter((chapter) => chapter.prestigeRequired > 0).map<IcarusLine>((chapter) => ({
    id: `chapter_${chapter.number}`,
    channel: 'critical' as const,
    text: chapter.line,
    // Ровно в том забеге, где глава открылась: `said` сбрасывается престижем, и при «>=»
    // четвёртый забег начинался бы с «восстановлен торговый реестр» (Scens/18, §3).
    when: (state: GameState) => state.prestige.prestigeCount === chapter.prestigeRequired,
  })),

  // ── Характер: ИКАР ошибается и сам себя поправляет ────────────────────────
  {
    id: 'flavor_correction',
    channel: 'flavor',
    cooldownSec: 900,
    text: 'Коррекция: данные о жиле были устаревшими. Приношу извинения, архив повреждён неравномерно.',
    when: (state) => placedBuildings(state) >= 8,
  },
  {
    id: 'flavor_archive',
    channel: 'flavor',
    cooldownSec: 1200,
    text: 'Фоновая расшифровка архива продолжается. Пока читается меньше трети.',
    when: (state) => placedBuildings(state) >= 4,
  },
  {
    id: 'flavor_night',
    channel: 'flavor',
    cooldownSec: 3600,
    text: 'Пока вас не было, станция работала. Медленнее, чем при вас: я не умею принимать решения за вас. Пока.',
    when: (state) => (state.stats?.totalPlayTime ?? 0) > 3600 && placedBuildings(state) >= 10,
  },
  {
    id: 'flavor_quiet',
    channel: 'flavor',
    cooldownSec: 2400,
    text: 'Тихо. Волн нет, склады не полны, энергия в плюсе. Отмечаю в журнале: такое бывает.',
    when: (state) =>
      state.combat.enemies.length === 0 &&
      energyFraction(state) > 0.5 &&
      (state.resources.energy?.production.gte(0) ?? false) &&
      !anyStorageFull(state) &&
      placedBuildings(state) >= 12,
  },
];
