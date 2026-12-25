/**
 * СЦЕНАРИЙ ИГРЫ (bigplan.md, пункты 20 и 29; Scens/16-Сценарий-2.0.md, §3)
 *
 * Задание: «продумать сценарий всей игры и помогать пользователю проходить по нему (но игра
 * бесконечная, это чтобы обучить его как играть и где что находится)».
 *
 * ПОЧЕМУ ЭТО НЕ ОБУЧЕНИЕ-СЛАЙДЫ
 * Обучение в игре уже было: 11 статичных экранов в constants/tutorial.ts (удалены). Поле `step.action`
 * там существовало и даже отрисовывалось подсказкой, но переход по «Далее» ничем не был связан
 * с действиями игрока — обучение можно проскроллить, ничего не сделав, и закрыть навсегда.
 * Одноразовый онбординг в бесконечной игре и не может работать: к моменту, когда игроку
 * понадобится биржа или политика, слайд про них он уже забыл.
 *
 * ЧТО ЗДЕСЬ ВМЕСТО ЭТОГО
 * Упорядоченная цепочка целей, которая живёт всю игру. Каждый шаг:
 *   - `check` — ПРОВЕРЯЕМОЕ условие по состоянию игры, а не «нажми Далее»;
 *   - `why` — зачем это нужно (собственно обучение механике);
 *   - `where` + `section` — ГДЕ это находится, потому что ровно это и просили в задании;
 * шаг закрывается сам, когда условие выполнено, и открывается следующий.
 *
 * Цепочка заканчивается шагом про бесконечность: «дальше игра не кончается, вот куда расти».
 * Это честнее, чем «обучение завершено» в игре, у которой нет конца.
 *
 * ПОЧЕМУ ЗАГОЛОВКИ — ПРОБЛЕМЫ, А НЕ ЗАДАНИЯ (Scens/15-Новый-сценарий.md, §2)
 * Было «Постройте генератор энергии» — стало «Энергии — на пару построек».
 * Задание сообщает, ЧТО нажать, и не сообщает, зачем; игрок выполняет его как пункт
 * списка и всё равно сидит с вопросом «а что вообще происходит». Проблема сообщает
 * цену бездействия, и следующий шаг игрок выбирает сам — а `why` объясняет механику
 * уже тому, кто понял, зачем она ему. Формулировки — голос ИКАРа (core/icarus),
 * поэтому цепочка и реплики звучат как один персонаж, а не как два разных помощника.
 *
 * ПОРЯДОК ПЕРВОЙ ГЛАВЫ — ПО БЮДЖЕТУ ОЧКОВ, А НЕ ПО ЛОГИКЕ ПРОИЗВОДСТВА (Scens/16, §1.4)
 * Раньше «получите сталь» стояло третьим, а плавильня заперта технологией; очков на неё к
 * третьему шагу не было ни у кого — их давали только квесты, и самый жирный из них («10
 * зданий») игрок не мог угадать. Цепочка объявляла проблему и не давала способа её решить.
 * Теперь перед сталью стоит шаг про исследование, и сумма наград ОДНИХ ШАГОВ до него покрывает
 * цену технологии — без поручений: их награду надо забирать кнопкой в отдельной панели, и
 * игрок, который её не открыл, не должен упираться в стену (Scens/18, §2). Это проверяет тест
 * в chapters.test.ts, и если кто-то поднимет цену переработки, тест покраснеет.
 */

import type { BuildPanelCategory, CombatState, GameState } from '../gameTypes';
import type { ChapterCounters } from '../gameTypes.tutorial';
import type { PanelSectionId } from '../../features/uiStore';
import { BASE_SHIELD_ID, BASE_TURRET_ID } from '../systems/baseDefenseStatus';
import { isDepositExhausted } from '../systems/deposits';
import { fundingProgress, hasFunds, isMegastructureStarted } from '../systems/megastructureFunding';
import { balanceNumber, tuneFields } from '../tuning/balance';
import { isFirstRun, softWaveShare } from './combatParams';
import { getMapDefinition } from './maps';

