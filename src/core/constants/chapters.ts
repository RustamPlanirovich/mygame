/**
 * ГЛАВЫ (Scens/15-Новый-сценарий.md §5, Scens/16-Сценарий-2.0.md §2).
 *
 * ЗАЧЕМ
 * Первый забег раздавлен: 81 здание за 49 технологий в девяти эрах, и рядом с ними
 * сразу же биржа, контракты, культура, 33 политики, платформы, галактики, флот и
 * мегаструктуры. Порог входа снижается не упрощением механик, а тем, что механики
 * перестают вываливаться на игрока разом.
 *
 * Поэтому престиж — не «сброс ради процентов», а ГЛАВА: каждый следующий забег
 * открывает целую систему. Диегетически это восстановление повреждённого архива
 * ИКАРа, и потому не читается как искусственное удержание.
 *
 * ЧТО ГЕЙТИТСЯ — СИСТЕМЫ, А НЕ ЗДАНИЯ ПОШТУЧНО
 * Проблема не в количестве зданий, а в том, что многие дают «+10 % к тому же самому».
 * Такое здание, переехавшее на третий престиж, останется бессмысленным — просто позже.
 * Правило: новое за престиж должно менять правило, а не процент. Отдельные здания
 * внутри уже открытой системы покупаются за QP — это выбор игрока; сама система
 * открывается автоматически, потому что это глава, её нельзя пропустить.
 *
 * ОДНА ГЛАВА — ОДИН ИСТОЧНИК ПРАВДЫ (Scens/16, §1)
 * До этого файла главы закрывали только разделы боковой панели, а всё остальное
 * жило своей жизнью: дерево технологий показывало «Мегаструктуры» в первом забеге,
 * кнопка «Карты» в шапке предлагала улететь на другую планету за час до того, как
 * сюжет сообщал, что границы карты — не границы, Политический центр копил влияние
 * для системы, которой ещё нет, а демон Smart-Broker продавал на бирже, которой
 * «не существует». Каждая такая дыра — вопрос игрока «а почему это есть, а того нет?».
 * Поэтому глава теперь описывает ВСЁ, что открывает: разделы, потолок эр технологий,
 * отдельные здания и демонов, кнопки шапки. Панели читают отсюда, а не держат свои списки.
 *
 * ЧЕГО ЗДЕСЬ НЕТ
 * Раздел, закрытый главой, не показывается ВООБЩЕ. Серая кнопка задаёт вопрос
 * «почему нельзя?», отсутствие раздела — нет.
 */

import type { BuildPanelCategory, DemonId, GameState } from '../gameTypes';
import type { ScenarioState } from '../gameTypes.tutorial';
import type { PanelSectionId } from '../../features/uiStore';
import { TECHNOLOGIES } from './technologies';
import {
  CHAPTER_FINAL_STEP_ID,
  SCENARIO,
  hasOwnProduction,
  isBuildCategoryOpenInFirstRun,
  isSectionOpenInFirstRun,
  type ScenarioStep,
} from './scenario';

/** Возможности вне боковой панели, которые тоже открываются главой. */
export type ChapterFeature = 'maps';

export interface Chapter {
  /** Номер главы; 1 — первый забег. */
  number: number;
  /** Сколько престижей нужно, чтобы глава началась. */
  prestigeRequired: number;
  title: string;
  /** Разделы интерфейса, которые глава открывает. */
  sections: PanelSectionId[];
  /**
   * Старшая эра технологий, видимая в этой главе. Не накопительно: у каждой главы
   * своя цифра, и она не убывает (это проверяет тест).
   *
   * Эры 1–3 — добыча, переработка, электроника: дерево первой главы ≈ 60 000 🔬, это 8–10
   * часов с четырьмя лабораториями. Четвёртая (военная) эра — со второй главы: с ней дерево
   * первого забега стоило бы 320 000 🔬 и 45 часов (Scens/18, §7), а стартовые турель и щит
   * живут вне дерева и оборону первой главы обеспечивают. Космическая (5) и галактическая
   * (6) эры бессмысленны без галактик и флота, а «Доминация» (7) и дальше — без
   * мегаструктур: их чертежи приходят вместе с главой.
   */
  maxEra: number;
  /** Здания вне дерева технологий, которые появляются в каталоге с этой главы. */
  buildings?: string[];
  /** Демоны, которые появляются в панели с этой главы. */
  demons?: DemonId[];
  /** Кнопки и режимы вне боковой панели. */
  features?: ChapterFeature[];
  /** Что ИКАР говорит в момент открытия. */
  line: string;
}

