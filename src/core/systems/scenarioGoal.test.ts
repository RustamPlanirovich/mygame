/**
 * Карточка цели говорит, что сделать, сколько уже есть и чего не хватает, а когда глава кончилась —
 * куда дальше (bigplan 71).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import { CHAPTERS, chapterStepsRemaining } from '../constants/chapters';
import { CHAPTER_FINAL_STEP_ID, SCENARIO, SCENARIO_IDS, getScenarioStep } from '../constants/scenario';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { TECHNOLOGIES } from '../constants/technologies';
import type { GameState, TechnologyId } from '../gameTypes';
import { D } from '../math/format';
import { STEPS_WITH_TASK, chapterIntro, chapterOpens, restartOpens, scenarioGoal, stepTask } from './scenarioGoal';

const S = () => useGameStore.getState();
const set = (patch: (s: GameState) => Partial<GameState>) => useGameStore.setState(patch(S()));
const stock = (amounts: Record<string, number>) =>
  set((s) => ({
    resources: {
      ...s.resources,
      ...Object.fromEntries(
        Object.entries(amounts).map(([id, n]) => [id, { ...s.resources[id as keyof GameState['resources']], amount: D(n) }]),
      ),
    },
  }));
const done = (completedIds: string[], prestigeCount = 0, extra: Partial<GameState['prestige']> = {}) =>
  set((s) => ({
    scenario: { ...s.scenario, completedIds },
    prestige: { ...s.prestige, prestigeCount, ...extra },
  }));
const stepsUpTo = (prestige: number) => SCENARIO.filter((s) => (s.prestigeRequired ?? 0) <= prestige).map((s) => s.id);
/** Разделитель тысяч — неразрывный пробел: в ожиданиях пишем обычный. */
const plainSpaces = (text: string) => text.replace(/\s/g, ' ');
const task = (id: string) => plainSpaces(stepTask(getScenarioStep(id)!, S()));

beforeEach(() => S().resetGame());

describe('задание шага', () => {
  it('есть у каждого шага, кроме финала главы: его говорит карточка перезапуска', () => {
    expect([...STEPS_WITH_TASK].sort()).toEqual(SCENARIO_IDS.filter((id) => id !== CHAPTER_FINAL_STEP_ID).sort());
    for (const id of STEPS_WITH_TASK) {
      expect(task(id), id).not.toBe(getScenarioStep(id)!.title);
      expect(task(id), id).not.toMatch(/undefined|NaN|_mk/);
    }
  });

  it('считает, где есть что считать', () => {
    set((s) => ({ grid: { ...s.grid, tiles: { '1,1': 'generator_mk1', '2,1': 'miner_mk1' }, tileLevels: { '1,1': 2 } } }));
    expect(task('chains')).toBe('Поставьте пять зданий: сейчас 2');
    expect(task('scale')).toBe('Доведите станцию до 30 зданий: сейчас 2');
    expect(task('levels')).toContain('сейчас 2');
  });

  it('называет, чего не хватает на здание, и молчит, когда хватает', () => {
    stock({ steel: 7, energy: 450 });
    set((s) => ({ currency: { ...s.currency, credits: D(700) } }));
    expect(task('defense')).toBe('Поставьте турель у базы: не хватает — Сталь 5, Кредиты 500');
    stock({ steel: 12, energy: 450 });
    set((s) => ({ currency: { ...s.currency, credits: D(1200) } }));
    expect(task('defense')).toBe('Поставьте турель у базы');
  });

  it('глава 6: чего не хватает на первый корабль', () => {
    set((s) => ({ currency: { ...s.currency, credits: D(2000) } }));
    stock({ steel: 100 });
    expect(task('fleet')).toBe('Постройте корабль «Истребитель»: не хватает — Кредиты 3 000, Оружие 5, Реактивный двигатель 2');
  });

  it('глава 3: пока культуры нет — что надо на библиотеку, потом счётчик', () => {
    expect(task('culture')).toMatch(/^Поставьте библиотеку: не хватает — .*Пластик 40/);
    set((s) => ({ culture: { ...s.culture, culture: D(250), culturePerSecond: D(2) } }));
    expect(task('culture')).toBe('Поднимите культуру до второго уровня: 250 из 1 000');
  });
});