export interface ScenarioStep {
  id: string;
  /**
   * С какого престижа шаг существует (главы, Scens/15 §5). Ноль/не задано — первый забег.
   *
   * Шаг про биржу в первом забеге показывать нельзя: раздела «Рынок» там просто нет, и
   * кнопка «Показать где» вела бы в пустоту. Поэтому цепочка не линейна по индексу, а
   * выбирает ПЕРВЫЙ доступный невыполненный шаг — см. currentScenarioStep.
   */
  prestigeRequired?: number;
  /**
   * С каким набором шагов этот появился (SCENARIO_STEP_SET); не задано — был всегда. По нему сейв,
   * начатый раньше, узнаёт, что шаг для него новый, — см. settleAddedSteps в systems/scenarioCycle.ts.
   */
  addedIn?: number;
  /**
   * Прежний шаг, чья награда уже включала эту: у кого он пройден до появления нового, тому новый засчитан
   * без награды (bigplan 73). Иначе разложенная на две вехи награда пришла бы ему ещё раз.
   */
  splitFrom?: string;
  /** Что сделать — коротко, в одну строку. */
  title: string;
  /** Зачем это нужно: механика, которую шаг объясняет. */
  why: string;
  /** Где это находится в интерфейсе. */
  where?: string;
  /** Какую панель открыть по кнопке «Показать». */
  section?: PanelSectionId;
  /** Если панель — строительство: какую вкладку-категорию в ней открыть. */
  buildCategory?: BuildPanelCategory;
  /**
   * Что этот шаг ОТКРЫВАЕТ в интерфейсе первого забега (Scens/19, этап 1.1) — в момент,
   * когда шаг становится текущим, а не когда выполнен: игроку нужна панель, чтобы шаг закрыть.
   *
   * Девятнадцать разделов на старте — это и есть «надо всё протыкать». Раздел появляется, когда
   * игрок в него упёрся, и единственная кнопка на экране — та, что нужна сейчас. Со второй главы
   * замка нет: вернувшийся игрок всё знает. Раздел, которого нет ни у одного шага, открыт всегда.
   */
  opens?: ScenarioOpens;
  /** Условие выполнения. Чистая функция по состоянию — её можно проверить тестом. */
  check: (state: GameState) => boolean;
  /**
   * Пока верно, шаг стоит на карточке первым, где бы ни был записан (bigplan 73). Волны приходят по
   * часам, а не по очереди целей. На порядок открытия разделов не влияет: такой шаг записан последним.
   */
  urgent?: (state: GameState) => boolean;
  reward?: { credits?: number; researchPoints?: number; influence?: number };
}

export interface ScenarioOpens {
  sections?: PanelSectionId[];
  buildCategories?: BuildPanelCategory[];
}

/**
 * Номер нынешнего набора шагов (bigplan 72). Добавили шаг в главу, которую кто-то уже проходит, —
 * увеличьте номер и поставьте его шагу в `addedIn`: иначе у прошедших главу закроется «Престиж».
 */
export const SCENARIO_STEP_SET = 2;

/** Шаг-финал главы: закрывается престижем, а не действием на карте. Воротами главы не считается. */
export const CHAPTER_FINAL_STEP_ID = 'endless';

/** Сколько клеток занято зданием с данным id. */
export function placedCount(state: GameState, buildingId: string): number {
  let n = 0;
  for (const id of Object.values(state.grid.tiles)) {
    if (id === buildingId) n++;
  }
  return n;
}

/**
 * Сколько зданий уже достроено. Шаги первой главы засчитывались в момент закладки: «руда пошла» звучало над стройкой, а
 * следующая цель просила энергию и сталь, которых ещё не было (bigplan 77).
 */
export function builtCount(state: GameState, buildingId: string): number {
  let n = 0;
  for (const [key, id] of Object.entries(state.grid.tiles)) {
    if (id === buildingId && state.grid.tileJobs?.[key]?.kind !== 'build') n++;
  }
  return n;
}

/** Сколько всего зданий поставлено. */
export function totalPlaced(state: GameState): number {
  return Object.keys(state.grid.tiles).length;
}

/** Запас ресурса на базе. */
function have(state: GameState, resource: string): number {
  const res = state.resources[resource as keyof GameState['resources']];
  return res ? res.amount.toNumber() : 0;
}

/*
 * СДЕЛАНО В ГЛАВЕ, А НЕ ПОДАРЕНО ЕЮ (аудит 12.2026, п. 144).
 *
 * Шаги второй–пятой глав спрашивали остаток на счёте и пожизненные счётчики. Награда за первый
 * престиж (50 000 ₡) сама закрывала «двадцать тысяч в запасе», влияние «Квантового Стартера»
 * покупало первую политику, а груз контракта брали на бирже за 1 900 ₡, — и глава проходилась за
 * 102 секунды без единого здания. Поэтому шаг смотрит на то, что случилось ПОСЛЕ её начала.
 */
export const OWN_PRODUCTION_MIN = balanceNumber({
  key: 'scenario.own_production_min',
  group: 'Старт игры',
  section: 'Главы',
  label: 'Производство, с которого база считается работающей',
  hint: 'Пик забега в ₡/с. Без него шаги глав 2, 4 и 5 не засчитываются: их нельзя закрыть подаренным и купленным. После вознесения — и награда за главу',
  unit: '₡/с',
  // Три-четыре добытчика и плавильня: меньше половины честной первой главы (14 ₡/с в runPeak.ts).
  default: 5,
  min: 0,
  max: 1e6,
  step: 1,
});

/** Пожизненные счётчики сейчас — их же performPrestige запоминает как начало главы. */
export function chapterCountersNow(state: Pick<GameState, 'stats'>): ChapterCounters {
  const mastery = state.stats.mastery;
  return {
    deals: (mastery?.manualSales ?? 0) + (mastery?.manualPurchases ?? 0),
    contracts: state.stats.contractsCompleted,
  };
}