/**
 * Семь глав.
 *
 * Порог вознесения опущен с 10 престижей до 6 ровно под этот список: седьмого сюжетного
 * повода нет, а требование «сделай ещё четыре раза» гоняло бы игрока по пустым забегам —
 * повторяемый контент открывается только ПОСЛЕ первого вознесения (см. ascension.ts).
 */
export const CHAPTERS: readonly Chapter[] = [
  {
    number: 1,
    prestigeRequired: 0,
    title: 'Аварийные протоколы',
    // Добыча, энергия, переработка и оборона. Всё, без чего станция не стоит.
    sections: [],
    maxEra: 3,
    line: 'Для выживания необходимо развитие станции.',
  },
  {
    number: 2,
    prestigeRequired: 1,
    title: 'Мы не одни',
    /*
     * Биржа, контракты, финансы, гильдия и чат приходят одной главой: все они —
     * «другие люди». Чат в первом забеге противоречил бы самой реплике «мы не одни».
     * Демоны-торговцы — тоже здесь: Smart-Broker продаёт на бирже, Снабженец на ней
     * покупает, и в первом забеге оба были дырой в стене, за которой биржи «нет».
     */
    sections: ['market', 'finance', 'chat', 'guild'],
    // Военная эра: оружие, радары, атом, турели Mk.II — второй забег, когда база уже стоит.
    maxEra: 4,
    demons: ['smart_broker', 'supplier'],
    line: 'Восстановлен торговый реестр. Частоты заняты чужими голосами. Мы не одни.',
  },
  {
    number: 3,
    prestigeRequired: 2,
    title: 'Не только завод',
    sections: ['culture'],
    maxEra: 4,
    line: 'Обнаружен блок, не отвечающий ни за добычу, ни за оборону. Станция может быть не только заводом.',
  },
  {
    number: 4,
    prestigeRequired: 3,
    title: 'Блок управления',
    sections: ['politics'],
    maxEra: 4,
    // Политический центр производит влияние, а влияние тратится на политики: до этой
    // главы он копил валюту для системы, которой не существовало.
    buildings: ['political_center_mk1'],
    line: 'Восстановлен блок управления. Я больше не могу решать за вас. Решения теперь ваши.',
  },
  {
    number: 5,
    prestigeRequired: 4,
    title: 'Границы карты',
    /*
     * Галактики, платформы, караваны между ними, артефакты — и другие планеты. Логистика
     * стояла во второй главе, хотя возит грузы между галактиками, которых там ещё нет;
     * артефакты не были заперты вовсе и показывали пустой раздел с первой минуты.
     */
    sections: ['galaxies', 'platforms', 'logistics', 'artifacts'],
    maxEra: 6,
    features: ['maps'],
    line: 'Дальномер восстановлен. Границы карты — не границы. Там, за ними, есть другие.',
  },
  {
    number: 6,
    prestigeRequired: 5,
    // «Чертежи» в игре — вкладка «Престижа», а глава — про корабль (bigplan 77).
    title: 'Свой корабль',
    sections: ['fleet'],
    maxEra: 6,
    line: 'Найден проект корабля. Версия старше моей. Мы можем уйти отсюда сами.',
  },
  {
    number: 7,
    prestigeRequired: 6,
    title: 'Зачем мы летели',
    sections: ['megastructures'],
    maxEra: 9,
    // Тёмная материя нужна варп-ядрам и антиматерии — восьмой эре. Конденсатор без
    // технологии стоял в каталоге с первой минуты и производил ресурс, которому не было применения.
    buildings: ['dark_matter_condenser_mk1'],
    line: 'Ядро архива читается. Я вспомнил, зачем мы летели.',
  },
];

