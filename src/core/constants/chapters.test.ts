/**
 * Главы (Scens/15, §5).
 *
 * Проверяется не «правильные ли номера», а свойства, нарушение которых игрок увидит
 * как сломанную игру: раздел, доступный раньше своей главы; глава без реплики; порог
 * вознесения, стоящий дальше последней главы (тогда последние забеги пусты).
 */
import { describe, it, expect } from 'vitest';
import {
  CHAPTERS,
  SECTION_CHAPTER,
  currentChapter,
  isSectionUnlocked,
  nextChapter,
} from './chapters';
import { BASE_ASCENSION_REQUIREMENTS } from './ascension';
import { availableScenarioSteps, currentScenarioStep, SCENARIO } from './scenario';

describe('структура глав', () => {
  it('номера и пороги строго возрастают', () => {
    for (let i = 1; i < CHAPTERS.length; i++) {
      expect(CHAPTERS[i].number).toBe(CHAPTERS[i - 1].number + 1);
      expect(CHAPTERS[i].prestigeRequired).toBeGreaterThan(CHAPTERS[i - 1].prestigeRequired);
    }
  });

  it('первая глава доступна с нуля престижей', () => {
    expect(CHAPTERS[0].prestigeRequired).toBe(0);
  });

  it('у каждой главы есть непустая реплика', () => {
    for (const chapter of CHAPTERS) {
      expect(chapter.line.trim().length).toBeGreaterThan(0);
    }
  });

  it('раздел открывается ровно одной главой', () => {
    const all = CHAPTERS.flatMap((chapter) => chapter.sections);
    expect(new Set(all).size).toBe(all.length);
  });

  it('порог вознесения не уходит дальше последней главы — иначе забеги пустые', () => {
    const lastChapter = CHAPTERS[CHAPTERS.length - 1];
    expect(BASE_ASCENSION_REQUIREMENTS.minPrestigeCount).toBeLessThanOrEqual(
      lastChapter.prestigeRequired
    );
  });
});

describe('доступность разделов', () => {
  it('рынка в первом забеге нет, во втором есть', () => {
    expect(isSectionUnlocked('market', 0)).toBe(false);
    expect(isSectionUnlocked('market', 1)).toBe(true);
  });

  it('строительство и исследования доступны всегда', () => {
    expect(isSectionUnlocked('build', 0)).toBe(true);
    expect(isSectionUnlocked('research', 0)).toBe(true);
    expect(isSectionUnlocked('help', 0)).toBe(true);
  });

  it('каждый раздел открывается не раньше своей главы и не позже', () => {
    for (const [section, required] of Object.entries(SECTION_CHAPTER)) {
      const id = section as Parameters<typeof isSectionUnlocked>[0];
      expect(isSectionUnlocked(id, required - 1)).toBe(false);
      expect(isSectionUnlocked(id, required)).toBe(true);
    }
  });
});

describe('текущая и следующая глава', () => {
  it('до первого престижа — первая глава', () => {
    expect(currentChapter(0).number).toBe(1);
  });

  it('за последней главой следующей нет', () => {
    const last = CHAPTERS[CHAPTERS.length - 1];
    expect(nextChapter(last.prestigeRequired)).toBeNull();
    expect(currentChapter(last.prestigeRequired + 50).number).toBe(last.number);
  });
});

describe('цепочка целей уважает главы', () => {
  it('в первом забеге не предлагается ни один шаг из запертого раздела', () => {
    for (const step of availableScenarioSteps(0)) {
      if (step.section) expect(isSectionUnlocked(step.section, 0)).toBe(true);
    }
  });

  it('запертый шаг не блокирует цепочку, а возвращается со своей главой', () => {
    // Всё, что доступно в первом забеге, выполнено — включая первый престиж.
    const doneInChapterOne = availableScenarioSteps(0).map((step) => step.id);
    expect(currentScenarioStep(0, doneInChapterOne)).toBeNull();

    const afterPrestige = currentScenarioStep(1, doneInChapterOne);
    expect(afterPrestige).not.toBeNull();
    expect(afterPrestige!.prestigeRequired).toBe(1);
  });

  it('к последней главе доступны все шаги', () => {
    const last = CHAPTERS[CHAPTERS.length - 1];
    expect(availableScenarioSteps(last.prestigeRequired)).toHaveLength(SCENARIO.length);
  });
});

/*
 * ── Сценарий 2.0 (Scens/16): интерфейс согласован с главами ──────────────────
 *
 * Каждая проверка ниже отвечает на конкретную дыру, которую игрок видел как «а почему это
 * есть, а того нет?». Проверяется смысл, а не форма: тест краснеет, если кто-то вернёт
 * шаг цепочки в запертый раздел, поднимет цену переработки выше бюджета первых шагов
 * или покажет технологию из эры, до которой глава не дошла.
 */