/** Сколько сделано с начала главы. Глава, начатая до появления отметки, считает всё накопленное. */
export function doneInChapter(state: GameState, what: keyof ChapterCounters): number {
  return chapterCountersNow(state)[what] - (state.scenario.chapterStart?.[what] ?? 0);
}

/** База этого забега сама что-то производит: пик обнуляется престижем (runPeak.ts). */
export function hasOwnProduction(state: Pick<GameState, 'prestige'>): boolean {
  return state.prestige.runPeakValuePerSec.gte(OWN_PRODUCTION_MIN.get());
}

/**
 * Вехи Сферы Дайсона (bigplan 72). Каждая засчитывает и всё, что дальше неё: взносы открывает не только
 * технология, но и политика «Мегапроекты», а стройка стирает запись о взносах, — и игрок с почти
 * готовой Сферой иначе возвращался бы к чертежу.
 */
const sphereFunded = (state: GameState): boolean =>
  isMegastructureStarted('dyson_sphere', state.megastructures) || hasFunds(state.megastructures.funds.dyson_sphere);
const sphereBlueprint = (state: GameState): boolean =>
  state.research.technologies.megastructures === true || sphereFunded(state);

/** Корабль охраны: приписан игроком к каравану, который сейчас в пути. Вызванный «Автозащитой» — не он. */
export const caravanEscort = (state: GameState): boolean =>
  state.fleet.ships.some(
    (ship) =>
      !ship.onCall &&
      ship.status !== 'repairing' &&
      state.intergalacticLogistics.caravans.some((caravan) => caravan.id === ship.assignedTo),
  );

/** Турелей и щитов в строю: пара любых держит полную волну, одна — нет. */
const defenders = (state: GameState): number => builtCount(state, BASE_TURRET_ID) + builtCount(state, BASE_SHIELD_ID);

const HARVESTER_ID = 'carbon_harvester_mk1';

/**
 * Углерод взять негде, а жила под него свободна. Пять генераторов закрывали «пять зданий», и следующая цель — сталь —
 * упиралась в 60 углерода, которых никто не добывал (bigplan 77). Жилы нет — требовать нечего.
 */
export function needsCarbon(state: GameState): boolean {
  if (placedCount(state, HARVESTER_ID) > 0) return false;
  const { deposits, depositReserves, tiles } = state.grid;
  return Object.entries(deposits ?? {}).some(
    ([key, deposit]) => deposit === 'carbon' && !tiles[key] && !isDepositExhausted(depositReserves, key),
  );
}

/*
 * НЕ ПОСЛЕ ПОСЛЕДНЕЙ НЕПОЛНОЙ ВОЛНЫ, А НА ОДНУ РАНЬШЕ (bigplan 73). Между волнами сто секунд, а вторая
 * турель с конденсатором — это 580 ⚡ и 1 570 ₡: по пробам живого игрока половина не успевала накопить
 * энергию, а каждый третий уже спустил кредиты на «тридцать зданий». За двести секунд успевают все.
 */
const SECOND_TURRET_LEAD_WAVES = balanceNumber({
  key: 'scenario.second_turret_lead_waves',
  group: 'Старт игры',
  section: 'Главы',
  label: 'За сколько волн до первой полной просить вторую турель',
  hint: '0 — сразу после последней учебной волны: на турель останется меньше двух минут',
  default: 1,
  min: 0,
  max: 100,
  int: true,
});

/**
 * Близка полная волна, а у базы одна турель (bigplan 73).
 *
 * Цели просили одну, а четвёртая волна первого забега — первая полная — сводила корпус к нулю, и пятая
 * тоже: сделавший всё по целям терял половину выпуска. Первый шаг обороны обязан быть пройден: у нового
 * круга после вознесения волны полные сразу, и без этого цель встала бы раньше генератора.
 */
const oneTurretWontHold = (state: GameState): boolean =>
  state.scenario.completedIds.includes('defense') &&
  defenders(state) < 2 &&
  softWaveShare(isFirstRun(state), state.stats.attacksDefended + SECOND_TURRET_LEAD_WAVES.get()) >= 1 &&
  getMapDefinition(state.maps.currentMapId ?? '')?.modifiers.includes('peaceful') !== true;

/** Контракт, сданный в этой главе работающей базой. */
const deliveredContract = (state: GameState): boolean =>
  doneInChapter(state, 'contracts') >= 1 && hasOwnProduction(state);

/**
 * Цепочка целей.
 *
 * Порядок неслучаен: он повторяет реальные зависимости игры. Сначала энергия (без неё не
 * работает ничего), потом добыча, потом переработка, и только затем то, что требует излишков —
 * склад, наука, торговля. Шаг, который нельзя выполнить из-за отсутствия предыдущего,
 * в цепочке не встречается.
 */