/**
 * Раздел → номер престижа, с которого он существует.
 *
 * Считается из CHAPTERS, а не выписывается вторым списком: расхождение между «что
 * открывает глава» и «что показывает панель» — ровно та ошибка, из-за которой в игре
 * уже жили четыре бонуса гильдии, объявленные в UI и не существующие в коде.
 */
export const SECTION_CHAPTER: Partial<Record<PanelSectionId, number>> = Object.fromEntries(
  CHAPTERS.flatMap((chapter) =>
    chapter.sections.map((section) => [section, chapter.prestigeRequired])
  )
);

/** Здание → номер престижа, с которого оно видно в каталоге. Только для зданий вне дерева. */
export const BUILDING_CHAPTER: Readonly<Record<string, number>> = Object.fromEntries(
  CHAPTERS.flatMap((chapter) =>
    (chapter.buildings ?? []).map((id) => [id, chapter.prestigeRequired])
  )
);

/** Демон → номер престижа, с которого он появляется в панели. */
export const DEMON_CHAPTER: Partial<Record<DemonId, number>> = Object.fromEntries(
  CHAPTERS.flatMap((chapter) =>
    (chapter.demons ?? []).map((id) => [id, chapter.prestigeRequired])
  )
);

/** Возможность вне панели → номер престижа. */
export const FEATURE_CHAPTER: Partial<Record<ChapterFeature, number>> = Object.fromEntries(
  CHAPTERS.flatMap((chapter) =>
    (chapter.features ?? []).map((id) => [id, chapter.prestigeRequired])
  )
);

/** Доступен ли раздел при таком числе престижей. Незнакомый раздел — доступен всегда. */
export function isSectionUnlocked(section: PanelSectionId, prestigeCount: number): boolean {
  const required = SECTION_CHAPTER[section];
  return required === undefined || prestigeCount >= required;
}

/** Что от сценария нужно замкам первого забега. */
export type ScenarioGate = Pick<ScenarioState, 'completedIds' | 'unlockedAll' | 'waveNear'>;

/**
 * Открыт ли раздел С УЧЁТОМ первого забега (Scens/19, этап 1.1).
 *
 * Два замка подряд: глава (isSectionUnlocked) и — только при нуле престижей и без «открыть
 * всё» — шаг цепочки, который раздел открывает. Глава считается по уликам (chapterPrestigeOf),
 * поэтому ветеран на нулевом престиже с открытыми галактиками замка первого забега не увидит.
 */
export function isSectionOpen(section: PanelSectionId, prestigeCount: number, scenario: ScenarioGate): boolean {
  if (!isSectionUnlocked(section, prestigeCount)) return false;
  if (prestigeCount > 0 || scenario.unlockedAll) return true;
  return isSectionOpenInFirstRun(section, scenario.completedIds, scenario.waveNear);
}

/** Открыта ли вкладка каталога с учётом первого забега. Замок главы у вкладок — «Культура» (buildCategories.ts). */
export function isBuildCategoryOpen(
  category: BuildPanelCategory,
  prestigeCount: number,
  scenario: ScenarioGate,
): boolean {
  if (prestigeCount > 0 || scenario.unlockedAll) return true;
  return isBuildCategoryOpenInFirstRun(category, scenario.completedIds, scenario.waveNear);
}

/**
 * Невыполненные шаги ТЕКУЩЕЙ главы — ворота престижа (Scens/19, этап 0.3).
 *
 * Престиж — финал главы, а не порог по числу: пока её шаги не пройдены, перезапуск не
 * предлагается. Только шаги своей главы, а не всё доступное: игрок, дошедший до третьей главы
 * до появления ворот, не обязан возвращаться к шагам второй. Финал «дальше — через перезапуск»
 * закрывается самим престижем и воротами не считается.
 */
export function chapterStepsRemaining(prestigeCount: number, completedIds: readonly string[]): ScenarioStep[] {
  const chapter = currentChapter(prestigeCount);
  const done = new Set(completedIds);
  return SCENARIO.filter(
    (step) =>
      (step.prestigeRequired ?? 0) === chapter.prestigeRequired &&
      step.id !== CHAPTER_FINAL_STEP_ID &&
      !done.has(step.id),
  );
}

