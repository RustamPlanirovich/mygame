/**
 * Продвижение сценария в тике (bigplan.md, пункты 20, 29).
 *
 * Условия шагов проверены в constants/scenario.test.ts. Здесь — что стор действительно двигает
 * цепочку сам, начисляет награду и сохраняет прогресс, а не требует от игрока нажать «Далее»
 * (именно этим было плохо старое обучение из слайдов).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { SCENARIO } from '../core/constants/scenario';
import { serializeGame, deserializeGame } from './gameSave';
import { isBuildCategoryOpen, isSectionOpen } from '../core/constants/chapters';
import { D } from '../core/math/format';

/*
 * Проверка сценария в тике троттлится (раз в секунду), и троттлинг — МОДУЛЬНАЯ переменная,
 * общая для всех тестов файла. Поэтому фейковые часы монотонно растут и НЕ сбрасываются в
 * beforeEach: иначе второй тест ставил бы «сейчас» почти туда же, где остановился первый,
 * разница выходила бы меньше секунды, и проверка молча пропускалась.
 */
let fakeNow = Date.now() + 1_000_000;

function tickWithTimeAdvance(seconds = 5) {
  fakeNow += seconds * 1000;
  const spy = vi.spyOn(Date, 'now').mockReturnValue(fakeNow);
  try {
    useGameStore.getState().tick(0.05);
  } finally {
    spy.mockRestore();
  }
}

beforeEach(() => {
  useGameStore.getState().resetGame();
  /*
   * Случайные события — выключить: их nextEventAt считается при загрузке модуля, а часы этого
   * файла стартуют на 16 минут вперёд, и «метеоритный дождь» дарил сталь на первом же тике,
   * закрывая шаг «переработка» без плавильни. Здесь проверяется цепочка, а не события.
   */
  useGameStore.setState((s) => ({ randomEvents: { ...s.randomEvents, eventsEnabled: false } }));
});

describe('продвижение цепочки', () => {
  it('на свежей игре сценарий стоит на первом шаге', () => {
    const scenario = useGameStore.getState().scenario;
    expect(scenario.currentIndex).toBe(0);
    expect(scenario.completedIds).toEqual([]);
    expect(scenario.dismissed).toBe(false);
  });

  it('шаг закрывается САМ, когда условие выполнено — без нажатия «Далее»', () => {
    // Выполняем условие первого шага напрямую.
    useGameStore.setState((s) => ({
      grid: { ...s.grid, tiles: { ...s.grid.tiles, '0,0': 'generator_mk1' } },
    }));

    tickWithTimeAdvance();

    const scenario = useGameStore.getState().scenario;
    expect(scenario.currentIndex).toBe(1);
    expect(scenario.completedIds).toEqual([SCENARIO[0].id]);
  });

  it('награда за шаг начисляется', () => {
    const before = useGameStore.getState().currency.credits;
    const reward = SCENARIO[0].reward?.credits ?? 0;
    expect(reward).toBeGreaterThan(0);

    useGameStore.setState((s) => ({
      grid: { ...s.grid, tiles: { ...s.grid.tiles, '0,0': 'generator_mk1' } },
    }));
    tickWithTimeAdvance();

    // Тик мог начислить и производство, поэтому проверяем «не меньше награды».
    const gained = useGameStore.getState().currency.credits.sub(before).toNumber();
    expect(gained).toBeGreaterThanOrEqual(reward);
  });

  it('невыполненный шаг не двигается, сколько бы тиков ни прошло', () => {
    for (let i = 0; i < 5; i++) tickWithTimeAdvance();
    expect(useGameStore.getState().scenario.currentIndex).toBe(0);
  });

  it('ссылка на scenario не меняется, когда прогресса нет', () => {
    // Иначе подписчик (панель подсказки) перерисовывался бы каждую секунду впустую.
    // Первый тик — вхолостую: часы файла стоят у самой волны, и отметка «волна близко» ставится
    // один раз за партию (аудит 12.2026, п. 143). Дальше ссылка обязана держаться.
    tickWithTimeAdvance();
    const before = useGameStore.getState().scenario;
    tickWithTimeAdvance();
    expect(useGameStore.getState().scenario).toBe(before);
  });

  /*
   * Scens/19, этап 1.3: цепочка идёт и без карточки. А разделов скрытая карточка больше не
   * открывает (bigplan 73): одна кнопка отнимала у новичка и цели, и порядок, в котором их открывают.
   */
  it('карточка одной строкой: цепочка идёт дальше, разделы остаются под замком', () => {
    useGameStore.getState().dismissScenario();
    expect(useGameStore.getState().scenario.dismissed).toBe(true);
    expect(useGameStore.getState().scenario.unlockedAll).toBe(false);

    useGameStore.setState((s) => ({
      grid: { ...s.grid, tiles: { ...s.grid.tiles, '0,0': 'generator_mk1' } },
    }));

    tickWithTimeAdvance();
    expect(useGameStore.getState().scenario.completedIds).toEqual([SCENARIO[0].id]);
  });

  it('«открыть все разделы» цели не прячет, а вернувшаяся карточка разделы не закрывает', () => {
    useGameStore.getState().unlockAllSections();
    expect(useGameStore.getState().scenario.dismissed).toBe(false);
    useGameStore.getState().dismissScenario();
    useGameStore.getState().restoreScenario();
    expect(useGameStore.getState().scenario.dismissed).toBe(false);
    expect(useGameStore.getState().scenario.unlockedAll).toBe(true);
  });

  it('одна строка не открывает разделы и после загрузки, а в старом сейве они уже открыты', () => {
    useGameStore.getState().dismissScenario();
    const saved = serializeGame(useGameStore.getState());
    expect(deserializeGame(saved).scenario).toMatchObject({ dismissed: true, unlockedAll: false });
    const old = JSON.parse(JSON.stringify(saved));
    delete old.scenario.unlockedAll;
    expect(deserializeGame(old).scenario).toMatchObject({ dismissed: true, unlockedAll: true });
  });

  it('пройденная цепочка больше не двигается и не падает', () => {
    useGameStore.setState((s) => ({
      scenario: { ...s.scenario, currentIndex: SCENARIO.length },
    }));

    expect(() => tickWithTimeAdvance()).not.toThrow();
    expect(useGameStore.getState().scenario.currentIndex).toBe(SCENARIO.length);
  });
});