export const SCENARIO: ScenarioStep[] = [
  // ── Глава 1: аварийные протоколы ──────────────────────────────────────────
  {
    id: 'energy',
    title: 'Энергии — на пару построек',
    why: 'Энергией платится и работа зданий, и сама постройка: без источника станция встанет. Аварийный генератор слаб, зато ставится сразу.',
    where: 'Панель «Строительство», вкладка «Энергия»',
    section: 'build',
    check: (s) => builtCount(s, 'generator_mk1') + builtCount(s, 'solar_panel_mk1') > 0,
    reward: { credits: 300 },
  },
  {
    id: 'mining',
    title: 'Руда под нами есть. В накопителе — нет',
    /*
     * Радиус энергосети — молчаливая ловушка первых минут (Scens/18, §7): гарантия жил — «в
     * радиусе 5 от базы», а генератор питает только 3 клетки. Майнер на дальней жиле после
     * генератора у базы не работает и не потребляет — без единого сообщения.
     */
    why: 'Добытчик работает только на своей жиле и только под током: генератор питает клетки не дальше трёх от себя.',
    where: 'Клетка с рудой на карте, рядом с генератором',
    section: 'build',
    check: (s) => builtCount(s, 'miner_mk1') > 0,
    reward: { credits: 300, researchPoints: 60 },
  },
  {
    /*
     * Шаг вёл в «Цепочки», а до первой плавильни связей между зданиями нет: игрок открывал пустую
     * панель и не понимал, чего от него хотят (bigplan 71). «Цепочки» теперь открывает
     * «Переработка», где им есть что показать, а здесь — ровно то, что считает условие.
     */
    id: 'chains',
    title: 'Одного добытчика станции мало',
    why: 'Дальше понадобится сталь, а ей нужны руда и углерод. Поставьте сборщик углерода, ещё генератор и ещё добытчик.',
    where: 'Панель «Строительство»; здания — в радиусе генератора',
    section: 'build',
    check: (s) => totalPlaced(s) >= 5 && !needsCarbon(s),
    reward: { researchPoints: 100 },
  },
  {
    id: 'research',
    // Поручения — второй источник очков исследований; открываются вместе с наукой.
    opens: { sections: ['research', 'quests'], buildCategories: ['science'] },
    title: 'Половина зданий станции ещё закрыта',
    why: 'Их открывают технологии. Очки исследований дают поручения и лаборатории, а начать стоит с переработки: без неё из руды не собрать ничего.',
    where: 'Панель «Исследования», «Базовая переработка»',
    section: 'research',
    check: (s) => s.research.technologies.basic_processing === true,
    reward: { credits: 1000, researchPoints: 100 },
  },
  {
    id: 'processing',
    opens: { sections: ['chains'], buildCategories: ['processing'] },
    title: 'Сырьё есть, строить из него нечего',
    why: 'Руда и углерод дают сталь, а из неё — почти всё остальное. Если сталь не идёт, «Цепочки» покажут, какое звено держит.',
    where: 'Панель «Строительство», поиск по слову «сталь»',
    section: 'build',
    // Сталь бывает и подарком (метеоритный дождь, сигнал) — без плавильни она шага не закрывает.
    check: (s) => builtCount(s, 'steel_smelter_mk1') > 0 && have(s, 'steel') >= 1,
    /*
     * Обмен с шагом «третий уровень» (было 500 здесь и 1500 там): турель стоит 1200 ₡, и игрок, не
     * заглянувший в «Поручения», после плавильни оставался с 700 ₡ — без турели и без дохода
     * (bigplan 71, проба в gameStore.firstSteel.test.ts). Сумма наград главы прежняя.
     */
    reward: { credits: 1500, researchPoints: 40 },
  },
  {
    /*
     * СРАЗУ ПОСЛЕ СТАЛИ, А НЕ ДЕВЯТЫМ (bigplan 71). Волна приходит по часам, а между плавильней и
     * турелью стояли склад, автоматика и третий уровень: живой игрок к десятой минуте доходил до
     * склада и встречал волну голым корпусом. Турель — первое, на что годится первая сталь.
     */
    id: 'defense',
    opens: { sections: ['combat'], buildCategories: ['defense'] },
    title: 'Сигнатуры на подходе, между ними и корпусом — ничего',
    why: 'Волны приходят по часам и бьют прямо по корпусу базы. Турель стреляет, щит принимает удар; оба тратят энергию, поэтому к волне накопитель должен быть полон.',
    where: 'Панель «Строительство», поиск «турель»',
    section: 'build',
    check: (s) => builtCount(s, 'defense_turret_mk1') + defenders(s) > 0,
    reward: { credits: 2500 },
  },
  {
    id: 'storage',
    // Планы — «что построить» — появляются, когда есть из чего выбирать.
    opens: { sections: ['plans'], buildCategories: ['storage'] },
    // Шаг приходит по порядку, а не по полному складу: «склад полон» звучало при 23 % (bigplan 73).
    title: 'Заполнится склад — встанет и добыча',
    why: 'Станция работает и без вас, но только пока есть куда складывать: на полном складе выпуск встаёт.',
    where: 'Панель «Строительство», вкладка «Склады»',
    section: 'build',
    check: (s) => builtCount(s, 'warehouse_mk1') > 0,
    reward: { credits: 800 },
  },
  {
    /*
     * Автоматика — шаг, а не раздел «по умолчанию» (Scens/19, §1, оговорка (в)): подпрограммы
     * ИКАРа не учил ни один шаг, и при разделах-по-шагам панель просто повисла бы. Любая из них —
     * условие; аренда энергией, покупки нет, так что шаг закрывается сразу после склада.
     */
    id: 'automation',
    opens: { sections: ['demons'] },
    title: 'Часть работы я могу делать сам',
    why: 'Подпрограмма делает за вас то, что вы уже делали сами, и пока включена, берёт плату энергией. Первой открывается «Аналитик» — он подсказывает, что строить.',
    where: 'Панель «Ядро ИКАРа», вкладка «Автоматика»',
    section: 'demons',
    check: (s) => Object.values(s.demons.active).some(Boolean),
    reward: { credits: 1000 },
  },
  {
    id: 'levels',
    title: 'Свободных клеток меньше, чем задач',
    why: 'Улучшение дешевле новой постройки и не занимает места.',
    where: 'Нажмите на здание на карте, раздел «Здания»',
    section: 'inspector',
    check: (s) => Object.values(s.grid.tileLevels ?? {}).some((lvl) => lvl >= 3),
    reward: { credits: 500 },
  },
  {
    id: 'scale',
    // Всё, чему цепочка не учит, приходит пакетом на масштабе — с репликой ИКАРа (icarus/lines.ts).
    opens: {
      sections: ['analytics', 'expedition', 'rewards', 'achievements', 'daily'],
      buildCategories: ['other'],
    },
    title: 'Станция выросла, а работает как маленькая',
    why: 'Дальше решает расположение: районы и соседство дают прибавку, которой иначе не получить. Подсказку видно при выборе места.',
    where: 'Карта, панель «Аналитика» для проверки',
    section: 'analytics',
    check: (s) => totalPlaced(s) >= 30,
    reward: { credits: 20_000, researchPoints: 1000 },
  },
  {
    /*
     * Записан последним, а показан первым — за волну до первой полной (`urgent`). Стой он в середине
     * цепочки, у дошедшего до «масштаба» закрылись бы разделы, которые тот открывает.
     */
    id: 'second_turret',
    addedIn: 2,
    title: 'Дальше они придут в полном составе',
    why: 'Одна турель держит только учебную волну, полная пробьёт корпус, а с ним упадёт и выпуск. Две удержат; вместо второй годится и щит.',
    where: 'Панель «Строительство», поиск «турель»',
    section: 'build',
    check: (s) => defenders(s) >= 2,
    urgent: oneTurretWontHold,
    // Цена турели в кредитах: цель не должна оставить без денег на остальную главу.
    reward: { credits: 1200 },
  },

  // ── Глава 2: мы не одни ───────────────────────────────────────────────────
  {
    id: 'market',
    prestigeRequired: 1,
    title: 'Того, что нужно дальше, на этой планете нет',
    why: 'Рынок возьмёт всё, что лежит на складе, а продаст то, чьё производство вы уже открыли, — даже если жилы под ним здесь нет.',
    where: 'Панель «Рынок», вкладка «Торговля»',
    section: 'market',
    check: (s) => doneInChapter(s, 'deals') >= 1,
    reward: { credits: 2000, influence: 50 },
  },
  {
    id: 'contracts',
    prestigeRequired: 1,
    title: 'Нам предлагают сделку',
    why: 'Контракт — партия ресурсов за кредиты, очки исследований и влияние. Влияние пока больше взять негде, а при перезапуске каждая тысяча станет Quantum Point.',
    where: 'Панель «Рынок», вкладка «Контракты»',
    section: 'market',
    check: deliveredContract,
    reward: { credits: 3000, influence: 100 },
  },

  // ── Глава 3: не только завод ──────────────────────────────────────────────
  {
    id: 'culture',
    prestigeRequired: 2,
    title: 'Люди на станции устали',
    why: 'Довольная станция выпускает больше: счастье действует на все шахты и заводы сразу. Уровень культуры поднимает библиотека, она же даёт очки исследований.',
    // Культурные здания ставятся из общего каталога (Scens/17, §3.9); панель «Культура» — про уровень и счастье.
    where: 'Строительство → вкладка «Культура»; уровень и счастье — в панели «Культура»',
    section: 'build',
    buildCategory: 'culture',
    check: (s) => (s.culture?.currentLevel ?? 1) >= 2,
    reward: { credits: 5000, researchPoints: 300 },
  },

  // ── Глава 4: блок управления ──────────────────────────────────────────────
  {
    id: 'politics',
    prestigeRequired: 3,
    title: 'Влияние копится и ничего не делает',
    why: 'Политика — постоянная прибавка за влияние: и при включении, и каждую секунду. Влияние дают контракты и Политический центр; один центр держит недорогую политику бессрочно.',
    where: 'Панель «Политика»',
    section: 'politics',
    check: (s) =>
      s.politics.activePolicies.length >= 1 &&
      (deliveredContract(s) || placedCount(s, 'political_center_mk1') > 0),
    reward: { credits: 3000, researchPoints: 300 },
  },

  // ── Глава 5: границы карты ────────────────────────────────────────────────
  {
    id: 'expansion',
    prestigeRequired: 4,
    title: 'Эта планета исчерпаема',
    why: 'Жилы под нами конечны. Галактика даёт свои бонусы к добыче, её открывает «Газовая разведка»; платформа работает отдельно от базы, но её атакуют, поэтому сначала нужны «Защитные системы».',
    where: 'Панели «Галактики» и «Платформы»',
    section: 'galaxies',
    check: (s) =>
      hasOwnProduction(s) && (s.galaxies.unlockedGalaxies.length >= 2 || s.galaxies.platforms.length >= 1),
    reward: { credits: 10_000, influence: 200 },
  },

  /*
   * ── Глава 6: чертежи ──────────────────────────────────────────────────────
   *
   * ТРИ ШАГА, А НЕ ОДИН (bigplan 72). Истребитель с рынка закрывал главу за десять минут, и флот
   * оставался строчкой в меню. Теперь корабль должен побывать в бою и проводить караван.
   *
   * Каравану нужна платформа, а забег начинается с пустой карты. Поэтому первые два шага платят ровно
   * её цену — 50 000 ₡ и 1 000 влияния (platformCost.ts), — а бой ещё и треть очков исследований до
   * «Защитных систем», без которых платформу не строят (113 050 с нуля).
   *
   * Бой — любой, а не при караване: рейс внутри галактики длится полминуты, и засада случается в
   * одном из четырнадцати. К базе волна приходит каждые две минуты, а на мирной планете бьются у платформы.
   */
  {
    id: 'fleet',
    prestigeRequired: 5,
    title: 'Проект корабля есть. Корабля нет',
    why: 'Корабль прикрывает то место, куда приписан: базу, платформу или караван. Истребитель дешевле всех. Его детали — оружие и двигатели — продаёт «Рынок», когда изучены «Продвинутое оружие» и «Ракетная техника».',
    where: 'Панель «Флот»',
    section: 'fleet',
    check: (s) => (s.fleet?.ships?.length ?? 0) >= 1,
    reward: { credits: 25_000, influence: 300 },
  },
  {
    id: 'fleet_battle',
    prestigeRequired: 5,
    addedIn: 1,
    title: 'Корабль ещё не видел боя',
    why: 'С «Автозащитой» корабль из резерва сам вылетает к базе, когда приходит волна. Засчитаю любой бой, из которого он вернулся: у базы, у платформы или при караване.',
    where: 'Панель «Флот»: «Автозащита» и пост корабля',
    section: 'fleet',
    check: (s) => s.fleet.battlesSurvived >= 1,
    reward: { credits: 25_000, researchPoints: 40_000, influence: 700 },
  },
  {
    id: 'fleet_escort',
    prestigeRequired: 5,
    addedIn: 1,
    title: 'Караваны идут без прикрытия',
    why: 'Караван возит груз между базой и платформой, и в пути на него нападают. Выберите, куда и что везти, а в строке «Охрана» — корабль: после рейса он вернётся на прежний пост.',
    where: 'Раздел «Караваны», строка «Охрана» перед отправкой',
    section: 'logistics',
    check: caravanEscort,
    reward: { credits: 50_000, influence: 300 },
  },

  /*
   * ── Глава 7: зачем мы летели ──────────────────────────────────────────────
   *
   * ВЕХИ НА ПУТИ К СФЕРЕ (bigplan 72). Шаг был один, до него — около 90 часов при запертом престиже, и
   * ничто по дороге не говорило, что она пройдена хотя бы наполовину.
   *
   * Держат главу очки исследований: 2,4 млн технологий и 5 млн взноса. Поэтому вехи платят ими — вместе
   * 2,4 млн, треть пути. При тех же 22 очках в секунду выходит около 60 часов вместо 90, а сама Сфера
   * остаётся работой станции: из наград не складывается даже половина её взноса. Счёт — в chapterSeven.test.ts.
   */
  {
    id: 'mega_orbit',
    prestigeRequired: 6,
    addedIn: 1,
    title: 'Сфера начинается с орбиты',
    why: 'Сферу Дайсона собирают из станций и спутников, и дорога к ней — длинная ветка технологий. Ставьте лаборатории, поднимайте их уровень и не тратьте очки на другие ветки.',
    where: 'Панель «Исследования», «Космические станции»',
    section: 'research',
    check: (s) => s.research.technologies.space_stations === true || sphereBlueprint(s),
    reward: { credits: 100_000, researchPoints: 300_000 },
  },
  {
    id: 'mega_blueprint',
    prestigeRequired: 6,
    addedIn: 1,
    title: 'Проект, который больше станции',
    why: 'Взносы на Сферу откроет технология «Мегаструктуры». До неё копить нечего: главное сейчас — лаборатории.',
    where: 'Панель «Исследования», «Мегаструктуры»',
    section: 'research',
    check: sphereBlueprint,
    reward: { researchPoints: 500_000 },
  },
  {
    id: 'mega_first',
    prestigeRequired: 6,
    addedIn: 1,
    title: 'Сфера не влезет ни в один склад',
    why: 'Поэтому её оплачивают взносами: внесённое лежит отдельно от склада и предела не имеет. Начните с того, чем склад уже полон.',
    where: 'Панель «Мегаструктуры» → Сфера Дайсона',
    section: 'megastructures',
    check: sphereFunded,
    reward: { researchPoints: 100_000 },
  },
  {
    id: 'mega_quarter',
    prestigeRequired: 6,
    addedIn: 1,
    title: 'Каркас пока виден только в расчётах',
    why: 'Считается каждая позиция: кредиты, влияние, очки исследований и каждый ресурс. Готовность — по самой отстающей. Титановый сплав начинайте копить сейчас: нет титана на планете — его дают платформы, рынок и Торговец.',
    where: 'Панель «Мегаструктуры» → Сфера Дайсона',
    section: 'megastructures',
    check: (s) => fundingProgress('dyson_sphere', s.megastructures) >= 0.25,
    // Три вехи вместе платят полтора миллиона — столько же, сколько раньше две: срок главы прежний.
    reward: { researchPoints: 400_000 },
  },
  {
    id: 'mega_half',
    prestigeRequired: 6,
    addedIn: 1,
    title: 'Половина Сферы ещё не светит',
    why: 'Дальше всё решают сталь и очки исследований: держите плавильни и лаборатории под полной нагрузкой и вносите сталь, как только склад полон.',
    where: 'Панель «Мегаструктуры» → Сфера Дайсона',
    section: 'megastructures',
    check: (s) => fundingProgress('dyson_sphere', s.megastructures) >= 0.5,
    reward: { researchPoints: 500_000 },
  },
  {
    // Дальше половины вех не было вовсе, а это самый длинный кусок главы (bigplan 73).
    id: 'mega_three_quarters',
    prestigeRequired: 6,
    addedIn: 2,
    splitFrom: 'mega_half',
    title: 'Осталась одна четверть, и она самая упрямая',
    why: 'Дайте отстающей позиции всё: свободные клетки, улучшения, соседство. Чего нет на планете, есть на рынке и у Торговца.',
    where: 'Панель «Мегаструктуры» → Сфера Дайсона',
    section: 'megastructures',
    check: (s) => fundingProgress('dyson_sphere', s.megastructures) >= 0.75,
    reward: { researchPoints: 600_000 },
  },
  {
    id: 'megastructure',
    prestigeRequired: 6,
    title: 'Расчёты сошлись. Звезда на месте',
    why: 'Когда закрыты все позиции, стройка начнётся сама и займёт около часа. Сфера Дайсона режет расход энергии вдесятеро и поднимает выпуск.',
    where: 'Панель «Мегаструктуры» → Сфера Дайсона',
    section: 'megastructures',
    // Именно Сфера: глава о ней, а условие засчитывало любую мегаструктуру (аудит 12.2026, п. 44).
    check: (s) => !!s.megastructures?.built?.dyson_sphere?.active,
    reward: { credits: 100_000, researchPoints: 10_000 },
  },

  // ── Финал каждой главы ────────────────────────────────────────────────────
  {
    id: 'endless',
    // Престиж появляется, когда глава пройдена, — до этого раздела в первом забеге нет.
    opens: { sections: ['prestige'] },
    title: 'Дальше — только через перезапуск',
    why: 'Потолок этого цикла достигнут: дальше растёт только время, а не результат. Аварийный протокол можно запустить заново — но переносит он меня, и ничего больше. Станция останется здесь. Зато в следующем цикле архив читается дальше: то, чего сейчас нет, появится.',
    where: 'Панель «Престиж»',
    section: 'prestige',
    // Последний шаг закрывается престижем — то есть входом в бесконечную часть игры.
    check: (s) => s.prestige.prestigeCount >= 1,
    reward: { credits: 50_000 },
  },
];