/**
 * Платит ли сейчас глава при престиже: `due` — да; `steps` — шаги не пройдены; `paid` — уже
 * заплатила в этом цикле вознесения; `idle` — база этого забега ещё ничего не производит.
 *
 * ПОЧЕМУ `idle` ТОЛЬКО ПОСЛЕ ВОЗНЕСЕНИЯ (аудит 12.2026, п. 45). Вознесение обнуляет список
 * оплаченных глав: семь пустых перезапусков подряд снова платили за семь глав и сами набирали
 * шесть престижей из требований вознесения. Шаги новый круг теперь тоже проходит заново
 * (bigplan 71), но часть закрывается сразу — уровень культуры вознесение не отбирает, — а сейвы,
 * вознёсшиеся раньше, помнят пройденное. В первом цикле пустой забег шагов не закроет.
 */
export type ChapterReward = 'due' | 'steps' | 'paid' | 'idle';

export function chapterReward(
  state: ChapterEvidence & Pick<GameState, 'scenario' | 'ascension'>,
): ChapterReward {
  const chapterPrestige = storyPrestigeOf(state);
  if (chapterStepsRemaining(chapterPrestige, state.scenario.completedIds).length > 0) return 'steps';
  if ((state.prestige.paidChapters ?? []).includes(currentChapter(chapterPrestige).number)) return 'paid';
  return state.ascension.ascensionCount > 0 && !hasOwnProduction(state) ? 'idle' : 'due';
}

/** Доступна ли возможность шапки (например, выбор карты) при таком числе престижей. */
export function isFeatureUnlocked(feature: ChapterFeature, prestigeCount: number): boolean {
  const required = FEATURE_CHAPTER[feature];
  return required === undefined || prestigeCount >= required;
}

/** Показывать ли демона при таком числе престижей. */
export function isDemonUnlocked(demon: DemonId, prestigeCount: number): boolean {
  const required = DEMON_CHAPTER[demon];
  return required === undefined || prestigeCount >= required;
}

/** Старшая видимая эра технологий при таком числе престижей. */
export function maxEraForPrestige(prestigeCount: number): number {
  return currentChapter(prestigeCount).maxEra;
}

/**
 * Видно ли здание в каталоге при таком числе престижей.
 *
 * Два замка, оба — «этого ещё нет», а не «это пока серое»:
 *   - здание вне дерева, приписанное главе (BUILDING_CHAPTER);
 *   - здание из технологии эры старше потолка главы. Без этого правила каталог показывал
 *     бы «Завод Космических Станций — требуется Космические станции», а такой технологии
 *     в дереве игрока нет, и подсказка вела в пустоту.
 */
export function isBuildingChapterVisible(buildingId: string, prestigeCount: number): boolean {
  const byChapter = BUILDING_CHAPTER[buildingId];
  if (byChapter !== undefined && prestigeCount < byChapter) return false;

  const cap = maxEraForPrestige(prestigeCount);
  for (const tech of Object.values(TECHNOLOGIES)) {
    if (tech.unlocks.buildings?.includes(buildingId) && tech.era > cap) return false;
  }
  return true;
}

/**
 * Улики прогресса, по которым глава считается для тех, кто дошёл до системы ДО того, как
 * появились главы (Scens/18, §5).
 *
 * Главы гейтят по числу престижей. Но на живом сервере есть игроки на нулевом престиже с
 * открытыми галактиками, платформами и флотом: после обновления они лишились бы разделов,
 * которыми уже пользуются, — и панелей, чтобы вернуться. Поэтому глава = МАКСИМУМ из
 * престижей и улик. Улика — то, чего новый игрок в запертой главе получить не может: закрыть
 * контракт без панели контрактов нельзя, поставить корабль без панели флота нельзя. Значит,
 * новым игрокам правило ничего не открывает раньше времени, а старым ничего не отбирает.
 */
export type ChapterEvidence = Pick<GameState, 'prestige'> &
  Partial<Pick<GameState, 'stats' | 'culture' | 'politics' | 'galaxies' | 'fleet' | 'megastructures' | 'research'>>;

