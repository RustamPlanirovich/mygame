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