/** Награды целей — в редакторе: ими держится темп глав (bigplan 72). */
for (const step of SCENARIO) {
  if (!step.reward) continue;
  tuneFields(step.reward, {
    prefix: `scenario.reward.${step.id}`,
    group: 'Старт игры',
    section: `Награды целей: глава ${(step.prestigeRequired ?? 0) + 1}`,
    fields: {
      credits: { label: `«${step.title}»: кредиты`, unit: '₡', min: 0, max: 1e12, step: 100 },
      researchPoints: { label: `«${step.title}»: очки исследований`, min: 0, max: 1e12, step: 10 },
      influence: { label: `«${step.title}»: влияние`, min: 0, max: 1e9, step: 10 },
    },
  });
}

export const SCENARIO_IDS = SCENARIO.map((s) => s.id);

/**
 * Заголовок уведомления, которое тик пишет при выполнении шага. По нему подсказка сценария
 * узнаёт свежее выполнение для вспышки «✓ +награда» (Scens/17, §3.3), а очередь сообщений —
 * что это сообщение уже показано подсказкой.
 */
export const SCENARIO_DONE_TITLE = 'Цель выполнена';

/**
 * Ответил ли игрок на шаг: здание поставлено, пусть и строится. Условие шага ждёт конца стройки, а руку освобождать и
 * следующего дела просить можно уже сейчас.
 */