/** Престиж главы, требуемый уликами: 0, если улик нет. */
export function chapterEvidencePrestige(state: ChapterEvidence): number {
  let evidence = 0;
  const seen = (required: number) => {
    if (required > evidence) evidence = required;
  };

  if ((state.stats?.contractsCompleted ?? 0) > 0) seen(SECTION_CHAPTER.market ?? 0);
  if ((state.culture?.currentLevel ?? 1) >= 2) seen(SECTION_CHAPTER.culture ?? 0);
  if ((state.politics?.activePolicies?.length ?? 0) > 0) seen(SECTION_CHAPTER.politics ?? 0);
  if ((state.galaxies?.unlockedGalaxies?.length ?? 0) >= 2 || (state.galaxies?.platforms?.length ?? 0) > 0) {
    seen(SECTION_CHAPTER.galaxies ?? 0);
  }
  if ((state.fleet?.ships?.length ?? 0) > 0) seen(SECTION_CHAPTER.fleet ?? 0);
  if (Object.values(state.megastructures?.built ?? {}).some((m) => m?.active)) {
    seen(SECTION_CHAPTER.megastructures ?? 0);
  }

  // Исследованная технология из эры выше потолка — улика той главы, где эта эра открывается.
  const researched = state.research?.technologies;
  if (researched) {
    for (const tech of Object.values(TECHNOLOGIES)) {
      if (!researched[tech.id]) continue;
      const chapter = CHAPTERS.find((c) => c.maxEra >= tech.era);
      if (chapter) seen(chapter.prestigeRequired);
    }
  }
  return evidence;
}

/** Число престижей, по которому считаются главы: настоящие престижи или улики — что больше. */
export function chapterPrestigeOf(state: ChapterEvidence): number {
  return Math.max(state.prestige.prestigeCount, chapterEvidencePrestige(state));
}

/**
 * Глава СЮЖЕТА: по ней идут цели, ворота престижа и плата за главу (bigplan 71).
 *
 * До вознесения — та же, что у разделов. После — только престижи нового круга: улики пожизненные
 * (сданные контракты, уровень культуры), и по ним игрок на пустом поле оказывался сразу в третьей
 * главе, а первые две вместе с их целями пропадали. Разделы по-прежнему открывает chapterPrestigeOf:
 * биржу и сейф у того, кто ими пользуется, круг не отбирает.
 */
export function storyPrestigeOf(state: StoryState): number {
  return (state.ascension?.ascensionCount ?? 0) > 0 ? state.prestige.prestigeCount : chapterPrestigeOf(state);
}

export type StoryState = ChapterEvidence & Partial<Pick<GameState, 'ascension'>>;

/** Селектор для панелей: `useGameStore(selectChapterPrestige)`. Возвращает число — снимок стабилен. */
export const selectChapterPrestige = (state: GameState): number => chapterPrestigeOf(state);

/** Текущая глава по числу престижей. Дальше последней — последняя. */
export function currentChapter(prestigeCount: number): Chapter {
  let chapter = CHAPTERS[0];
  for (const candidate of CHAPTERS) {
    if (prestigeCount >= candidate.prestigeRequired) chapter = candidate;
  }
  return chapter;
}

/**
 * Разделы, которые вознесение закроет до своих глав (bigplan 71): считается по тому, что после него
 * останется, — пожизненным контрактам и культуре. Игрок узнавал об этом, только потеряв «Флот» и
 * «Галактики» из меню.
 */
export function sectionsClosedByAscension(
  state: ChapterEvidence,
): { chapter: number; sections: PanelSectionId[] }[] {
  const before = chapterPrestigeOf(state);
  const after = chapterEvidencePrestige({ prestige: state.prestige, stats: state.stats, culture: state.culture });
  return CHAPTERS.filter((c) => c.sections.length > 0 && c.prestigeRequired > after && c.prestigeRequired <= before).map(
    (c) => ({ chapter: c.number, sections: c.sections }),
  );
}

/** Глава, которая откроется следующей, или `null` если открыты все. */
export function nextChapter(prestigeCount: number): Chapter | null {
  return CHAPTERS.find((chapter) => chapter.prestigeRequired > prestigeCount) ?? null;
}