describe('тексты шагов называют то, что есть в игре', () => {
  const openedBy = (tech: TechnologyId, building: string) => TECHNOLOGIES[tech].unlocks.buildings?.includes(building);
  const nameOf = (id: string) => BUILDINGS_WITH_PROXIMITY.find((b) => b.id === id)!.name;

  it('путь к пластику', () => {
    const { why } = getScenarioStep('culture')!;
    for (const id of ['gas_exploration', 'oil_drilling', 'advanced_processing'] as TechnologyId[]) expect(why).toContain(`«${TECHNOLOGIES[id].name}»`);
    expect(openedBy('oil_drilling', 'oil_well_mk1')).toBe(true);
    expect(openedBy('advanced_processing', 'oil_refinery_mk1')).toBe(true);
  });

  it('оружие и двигатели для первого корабля', () => {
    const { why } = getScenarioStep('fleet')!;
    for (const [tech, building] of [['advanced_weapons', 'weapon_factory_mk1'], ['rocket_science', 'jet_engine_factory_mk1']] as const) {
      expect(why).toContain(`«${TECHNOLOGIES[tech].name}»`);
      expect(why).toContain(`«${nameOf(building)}»`);
      expect(openedBy(tech, building)).toBe(true);
    }
  });
});

describe('карточка цели', () => {
  it('ведёт по шагам своей главы и считает их', () => {
    const goal = scenarioGoal(S());
    expect(goal).toMatchObject({ kind: 'step', stepId: 'energy', chapter: 1, done: 0, total: chapterStepsRemaining(0, []).length });
    done(['energy', ...stepsUpTo(0).filter((id) => id === 'mining')]);
    expect(scenarioGoal(S())).toMatchObject({ stepId: 'chains', done: 2 });
  });

  it('глава пройдена — зовёт в «Престиж» и говорит, что откроется', () => {
    done(stepsUpTo(0).filter((id) => id !== CHAPTER_FINAL_STEP_ID));
    const goal = scenarioGoal(S());
    expect(goal).toMatchObject({ kind: 'restart', section: 'prestige', task: 'Глава 1 пройдена. Дальше — перезапуск' });
    expect(goal.why).toContain('Перезапуск откроет главу 2 «Мы не одни»: Рынок, Финансы, Чат');
    expect(goal.reward).toBeTruthy();
    expect(restartOpens(S())).toMatch(/^Откроется глава 2 «Мы не одни»: Рынок/);
  });

  it('ветерану, чью главу дали улики, честно говорит, сколько перезапусков осталось', () => {
    done(stepsUpTo(2), 1);
    set((s) => ({ culture: { ...s.culture, currentLevel: 4 } }));
    expect(scenarioGoal(S()).why).toMatch(/^2 перезапуска откроют главу 4 «Блок управления»/);
  });

  it('после последней главы цель — вознесение с числом', () => {
    done(SCENARIO_IDS, 6, { lifetimeQuantumPoints: 12_345 });
    const goal = scenarioGoal(S());
    expect(goal.kind).toBe('ascension');
    // Зачисленные 12 345 и 3 за пройденную главу, которые дал бы престиж сейчас (bigplan 72).
    expect(plainSpaces(goal.task)).toBe('Вознесение: 12 348 из 100 000 QP');
    expect(goal.why).toContain('мегаструктур 0 из 4');
    expect(restartOpens(S())).toBeNull();

    done(SCENARIO_IDS, 6, { lifetimeQuantumPoints: 100_000 });
    expect(scenarioGoal(S()).task).toBe('Вознесение: мегаструктур 0 из 4');
  });
});

describe('окно новой главы', () => {
  it('у каждой главы есть что сказать об открытом', () => {
    for (const chapter of CHAPTERS.slice(1)) expect(chapterOpens(chapter, S().buildings), chapter.title).toBeTruthy();
    expect(chapterOpens(CHAPTERS[4], S().buildings)).toBe('Галактики, Платформы, Логистика, Артефакты, выбор планеты, новые технологии');
    expect(chapterOpens(CHAPTERS[3], S().buildings)).toBe('Политика, «Политический Центр v1»');
  });

  it('появляется после престижа, открывшего главу, и закрывается один раз', () => {
    expect(chapterIntro(S())).toBeNull();
    done(stepsUpTo(0));
    set((s) => ({ currency: { ...s.currency, credits: D(5e6) } }));
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(1);
    expect(chapterIntro(S())).toMatchObject({ title: 'Глава 2. Мы не одни' });
    expect(scenarioGoal(S()).stepId).toBe('market');
    S().dismissChapterIntro();
    expect(chapterIntro(S())).toBeNull();
  });

  it('перезапуск без новой главы проходит без окна', () => {
    done(SCENARIO_IDS, 6);
    set((s) => ({ currency: { ...s.currency, credits: D(5e6) } }));
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(7);
    expect(chapterIntro(S())).toBeNull();
  });
});
