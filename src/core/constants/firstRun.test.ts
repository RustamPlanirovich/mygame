/**
 * Первый забег: разделы открываются шагами цепочки (Scens/19, этап 1.1), престиж — финалом
 * главы (этап 0.3).
 *
 * Главная проверка — таблица из Scens/19 §1 как тест, а не как документ: на каждом шаге первого
 * забега раздел и вкладка каталога, куда шаг ведёт, уже открыты. Красным она становится, если
 * раздел переедет в `opens` более позднего шага, чем тот, что в него ведёт.
 */
import { describe, expect, it } from 'vitest';
import {
  CHAPTER_FINAL_STEP_ID,
  FIRST_RUN_CATEGORY_STEP,
  FIRST_RUN_SECTION_STEP,
  SCENARIO,
  availableScenarioSteps,
  isSectionOpenInFirstRun,
} from './scenario';
import { chapterStepsRemaining, isBuildCategoryOpen, isSectionOpen } from './chapters';

const firstRun = availableScenarioSteps(0);
const gate = (completedIds: string[], unlockedAll = false) => ({ completedIds, unlockedAll });

describe('разделы первого забега открываются шагами', () => {
  it('на каждом шаге раздел и вкладка, куда он ведёт, уже открыты', () => {
    for (let i = 0; i < firstRun.length; i++) {
      const step = firstRun[i];
      const done = firstRun.slice(0, i).map((s) => s.id);
      if (step.section) {
        expect(isSectionOpen(step.section, 0, gate(done)), `${step.id} → ${step.section}`).toBe(true);
      }
      if (step.buildCategory) {
        expect(isBuildCategoryOpen(step.buildCategory, 0, gate(done)), `${step.id} → ${step.buildCategory}`).toBe(true);
      }
    }
  });

  it('раздел из будущего шага на старте закрыт, а стройка и инспектор открыты всегда', () => {
    expect(isSectionOpen('research', 0, gate([]))).toBe(false);
    expect(isSectionOpen('prestige', 0, gate([]))).toBe(false);
    expect(isSectionOpen('build', 0, gate([]))).toBe(true);
    expect(isSectionOpen('inspector', 0, gate([]))).toBe(true);
    expect(isBuildCategoryOpen('energy', 0, gate([]))).toBe(true);
    expect(isBuildCategoryOpen('defense', 0, gate([]))).toBe(false);
  });

  it('текущий шаг открывает свой раздел ДО выполнения — панель нужна, чтобы шаг закрыть', () => {
    const before = firstRun.findIndex((s) => s.id === 'research');
    const done = firstRun.slice(0, before).map((s) => s.id);
    expect(isSectionOpenInFirstRun('research', done)).toBe(true);
    expect(isSectionOpenInFirstRun('research', done.slice(0, -1))).toBe(false);
  });

  it('«открыть всё» и любая следующая глава снимают замок, но не замок главы', () => {
    expect(isSectionOpen('research', 0, gate([], true))).toBe(true);
    expect(isSectionOpen('research', 1, gate([]))).toBe(true);
    // Замок главы остаётся: биржа — вторая глава, «открыть всё» её не открывает.
    expect(isSectionOpen('market', 0, gate([], true))).toBe(false);
  });

  it('к концу цепочки первого забега открыто всё, что она запирает', () => {
    const all = firstRun.map((s) => s.id);
    for (const section of Object.keys(FIRST_RUN_SECTION_STEP)) {
      expect(isSectionOpen(section as never, 0, gate(all)), section).toBe(true);
    }
    for (const category of Object.keys(FIRST_RUN_CATEGORY_STEP)) {
      expect(isBuildCategoryOpen(category as never, 0, gate(all)), category).toBe(true);
    }
  });

  it('opens есть только у шагов первого забега: позже замка нет, и запись была бы мёртвой', () => {
    for (const step of SCENARIO) {
      if (step.opens) expect(step.prestigeRequired ?? 0, step.id).toBe(0);
    }
  });
});

describe('ворота главы', () => {
  it('в первой главе остаются все её шаги, кроме финала; после них — ничего', () => {
    const remaining = chapterStepsRemaining(0, []);
    expect(remaining.map((s) => s.id)).toEqual(firstRun.filter((s) => s.id !== CHAPTER_FINAL_STEP_ID).map((s) => s.id));
    expect(chapterStepsRemaining(0, firstRun.map((s) => s.id))).toHaveLength(0);
  });

  it('во второй главе считаются только её шаги — без долгов первой', () => {
    const ids = chapterStepsRemaining(1, []).map((s) => s.id);
    expect(ids).toEqual(['market', 'contracts']);
  });

  it('пройденный шаг главы из ворот уходит; за последней главой ворота — её же шаг', () => {
    const last = chapterStepsRemaining(6, []).map((s) => s.id);
    expect(last).toEqual(['mega_orbit', 'mega_blueprint', 'mega_first', 'mega_quarter', 'mega_half', 'mega_three_quarters', 'megastructure']);
    expect(chapterStepsRemaining(6, last.slice(0, -1)).map((s) => s.id)).toEqual(['megastructure']);
    expect(chapterStepsRemaining(6, last)).toHaveLength(0);
    // Бесконечность (вознесение) главой не считается: считаются ворота последней главы.
    expect(chapterStepsRemaining(99, last)).toHaveLength(0);
  });
});