export const isStepAnswered = (step: ScenarioStep, state: GameState): boolean =>
  step.check({ ...state, grid: { ...state.grid, tileJobs: {} } });

/** Шаг по id. */
export function getScenarioStep(id: string): ScenarioStep | undefined {
  return SCENARIO.find((s) => s.id === id);
}

/**
 * Шаги, доступные при таком числе престижей.
 *
 * Отдельная функция, а не фильтр по месту: её же читают и тик, и панель подсказки, и
 * счётчик «сделано / всего». Показывать «3/14», когда достижимо десять, — тот же обман,
 * что и серая кнопка запертого раздела.
 */
export function availableScenarioSteps(prestigeCount: number): ScenarioStep[] {
  return SCENARIO.filter((step) => prestigeCount >= (step.prestigeRequired ?? 0));
}

/**
 * Текущий шаг: первый доступный невыполненный.
 *
 * Раньше указателем был `currentIndex`, и цепочка стояла бы на шаге про политику всю
 * вторую и третью главу — до престижа, который её открывает. Теперь запертые шаги
 * пропускаются и возвращаются сами, когда их глава наступит.
 */
export function currentScenarioStep(
  prestigeCount: number,
  completedIds: readonly string[]
): ScenarioStep | null {
  const done = new Set(completedIds);
  return availableScenarioSteps(prestigeCount).find((step) => !done.has(step.id)) ?? null;
}