import { STARTER_QUESTS, isQuestVisible } from './quests';
import { TECHNOLOGIES } from './technologies';
import { isBuildingChapterVisible, isDemonUnlocked, isFeatureUnlocked, maxEraForPrestige } from './chapters';
import { ARCHIVE_FRAGMENTS } from '../icarus/archive';
import { GAME_ENDINGS } from './megastructures';

describe('главы и остальной интерфейс', () => {
  it('каждый шаг цепочки ведёт в раздел, открытый в его же главе', () => {
    for (const step of SCENARIO) {
      if (!step.section) continue;
      expect(
        isSectionUnlocked(step.section, step.prestigeRequired ?? 0),
        `${step.id} → ${step.section}`
      ).toBe(true);
    }
  });

  it('потолок эр не убывает по главам и к последней доходит до девятой', () => {
    let previous = 0;
    for (const chapter of CHAPTERS) {
      expect(chapter.maxEra, `глава ${chapter.number}`).toBeGreaterThanOrEqual(previous);
      previous = chapter.maxEra;
    }
    expect(previous).toBe(Math.max(...Object.values(TECHNOLOGIES).map((t) => t.era)));
  });

  it('в первом забеге видны только эры выживания, космос и мегаструктуры скрыты', () => {
    expect(maxEraForPrestige(0)).toBeLessThan(TECHNOLOGIES.rocket_science.era);
    // Электроника (третья эра) — потолок первой главы; военная (четвёртая) — со второй.
    expect(maxEraForPrestige(0)).toBeGreaterThanOrEqual(TECHNOLOGIES.automation.era);
    expect(maxEraForPrestige(0)).toBeLessThan(TECHNOLOGIES.defense_systems.era);
    expect(maxEraForPrestige(SECTION_CHAPTER.market!)).toBeGreaterThanOrEqual(TECHNOLOGIES.defense_systems.era);
    // Флот собирается из кораблей пятой эры: к его главе эра должна быть открыта.
    const fleetChapter = SECTION_CHAPTER.fleet!;
    expect(maxEraForPrestige(fleetChapter)).toBeGreaterThanOrEqual(TECHNOLOGIES.spaceships.era);
    // Мегаструктуры отпирает седьмая эра — она приходит вместе со своим разделом.
    const megaChapter = SECTION_CHAPTER.megastructures!;
    expect(maxEraForPrestige(megaChapter)).toBeGreaterThanOrEqual(TECHNOLOGIES.megastructures.era);
  });

  it('здание из запертой эры не показывается, а стартовые здания видны всегда', () => {
    expect(isBuildingChapterVisible('space_station_factory_mk1', 0)).toBe(false);
    expect(isBuildingChapterVisible('miner_mk1', 0)).toBe(true);
    expect(isBuildingChapterVisible('turret_mk1', 0)).toBe(true);
    // Политический центр производит влияние, тратить которое можно только с политиками.
    expect(isBuildingChapterVisible('political_center_mk1', SECTION_CHAPTER.politics! - 1)).toBe(false);
    expect(isBuildingChapterVisible('political_center_mk1', SECTION_CHAPTER.politics!)).toBe(true);
  });

  it('демоны-торговцы появляются вместе с биржей, остальные — сразу', () => {
    const marketChapter = SECTION_CHAPTER.market!;
    expect(isDemonUnlocked('smart_broker', marketChapter - 1)).toBe(false);
    expect(isDemonUnlocked('smart_broker', marketChapter)).toBe(true);
    expect(isDemonUnlocked('supplier', 0)).toBe(false);
    expect(isDemonUnlocked('overclocker', 0)).toBe(true);
  });

  it('другие планеты открываются той же главой, что и галактики', () => {
    const galaxiesChapter = SECTION_CHAPTER.galaxies!;
    expect(isFeatureUnlocked('maps', galaxiesChapter - 1)).toBe(false);
    expect(isFeatureUnlocked('maps', galaxiesChapter)).toBe(true);
  });

  it('поручение про систему видно не раньше, чем сама система', () => {
    const sectionOfTarget: Record<string, keyof typeof SECTION_CHAPTER> = {
      market_sale: 'market',
      galaxy_2_gas_giants: 'galaxies',
      platform: 'platforms',
      ship: 'fleet',
    };
    for (const quest of STARTER_QUESTS) {
      const section = sectionOfTarget[quest.target];
      if (!section) continue;
      const required = SECTION_CHAPTER[section]!;
      expect(isQuestVisible(quest, required - 1), quest.id).toBe(false);
      expect(isQuestVisible(quest, required), quest.id).toBe(true);
    }
  });

  it('очков за шаги до «исследования» хватает на переработку — иначе цепочка объявляет проблему без решения', () => {
    const steps = availableScenarioSteps(0);
    const researchIndex = steps.findIndex((s) => s.id === 'research');
    expect(researchIndex).toBeGreaterThan(0);
    const fromSteps = steps
      .slice(0, researchIndex)
      .reduce((sum, s) => sum + (s.reward?.researchPoints ?? 0), 0);
    // Только шаги: награду поручений забирают кнопкой в другой панели, и на неё нельзя
    // рассчитывать у того, кто эту панель ещё не открыл (Scens/18, §2).
    expect(fromSteps).toBeGreaterThanOrEqual(TECHNOLOGIES.basic_processing.cost);
    // И «получить сталь» стоит ПОСЛЕ исследования переработки.
    expect(steps.findIndex((s) => s.id === 'processing')).toBeGreaterThan(researchIndex);
  });

  it('у каждой главы есть свой фрагмент архива — глава без сюжета это пустой забег', () => {
    // Первая глава — исключение: её фрагменты падают за вехи забега (здания, технологии,
    // торговец), а не за престиж, и проверяются тестом archive.test.ts.
    for (const chapter of CHAPTERS.filter((c) => c.prestigeRequired > 0)) {
      const state = {
        prestige: { prestigeCount: chapter.prestigeRequired },
        grid: { tiles: {} },
        research: { technologies: {} },
        artifacts: { discovered: [] },
        megastructures: { built: {} },
        npcTrader: { met: false },
        ascension: { ascensionCount: 0 },
      } as unknown as import('../gameTypes').GameState;
      const before = {
        ...state,
        prestige: { prestigeCount: chapter.prestigeRequired - 1 },
      } as unknown as import('../gameTypes').GameState;
      const unlockedNow = ARCHIVE_FRAGMENTS.filter((f) => f.when(state));
      const unlockedBefore = ARCHIVE_FRAGMENTS.filter((f) => f.when(before));
      expect(unlockedNow.length, `глава ${chapter.number}`).toBeGreaterThan(unlockedBefore.length);
    }
  });

  it('у каждой концовки есть эпилог, и он не повторяет описание', () => {
    for (const ending of Object.values(GAME_ENDINGS)) {
      expect(ending.epilogue, ending.id).toBeTruthy();
      expect(ending.epilogue).not.toBe(ending.description);
    }
  });
});