describe('все выполненные шаги закрываются за одну проверку (Scens/19, ревью этапа 0.3)', () => {
  it('застрявший впереди шаг не держит за собой уже выполненные', () => {
    // Генераторы и сборщик углерода: «энергия» и «цепочки» (5 зданий) выполнены, «добыча» между ними — нет.
    useGameStore.setState((s) => ({
      grid: {
        ...s.grid,
        tiles: { ...s.grid.tiles, '0,0': 'generator_mk1', '0,1': 'generator_mk1', '0,2': 'generator_mk1', '0,3': 'generator_mk1', '0,4': 'carbon_harvester_mk1' },
      },
    }));
    const creditsBefore = useGameStore.getState().currency.credits;

    tickWithTimeAdvance();

    const done = useGameStore.getState().scenario.completedIds;
    expect(done).toContain('energy');
    expect(done).toContain('chains');
    expect(done).not.toContain('mining');
    // Награды обоих шагов начислены одним тиком (300 ₡ за энергию; у цепочек — только 🔬).
    expect(useGameStore.getState().currency.credits.sub(creditsBefore).toNumber()).toBe(300);
  });
});

describe('управление подсказкой', () => {
  it('свернуть/развернуть не сбрасывает прогресс', () => {
    useGameStore.setState((s) => ({ scenario: { ...s.scenario, currentIndex: 3 } }));

    useGameStore.getState().setScenarioCollapsed(true);
    expect(useGameStore.getState().scenario.collapsed).toBe(true);
    expect(useGameStore.getState().scenario.currentIndex).toBe(3);

    useGameStore.getState().setScenarioCollapsed(false);
    expect(useGameStore.getState().scenario.collapsed).toBe(false);
  });

  it('повторное сворачивание не создаёт нового состояния', () => {
    useGameStore.getState().setScenarioCollapsed(true);
    const after = useGameStore.getState().scenario;
    useGameStore.getState().setScenarioCollapsed(true);
    expect(useGameStore.getState().scenario).toBe(after);
  });

  it('restoreScenario возвращает и закрытую, и свёрнутую подсказку', () => {
    useGameStore.getState().dismissScenario();
    useGameStore.getState().setScenarioCollapsed(true);

    useGameStore.getState().restoreScenario();

    const scenario = useGameStore.getState().scenario;
    expect(scenario.dismissed).toBe(false);
    expect(scenario.collapsed).toBe(false);
  });
});