// ── Первый забег: разделы открываются шагами (Scens/19, этап 1.1) ────────────

/** Раздел → шаг первого забега, который его открывает. Раздела нет в таблице — он открыт всегда. */
export const FIRST_RUN_SECTION_STEP: Partial<Record<PanelSectionId, string>> = Object.fromEntries(
  SCENARIO.flatMap((step) => (step.opens?.sections ?? []).map((section) => [section, step.id])),
);

/** Вкладка каталога → шаг первого забега, который её открывает. */
export const FIRST_RUN_CATEGORY_STEP: Partial<Record<BuildPanelCategory, string>> = Object.fromEntries(
  SCENARIO.flatMap((step) => (step.opens?.buildCategories ?? []).map((category) => [category, step.id])),
);

/** За сколько до первой волны ИКАР предупреждает — и открывается «Оборона». */
export const FIRST_WAVE_WARNING_MS = 180_000;

/** Шаг, который открывает «Оборону»: с близкой волной он считается достигнутым вне очереди. */
const DEFENSE_STEP_ID = 'defense';

/**
 * До первой волны забега меньше трёх минут, или волны уже идут (аудит 12.2026, п. 143).
 *
 * До шага «оборона» медленный игрок к сроку может и не дойти, а волна приходит по часам:
 * ИКАР говорил «турели нужны 12 стали, успеваете», и кнопка вела в каталог, где турели нет.
 * На мирной карте волна отложена на годы, и условие не срабатывает.
 */