/*
 * ── Глава по уликам (Scens/18, §5) ─────────────────────────────────────────
 *
 * Свойство: новый игрок без улик получает ровно свои престижи; старый игрок с системой,
 * которой он уже пользовался, не теряет её. Улика — то, чего в запертой главе получить нельзя.
 */
import { chapterEvidencePrestige, chapterPrestigeOf } from './chapters';

function evidence(partial: Record<string, unknown>, prestigeCount = 0) {
  return { prestige: { prestigeCount }, ...partial } as unknown as Parameters<typeof chapterPrestigeOf>[0];
}

describe('глава по уликам', () => {
  it('без улик — ровно число престижей', () => {
    expect(chapterPrestigeOf(evidence({}, 0))).toBe(0);
    expect(chapterPrestigeOf(evidence({}, 2))).toBe(2);
  });

  it('закрытый контракт открывает главу биржи, корабль — главу флота, мегаструктура — последнюю', () => {
    expect(chapterEvidencePrestige(evidence({ stats: { contractsCompleted: 1 } }))).toBe(SECTION_CHAPTER.market);
    expect(chapterEvidencePrestige(evidence({ fleet: { ships: [{}] } }))).toBe(SECTION_CHAPTER.fleet);
    expect(chapterEvidencePrestige(evidence({ megastructures: { built: { dyson_sphere: { active: true } } } }))).toBe(
      SECTION_CHAPTER.megastructures,
    );
  });

  it('вторая галактика или платформа — глава экспансии, и она не сбивается меньшим престижем', () => {
    const state = evidence({ galaxies: { unlockedGalaxies: ['a', 'b'], platforms: [] } }, 1);
    expect(chapterPrestigeOf(state)).toBe(SECTION_CHAPTER.galaxies);
  });

  it('исследованная технология из запертой эры — улика её главы', () => {
    const era7 = Object.values(TECHNOLOGIES).find((t) => t.era === 7)!;
    expect(chapterEvidencePrestige(evidence({ research: { technologies: { [era7.id]: true } } }))).toBe(
      SECTION_CHAPTER.megastructures,
    );
    // Стартовая технология — не улика.
    expect(chapterEvidencePrestige(evidence({ research: { technologies: { basic_mining: true } } }))).toBe(0);
  });

  it('культура второго уровня и активная политика — свои главы', () => {
    expect(chapterEvidencePrestige(evidence({ culture: { currentLevel: 2 } }))).toBe(SECTION_CHAPTER.culture);
    expect(chapterEvidencePrestige(evidence({ politics: { activePolicies: ['x'] } }))).toBe(SECTION_CHAPTER.politics);
  });
});
