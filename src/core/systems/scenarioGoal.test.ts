/**
 * Карточка цели говорит, что сделать, сколько уже есть и чего не хватает, а когда глава кончилась —
 * куда дальше (bigplan 71).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import { CHAPTERS, chapterStepsRemaining } from '../constants/chapters';
import { CHAPTER_FINAL_STEP_ID, SCENARIO, SCENARIO_IDS, getScenarioStep, isStepAnswered } from '../constants/scenario';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { TECHNOLOGIES } from '../constants/technologies';
import type { GameState, Ship, TechnologyId } from '../gameTypes';
import { MAP_DEFINITIONS } from '../constants/maps';
import { MEGASTRUCTURES } from '../constants/megastructures';
import { D } from '../math/format';
import { megastructurePrice } from './megastructureFunding';
import { STEPS_WITH_TASK, chapterIntro, chapterOpens, restartOpens, scenarioGoal, stepAim, stepTask } from './scenarioGoal';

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
    stock({ energy: 450 });
    set((s) => ({ grid: { ...s.grid, tiles: { '1,1': 'generator_mk1', '2,1': 'miner_mk1' }, tileLevels: { '1,1': 2 }, deposits: {} } }));
    expect(task('chains')).toBe('Поставьте пять зданий: сейчас 2');
    expect(task('scale')).toBe('Доведите станцию до 30 зданий: сейчас 2');
    expect(task('levels')).toContain('сейчас 2');
  });

  it('пять зданий без сборщика углерода — ещё не всё: сталь без него не сварить (bigplan 77)', () => {
    stock({ energy: 450 });
    const five = (last: string) =>
      set((s) => ({
        grid: { ...s.grid, tiles: { a: 'generator_mk1', b: 'generator_mk1', c: 'miner_mk1', d: 'miner_mk1', e: last }, deposits: { '9,9': 'carbon' }, depositReserves: {} },
      }));
    const passed = () => getScenarioStep('chains')!.check(S());
    five('miner_mk1');
    set((s) => ({ currency: { ...s.currency, credits: D(1e5) } }));
    expect(task('chains')).toBe('Поставьте сборщик углерода');
    expect(passed()).toBe(false);
    five('carbon_harvester_mk1');
    expect(passed()).toBe(true);
    // Жилы под него нет — требовать нечего.
    five('miner_mk1');
    set((s) => ({ grid: { ...s.grid, deposits: {} } }));
    expect(passed()).toBe(true);
  });

  it('называет, с чего начать, и молчит, когда хватает', () => {
    done(SCENARIO_IDS.slice(0, SCENARIO_IDS.indexOf('defense')));
    stock({ steel: 7, energy: 450 });
    set((s) => ({
      currency: { ...s.currency, credits: D(700) },
      research: { ...s.research, technologies: { ...s.research.technologies, basic_processing: true } },
    }));
    expect(task('defense')).toBe('Поставьте турель у базы. Сначала поставьте «Плавильня: Сталь»: даёт «Сталь», нужно ещё 5');
    stock({ steel: 12, energy: 450 });
    set((s) => ({ currency: { ...s.currency, credits: D(1200) } }));
    expect(task('defense')).toBe('Поставьте турель у базы');
  });

  it('глава 6: чего не хватает на первый корабль', () => {
    set((s) => ({ currency: { ...s.currency, credits: D(2000) } }));
    stock({ steel: 100 });
    done(stepsUpTo(4), 5);
    const plan = stepAim(getScenarioStep('fleet')!, S()).plan!.map((step) => plainSpaces(step.text));
    expect(plan).toEqual([
      expect.stringMatching(/^Изучите «Продвинутое оружие» ради «Оружие» 5, до неё ещё/),
      expect.stringMatching(/^Изучите «Ракетная техника» ради «Реактивный двигатель» 2, до неё ещё/),
      expect.stringMatching(/не хватает 3 000 ₡|«Поручениях»/),
    ]);
  });

  describe('глава 6: бой и охрана (bigplan 72)', () => {
    const fighter = (over: Partial<Ship> = {}) =>
      ({ id: 's1', type: 'fighter', name: 'Истребитель', status: 'idle', hp: D(100), maxHp: D(100), dps: D(15), ...over }) as Ship;
    const fleet = (ships: Ship[], autoDefend = true) => set((s) => ({ fleet: { ...s.fleet, ships, autoDefend } }));
    const planet = (currentMapId: string) => set((s) => ({ maps: { ...s.maps, currentMapId: currentMapId as never } }));
    const learn = (...ids: TechnologyId[]) =>
      set((s) => ({ research: { ...s.research, technologies: { ...s.research.technologies, ...Object.fromEntries(ids.map((id) => [id, true])) } } }));

    it('бой: говорит, чего ждать или что включить', () => {
      planet('map_crash_site');
      fleet([]);
      expect(task('fleet_battle')).toMatch(/^Постройте корабль/);
      fleet([fighter()]);
      expect(task('fleet_battle')).toBe('Дождитесь волны: корабль встретит её сам');
      fleet([fighter()], false);
      expect(task('fleet_battle')).toBe('Включите «Автозащиту» или приставьте корабль к базе');
      fleet([fighter({ assignedTo: 'main_base', status: 'defending' })], false);
      expect(task('fleet_battle')).toBe('Дождитесь волны: корабль встретит её сам');
      fleet([fighter({ status: 'repairing' })]);
      expect(task('fleet_battle')).toMatch(/^Корабль в доке/);
      fleet([fighter({ inBattle: true })]);
      expect(task('fleet_battle')).toMatch(/^Идёт бой/);
    });

    it('на мирной планете волн у базы нет — ведёт к платформе', () => {
      planet(MAP_DEFINITIONS.find((m) => m.modifiers.includes('peaceful'))!.id);
      fleet([fighter()]);
      done(stepsUpTo(4).concat('fleet'), 5);
      expect(scenarioGoal(S())).toMatchObject({ stepId: 'fleet_battle', section: 'research' });
      learn('defense_systems');
      expect(scenarioGoal(S()).section).toBe('platforms');
    });

    it('охрана: технология, платформа с её ценой, потом караван', () => {
      planet('map_crash_site');
      fleet([fighter()]);
      set(() => ({ currency: { credits: D(20_000), influence: D(300), researchPoints: D(40_000) } }));
      expect(task('fleet_escort')).toMatch(/^Изучите «Защитные системы» для платформы, до неё ещё \d технолог\S+: очков исследований 40 000 из 113 050$/);
      learn('defense_systems');
      done(stepsUpTo(4), 5);
      expect(task('fleet_escort')).toMatch(/^Постройте платформу\. Сначала (продайте лишнее на «Рынке»: не хватает 30 000 ₡|заберите награды)/);
      set((s) => ({ galaxies: { ...s.galaxies, platforms: [{ id: 'p1' }] as never } }));
      expect(task('fleet_escort')).toBe('Отправьте караван с кораблём охраны');
      fleet([]);
      expect(task('fleet_escort')).toMatch(/^Постройте корабль/);
    });
  });

  it('глава 7: путь до технологии считает всю ветку, взносы — вниз (bigplan 72)', () => {
    set((s) => ({ currency: { ...s.currency, researchPoints: D(1_000) } }));
    expect(task('mega_orbit')).toMatch(/^Изучите «Космические станции», до неё ещё \d+ технолог\S+: очков исследований 1 000 из 953 050$/);
    set((s) => ({
      research: { ...s.research, technologies: Object.fromEntries(Object.keys(s.research.technologies).map((id) => [id, id !== 'megastructures'])) as never },
      currency: { ...s.currency, researchPoints: D(TECHNOLOGIES.megastructures.cost) },
    }));
    expect(task('mega_blueprint')).toBe('Изучите «Мегаструктуры» — очков хватает');
    const price = megastructurePrice('dyson_sphere');
    // Всё внесено, а сталь — без тонны четверть: веху держит она, и «25 %» писать нельзя (bigplan 73).
    const funds = { ...price, steel: price.steel!.mul(0.25).sub(100) };
    set((s) => ({ megastructures: { ...s.megastructures, funds: { dyson_sphere: funds } } }));
    expect(task('mega_quarter')).toMatch(/ 24[.,]9\s?%$/);
    set((s) => ({ megastructures: { ...s.megastructures, constructionQueue: [{ megastructureId: 'ring_world' }] as never } }));
    expect(task('megastructure')).toMatch(/^Внесите всё на Сферу Дайсона/);
    set((s) => ({ megastructures: { ...s.megastructures, constructionQueue: [{ megastructureId: 'dyson_sphere' }] as never } }));
    expect(task('megastructure')).toBe('Дождитесь Сферы Дайсона: она строится');
  });

  it('глава 3: пока библиотеки нет — что на неё нужно, потом счётчик со сроком и другие слова (bigplan 77)', () => {
    done(stepsUpTo(1), 2);
    const goal = () => scenarioGoal(S());
    expect(stepAim(getScenarioStep('culture')!, S()).plan!.some((step) => step.text.includes('«Пластик» 40'))).toBe(true);
    expect(goal()).toMatchObject({ stepId: 'culture', section: 'build' });
    set((s) => ({ grid: { ...s.grid, tiles: { '1,1': 'library_mk1' } }, culture: { ...s.culture, culture: D(250), culturePerSecond: D(2) } }));
    expect(task('culture')).toBe('Поднимите культуру до второго уровня: 250 из 1 000 — ещё 6 мин');
    expect(goal()).toMatchObject({ section: 'culture', where: 'Панель «Культура»' });
    expect(goal().why).toContain('Библиотека копит культуру сама');
    // Построена, но выключена: сказать об этом, а не показывать стоящий счётчик.
    set((s) => ({ grid: { ...s.grid, tileDisabled: { '1,1': true } }, culture: { ...s.culture, culturePerSecond: D(0) } }));
    expect(task('culture')).toContain('Сначала включите «Библиотека»');
  });

  it('контракт без своей станции: другие слова и порядок дел, а не «сдайте контракт» (bigplan 77)', () => {
    done(stepsUpTo(0).concat('market'), 1);
    const goal = scenarioGoal(S());
    expect(goal).toMatchObject({ stepId: 'contracts', section: 'build' });
    expect(goal.brief).toMatch(/^Запустите добычу и переработку: пик/);
    expect(goal.why).toContain('работающая станция');
    expect(goal.why).not.toBe(getScenarioStep('contracts')!.why);
    set((s) => ({ prestige: { ...s.prestige, runPeakValuePerSec: D(1e6) } }));
    expect(scenarioGoal(S())).toMatchObject({ task: 'Сдайте один контракт', section: 'market', why: getScenarioStep('contracts')!.why });
  });

  it('политика: называет цену самой доступной, а без влияния ведёт за ним', () => {
    done(stepsUpTo(2), 3);
    set((s) => ({ currency: { ...s.currency, influence: D(22) } }));
    expect(task('politics')).toBe('Примите одну политику: самая доступная стоит 80 влияния. Сначала сдайте контракт: влияния 22 из 80');
    set((s) => ({ currency: { ...s.currency, influence: D(500) } }));
    expect(task('politics')).toBe('Примите одну политику');
  });

  it('первая подпрограмма: пока ни одна не открыта, говорит, чего ждать', () => {
    expect(task('automation')).toBe('Включите любую подпрограмму ИКАРа. Сначала поставьте десять зданий: откроется «Аналитик», сейчас 0 из 10');
    set((s) => ({ stats: { ...s.stats, mastery: { ...s.stats.mastery, buildingsPlaced: 10 } } }));
    expect(task('automation')).toBe('Включите любую подпрограмму ИКАРа');
  });

  it('засчитывает достроенное, а ответом на шаг считает и заложенное (bigplan 77)', () => {
    const job = (buildingId: string) => ({ kind: 'build' as const, buildingId, startedAt: Date.now(), duration: 9000 });
    for (const [id, building] of [['energy', 'generator_mk1'], ['mining', 'miner_mk1'], ['defense', 'turret_mk1'], ['storage', 'warehouse_mk1']]) {
      const step = getScenarioStep(id)!;
      set((s) => ({ grid: { ...s.grid, tiles: { '1,1': building }, tileJobs: { '1,1': job(building) } } }));
      expect(step.check(S()), id).toBe(false);
      expect(isStepAnswered(step, S()), id).toBe(true);
      expect(task(id), id).toMatch(/^Дождитесь: «.+» строится, ещё 9с$/);
      set((s) => ({ grid: { ...s.grid, tileJobs: {} } }));
      expect(step.check(S()), id).toBe(true);
    }
  });
});

describe('тексты шагов называют то, что есть в игре', () => {
  const openedBy = (tech: TechnologyId, building: string) => TECHNOLOGIES[tech].unlocks.buildings?.includes(building);
  const nameOf = (id: string) => BUILDINGS_WITH_PROXIMITY.find((b) => b.id === id)!.name;

  it('путь к пластику', () => {
    // Технологии называет план цели, по одной и со ссылкой, а не абзац (bigplan 77).
    done(stepsUpTo(1), 2);
    const plan = stepAim(getScenarioStep('culture')!, S()).plan!;
    expect(plan.map((step) => step.target)).toContainEqual({ to: 'technology', technologyId: 'advanced_processing' });
    expect(openedBy('oil_drilling', 'oil_well_mk1')).toBe(true);
    expect(openedBy('advanced_processing', 'oil_refinery_mk1')).toBe(true);
  });

  it('оружие и двигатели для первого корабля', () => {
    const { why } = getScenarioStep('fleet')!;
    done(stepsUpTo(4), 5);
    const places = stepAim(getScenarioStep('fleet')!, S()).plan!.map((step) => step.target);
    for (const [tech, building] of [['advanced_weapons', 'weapon_factory_mk1'], ['rocket_science', 'jet_engine_factory_mk1']] as const) {
      expect(why).toContain(`«${TECHNOLOGIES[tech].name}»`);
      expect(places).toContainEqual({ to: 'technology', technologyId: tech });
      expect(nameOf(building)).toBeTruthy();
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

  it('после последней главы — ступени к вознесению: ближайшая и её номер (bigplan 77)', () => {
    const works = { runPeakValuePerSec: D(1e6) };
    const goal = () => scenarioGoal(S());
    done(SCENARIO_IDS, 6, { lifetimeQuantumPoints: 12_345, availableQuantumPoints: 500 });
    expect(goal()).toMatchObject({ kind: 'ascension', done: 0, total: 5 });
    expect(goal().task).toMatch(/^Потратьте Quantum Points: 500 QP, хватает на \d+ улучшени/);
    expect(restartOpens(S())).toBeNull();

    done(SCENARIO_IDS, 6, { availableQuantumPoints: 0 });
    expect(goal()).toMatchObject({ done: 1, brief: expect.stringMatching(/^Запустите добычу/) });

    // Перезапуск сносит мегаструктуры: пока их не хватает, стройку не просим.
    done(SCENARIO_IDS, 5, { availableQuantumPoints: 0, ...works });
    set((s) => ({ culture: { ...s.culture, currentLevel: 9 }, megastructures: { ...s.megastructures, built: { dyson_sphere: { active: true } } as never } }));
    if (goal().kind === 'ascension') expect(goal()).toMatchObject({ done: 2, task: 'Перезапустите протокол: престижей 5 из 6' });

    set((s) => ({ megastructures: { ...s.megastructures, built: {} as never } }));
    done(SCENARIO_IDS, 6, { availableQuantumPoints: 0, ...works });
    expect(goal()).toMatchObject({ done: 3, task: expect.stringMatching(/^Изучите «Мегаструктуры» для «Сфера Дайсона»/) });
    set((s) => ({ research: { ...s.research, technologies: { ...s.research.technologies, megastructures: true } } }));
    expect(goal()).toMatchObject({ done: 3, task: expect.stringMatching(/^Внесите на «Сфера Дайсона»: отстаёт .+, 0/) });

    const built = Object.fromEntries(Object.keys(MEGASTRUCTURES).map((id) => [id, { active: true }]));
    set((s) => ({ megastructures: { ...s.megastructures, built: built as never } }));
    expect(goal().done).toBe(4);
    expect(plainSpaces(goal().task)).toMatch(/^Доведите Quantum Points до 100 000: сейчас 1[23] \d{3}$/);
    done(SCENARIO_IDS, 6, { lifetimeQuantumPoints: 100_000, ...works });
    expect(goal()).toMatchObject({ done: 5, total: 5, task: 'Всё готово к вознесению' });
  });
});

describe('срочная цель: вторая турель до полной волны (bigplan 73)', () => {
  const URGENT = 'second_turret';
  const untilDefense = SCENARIO_IDS.slice(0, SCENARIO_IDS.indexOf('defense') + 1);
  const tiles = (...ids: string[]) =>
    set((s) => ({ grid: { ...s.grid, tiles: Object.fromEntries(ids.map((id, i) => [`${i},0`, id])) as never } }));
  const waves = (attacksDefended: number) => set((s) => ({ stats: { ...s.stats, attacksDefended } }));
  const goal = () => scenarioGoal(S()).stepId;

  beforeEach(() => {
    done(untilDefense);
    tiles('generator_mk1', 'turret_mk1');
    waves(2);
  });

  it('встаёт первой за две волны до полной, а раньше стоит в своей очереди', () => {
    expect(goal()).toBe(URGENT);
    waves(1);
    expect(goal()).not.toBe(URGENT);
    // Отбитых стало больше, а турель всё одна: цель не уходит.
    waves(7);
    expect(goal()).toBe(URGENT);
  });

  it('счётчик главы и всё остальное, кроме самой цели, не меняются', () => {
    const urgent = scenarioGoal(S());
    waves(1);
    const usual = scenarioGoal(S());
    expect([urgent.chapter, urgent.done, urgent.total]).toEqual([usual.chapter, usual.done, usual.total]);
    expect(urgent.done).toBe(untilDefense.length);
  });

  it('не всплывает, когда шаг закрыт или у базы уже два орудия — любые', () => {
    for (const pair of [['turret_mk1', 'turret_mk1'], ['turret_mk1', 'shield_mk1'], ['shield_mk1', 'shield_mk1']]) {
      tiles(...pair);
      expect(goal(), pair.join('+')).not.toBe(URGENT);
      expect(getScenarioStep(URGENT)!.check(S())).toBe(true);
    }
    tiles('turret_mk1');
    done([...untilDefense, URGENT]);
    expect(goal()).not.toBe(URGENT);
  });

  it('на новом круге не обгоняет генератор и первую турель: там волны полные сразу', () => {
    done([]);
    set((s) => ({ ascension: { ...s.ascension, ascensionCount: 1 } }));
    tiles();
    waves(0);
    expect(goal()).toBe('energy');
    done(untilDefense);
    tiles('turret_mk1');
    expect(goal()).toBe(URGENT);
  });

  it('на мирной карте волн нет — и торопить некуда', () => {
    const peaceful = Object.values(MAP_DEFINITIONS).find((m) => m.modifiers.includes('peaceful'))!;
    set((s) => ({ maps: { ...s.maps, currentMapId: peaceful.id as never } }));
    expect(goal()).not.toBe(URGENT);
  });

  it('пока энергия на турель не помещается в накопитель, просит конденсатор', () => {
    const max = (n: number) => set((s) => ({ resources: { ...s.resources, energy: { ...s.resources.energy, max: D(n) } } }));
    set((s) => ({ buildings: s.buildings.map((b) => (b.id === 'turret_mk1' ? { ...b, count: 1 } : b)) }));
    stock({ energy: 500 });
    max(500);
    expect(task(URGENT)).toMatch(/^Поставьте вторую турель\. Сначала поставьте «Малый Конденсатор»: накопитель вмещает 500, а нужно 5\d\d$/);
    max(450);
    // «Нужен «Малый Конденсатор»» — а нужно было два (bigplan 77).
    expect(task(URGENT)).toContain('поставьте 2 × «Малый Конденсатор»');
    max(1000);
    expect(task(URGENT)).not.toContain('Конденсатор');
  });
});

describe('окно новой главы', () => {
  it('у каждой главы есть что сказать об открытом', () => {
    for (const chapter of CHAPTERS.slice(1)) expect(chapterOpens(chapter, S().buildings), chapter.title).toBeTruthy();
    expect(chapterOpens(CHAPTERS[4], S().buildings)).toBe('Галактики, Платформы, Караваны, Артефакты, выбор планеты, новые технологии');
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