describe('сохранение прогресса', () => {
  it('прогресс переживает сериализацию', () => {
    useGameStore.setState({
      scenario: { currentIndex: 4, completedIds: ['energy', 'mining'], collapsed: true, dismissed: false, unlockedAll: false },
    });

    const saved = serializeGame(useGameStore.getState());
    const restored = deserializeGame(saved);

    /*
     * Без этого «текущая цель» сбрасывалась бы на первый шаг при каждой загрузке — ориентир
     * превратился бы в шум, который игрок сразу закроет.
     */
    expect(restored.scenario?.currentIndex).toBe(4);
    expect(restored.scenario?.completedIds).toEqual(['energy', 'mining']);
    expect(restored.scenario?.collapsed).toBe(true);
  });

  it('старый сейв без секции сценария даёт начальный прогресс, а не undefined', () => {
    const restored = deserializeGame({});
    expect(restored.scenario?.currentIndex).toBe(0);
    expect(restored.scenario?.completedIds).toEqual([]);
  });

  it('resetGame начинает сценарий заново', () => {
    useGameStore.setState((s) => ({ scenario: { ...s.scenario, currentIndex: 5 } }));
    useGameStore.getState().resetGame();
    expect(useGameStore.getState().scenario.currentIndex).toBe(0);
  });
});

/**
 * «Оборона» открывается вместе с предупреждением о волне (аудит 12.2026, п. 143). ИКАР говорил
 * «турели нужны 12 стали, успеваете», а турели в каталоге не было до девятого шага.
 */
describe('оборона открывается за три минуты до первой волны', () => {
  const defenseOpen = () => {
    const s = useGameStore.getState();
    return isBuildCategoryOpen('defense', s.prestige.prestigeCount, s.scenario) &&
      isSectionOpen('combat', s.prestige.prestigeCount, s.scenario);
  };
  const waveIn = (seconds: number) =>
    // Тик сам двигает часы на 5 секунд — отсчёт от времени, которое увидит он.
    useGameStore.setState((s) => ({
      combat: { ...s.combat, waveEndsAt: 0, nextWaveAt: fakeNow + 5000 + seconds * 1000 },
    }));

  it('за четыре минуты закрыта, за три — открыта, хотя цепочка стоит на первом шаге', () => {
    waveIn(240);
    tickWithTimeAdvance();
    expect(defenseOpen()).toBe(false);

    waveIn(170);
    tickWithTimeAdvance();
    expect(useGameStore.getState().scenario.completedIds).toEqual([]);
    expect(defenseOpen()).toBe(true);
  });

  it('мирная карта обороны раньше шага не открывает: волны не будет', () => {
    waveIn(999_999);
    tickWithTimeAdvance();
    expect(defenseOpen()).toBe(false);
  });

  it('после загрузки сейва отметка возвращается первым же тиком', () => {
    waveIn(100);
    tickWithTimeAdvance();
    const restored = deserializeGame(JSON.parse(JSON.stringify(serializeGame(useGameStore.getState()))));
    useGameStore.setState({ scenario: restored.scenario });
    expect(defenseOpen()).toBe(false);
    waveIn(90);
    tickWithTimeAdvance();
    expect(defenseOpen()).toBe(true);
  });
});

/**
 * Шаги главы считают сделанное в ней (аудит 12.2026, п. 144). Вторая глава проходилась за 102
 * секунды без единого здания: её шаги спрашивали баланс, а 50 000 ₡ приходили с престижем.
 */