export function isFirstWaveNear(combat: Pick<CombatState, 'nextWaveAt' | 'waveEndsAt'>, now: number): boolean {
  return combat.waveEndsAt > 0 || (combat.nextWaveAt > 0 && combat.nextWaveAt - now < FIRST_WAVE_WARNING_MS);
}

/**
 * Шаги первого забега, до которых игрок дошёл: выполненные плюс текущий.
 *
 * Текущий — тоже: панель нужна, чтобы шаг закрыть. Считается по совокупности выполненных, а не
 * по индексу, — тем же правилом, что и currentScenarioStep. `waveNear` — см. isFirstWaveNear.
 */
export function firstRunReachedSteps(completedIds: readonly string[], waveNear = false): Set<string> {
  const reached = new Set(completedIds);
  const current = currentScenarioStep(0, completedIds);
  if (current) reached.add(current.id);
  if (waveNear) reached.add(DEFENSE_STEP_ID);
  return reached;
}

/** Открыт ли раздел в первом забеге при таком прогрессе цепочки. */
export function isSectionOpenInFirstRun(
  section: PanelSectionId,
  completedIds: readonly string[],
  waveNear = false,
): boolean {
  const step = FIRST_RUN_SECTION_STEP[section];
  return step === undefined || firstRunReachedSteps(completedIds, waveNear).has(step);
}

/** Открыта ли вкладка каталога в первом забеге. «Все» — всегда. */
export function isBuildCategoryOpenInFirstRun(
  category: BuildPanelCategory,
  completedIds: readonly string[],
  waveNear = false,
): boolean {
  const step = FIRST_RUN_CATEGORY_STEP[category];
  return step === undefined || firstRunReachedSteps(completedIds, waveNear).has(step);
}