describe('шаги глав считают сделанное внутри главы', () => {
  const step = (id: string) => SCENARIO.find((s) => s.id === id)!;
  const check = (id: string) => step(id).check(useGameStore.getState());

  /** Игрок только что начал главу: счётчики прошлых забегов, подаренные деньги, пустая карта. */
  const startChapter = (prestigeCount: number) => {
    useGameStore.setState((s) => ({
      prestige: { ...s.prestige, prestigeCount, runPeakValuePerSec: D(0) },
      currency: { credits: D(1_000_000), researchPoints: D(100_000), influence: D(50_000) },
      stats: {
        ...s.stats,
        contractsCompleted: 7,
        mastery: { ...s.stats.mastery, manualSales: 4, manualPurchases: 3 },
      },
      scenario: { ...s.scenario, chapterStart: { deals: 7, contracts: 7 } },
    }));
  };
  const workingBase = () =>
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, runPeakValuePerSec: D(50) } }));
  const deliverContract = () =>
    useGameStore.setState((s) => ({ stats: { ...s.stats, contractsCompleted: s.stats.contractsCompleted + 1 } }));

  it('подаренный миллион «Рынок» не закрывает, сделка — закрывает', () => {
    startChapter(1);
    expect(check('market')).toBe(false);
    useGameStore.setState((s) => ({
      resources: { ...s.resources, ore: { ...s.resources.ore, amount: D(50) } },
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ore: '50' } } },
    }));
    useGameStore.getState().sellResource('ore', 10);
    expect(check('market')).toBe(true);
  });

  it('контракт прошлых забегов и контракт на купленном грузе без базы не считаются', () => {
    startChapter(1);
    workingBase();
    expect(check('contracts')).toBe(false);

    startChapter(1);
    deliverContract();
    expect(check('contracts')).toBe(false);
    workingBase();
    expect(check('contracts')).toBe(true);
  });

  it('политика за подаренное влияние главу не закрывает, за добытое — закрывает', () => {
    startChapter(3);
    useGameStore.setState((s) => ({
      politics: { ...s.politics, activePolicies: ['любая'] as never },
    }));
    workingBase();
    expect(check('politics')).toBe(false);
    deliverContract();
    expect(check('politics')).toBe(true);
  });

  it('политический центр — тоже своё влияние', () => {
    startChapter(3);
    useGameStore.setState((s) => ({
      politics: { ...s.politics, activePolicies: ['любая'] as never },
      grid: { ...s.grid, tiles: { '1,1': 'political_center_mk1' } },
    }));
    expect(check('politics')).toBe(true);
  });

  it('вторая галактика за стартовые кредиты без работающей базы не считается', () => {
    startChapter(4);
    useGameStore.setState((s) => ({
      galaxies: { ...s.galaxies, unlockedGalaxies: ['galaxy_1_nebula_beginning', 'galaxy_2_gas_giants'] },
    }));
    expect(check('expansion')).toBe(false);
    workingBase();
    expect(check('expansion')).toBe(true);
  });

  it('подаренная сталь шаг переработки не закрывает: нужна плавильня', () => {
    useGameStore.setState((s) => ({ resources: { ...s.resources, steel: { ...s.resources.steel, amount: D(100) } } }));
    expect(check('processing')).toBe(false);
    useGameStore.setState((s) => ({ grid: { ...s.grid, tiles: { '1,1': 'steel_smelter_mk1' } } }));
    expect(check('processing')).toBe(true);
  });

  it('престиж ставит отметку начала главы, и она переживает сохранение', () => {
    startChapter(0);
    workingBase();
    useGameStore.setState((s) => ({
      scenario: { ...s.scenario, chapterStart: undefined, completedIds: SCENARIO.map((x) => x.id) },
    }));
    useGameStore.getState().performPrestige();
    expect(useGameStore.getState().prestige.prestigeCount).toBe(1);
    expect(useGameStore.getState().scenario.chapterStart).toEqual({ deals: 7, contracts: 7 });
    const restored = deserializeGame(JSON.parse(JSON.stringify(serializeGame(useGameStore.getState()))));
    expect(restored.scenario!.chapterStart).toEqual({ deals: 7, contracts: 7 });
  });

  it('старый сейв посреди главы: засчитанное остаётся, накопленное до отметки — в счёт', () => {
    startChapter(1);
    workingBase();
    useGameStore.setState((s) => ({ scenario: { ...s.scenario, chapterStart: undefined, completedIds: ['market'] } }));
    const raw = JSON.parse(JSON.stringify(serializeGame(useGameStore.getState())));
    const restored = deserializeGame(raw);
    expect(restored.scenario!.completedIds).toEqual(['market']);
    expect(restored.scenario!.chapterStart).toBeUndefined();
    useGameStore.setState({ scenario: restored.scenario });
    expect(check('contracts')).toBe(true);
  });
});
