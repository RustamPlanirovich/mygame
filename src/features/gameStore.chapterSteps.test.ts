/**
 * ШАГИ ШЕСТОЙ И СЕДЬМОЙ ГЛАВ В ЖИВОЙ ИГРЕ (bigplan 72).
 *
 * Условия и награды проверены рядом с модулями. Здесь — то, ради чего их меняли: главу 6 можно пройти с
 * пустой карты на одни её награды, вехи Сферы платят по разу, а сейв, начатый до правки, не
 * возвращается к новым целям и не теряет открытую кнопку «Престиж».
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLoadedSave, resetTickSchedule, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { D } from '../core/math/format';
import { SCENARIO, getScenarioStep } from '../core/constants/scenario';
import { chapterStepsRemaining, storyPrestigeOf } from '../core/constants/chapters';
import { SHIP_DEFINITIONS } from '../core/constants/ships';
import { MEGASTRUCTURES } from '../core/constants/megastructures';
import { megastructurePrice } from '../core/systems/megastructureFunding';
import { scenarioGoal } from '../core/systems/scenarioGoal';
import type { GameState, TechnologyId } from '../core/gameTypes';

const S = () => useGameStore.getState();
const set = (patch: (s: GameState) => Partial<GameState>) => useGameStore.setState(patch as never);
// Часы идут вперёд через все тесты: отметка последней проверки сценария живёт в модуле стора.
let now = 1_900_000_000_000;

const run = (seconds: number, dt = 1) => {
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    now += dt * 1000;
    S().tick(dt);
  }
};
const stock = (values: Record<string, number>) =>
  set((s) => ({
    grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])) } } },
  }));
const stepsBefore = (prestige: number) => SCENARIO.filter((s) => (s.prestigeRequired ?? 0) < prestige).map((s) => s.id);
const left = () => chapterStepsRemaining(storyPrestigeOf(S()), S().scenario.completedIds).map((s) => s.id);
const learn = (...ids: TechnologyId[]) =>
  set((s) => ({ research: { ...s.research, technologies: { ...s.research.technologies, ...Object.fromEntries(ids.map((id) => [id, true])) } } }));
/** Игрок в начале главы: столько престижей, все прежние цели пройдены, станция пустая. */
const chapterStart = (prestigeCount: number) =>
  set((s) => ({
    prestige: { ...s.prestige, prestigeCount, runPeakValuePerSec: D(100), paidChapters: Array.from({ length: prestigeCount }, (_, i) => i + 1) },
    scenario: { ...s.scenario, completedIds: stepsBefore(prestigeCount) },
  }));
/** Записать партию и открыть заново. `edit` портит сырой сейв так, как его записала бы прежняя версия. */
const reload = (edit: (save: Record<string, never>) => void = () => {}) => {
  const save = JSON.parse(JSON.stringify(serializeGame(S())));
  edit(save);
  applyLoadedSave(save);
};
/** Сейв прежней версии: ни номера набора шагов, ни самих новых шагов в нём нет. */
const fromOldVersion = () =>
  reload((save) => {
    const scenario = save.scenario as { stepSet?: number; completedIds: string[] };
    delete scenario.stepSet;
    scenario.completedIds = scenario.completedIds.filter((id) => !getScenarioStep(id)?.addedIn);
  });

beforeEach(() => {
  now += 3_600_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  S().resetGame();
  resetTickSchedule();
  set((s) => ({
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
    signalInterception: { ...s.signalInterception, signalsEnabled: false },
  }));
});
afterEach(() => vi.restoreAllMocks());

describe('шестая глава с пустой карты', () => {
  it('один корабль, одна волна, одна платформа — и всё это на награды самой главы', () => {
    chapterStart(4);
    set((s) => ({ scenario: { ...s.scenario, completedIds: stepsBefore(5) } }));
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(5);
    expect(left()).toEqual(['fleet', 'fleet_battle', 'fleet_escort']);

    // Стартовые кредиты — ни при чём: деталей и цены корабля игрок добился сам, дальше платят шаги.
    set((s) => ({ currency: { credits: SHIP_DEFINITIONS.fighter.buildCost.credits!, researchPoints: D(0), influence: D(0) }, combat: { ...s.combat, baseHp: s.combat.baseMaxHp } }));
    stock({ steel: 100, weapon: 5, jet_engine: 2 });
    S().buildShip('fighter');
    run(35);
    expect(left()).toEqual(['fleet_battle', 'fleet_escort']);
    expect(scenarioGoal(S()).task).toBe('Дождитесь волны: корабль встретит её сам');

    // Первая волна приходит не позже чем через десять минут; корабль без назначения летит к ней сам.
    let minutes = 0;
    while (left().includes('fleet_battle')) {
      run(60);
      if (++minutes > 15) throw new Error('боя нет');
    }
    expect(S().fleet.ships).toHaveLength(1);

    // Награды двух шагов — цена платформы целиком и треть очков на технологию под неё.
    expect(S().currency.influence.toNumber()).toBeGreaterThanOrEqual(1_000);
    expect(S().currency.credits.toNumber()).toBeGreaterThanOrEqual(50_000);
    expect(S().currency.researchPoints.toNumber()).toBeGreaterThanOrEqual(40_000);
    expect(scenarioGoal(S())).toMatchObject({ stepId: 'fleet_escort', section: 'research' });
    learn('defense_systems');
    expect(scenarioGoal(S())).toMatchObject({ section: 'platforms', task: 'Постройте платформу' });
    S().createPlatform('galaxy_1_nebula_beginning', 'Альфа');
    expect(S().galaxies.platforms).toHaveLength(1);
    expect(scenarioGoal(S())).toMatchObject({ section: 'logistics', task: 'Отправьте караван с кораблём охраны' });

    // Караван без охраны шаг не закрывает — и с «вызванным» кораблём тоже.
    set((s) => ({ galaxies: { ...s.galaxies, fuelReserve: D(100) } }));
    // Груз — только сейчас: первая волна изредка пробивает корпус пустой базы, и запас уходит вместе с ним.
    stock({ ore: 50 });
    const send = () => {
      S().sendCaravan('main_base', S().galaxies.platforms[0].id, { ore: D(10) });
      return S().intergalacticLogistics.caravans.at(-1)!.id;
    };
    send();
    run(3);
    expect(left()).toEqual(['fleet_escort']);
    S().assignShip(S().fleet.ships[0].id, send());
    run(3);
    expect(left()).toEqual([]);

    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(6);
  });

  it('бои прошлого забега в зачёт не идут: счётчик начинается с главой', () => {
    chapterStart(5);
    set((s) => ({ fleet: { ...s.fleet, battlesSurvived: 9 }, scenario: { ...s.scenario, completedIds: stepsBefore(6) } }));
    S().performPrestige();
    expect(S().fleet.battlesSurvived).toBe(0);
  });
});

describe('вехи Сферы в седьмой главе', () => {
  const dyson = megastructurePrice('dyson_sphere');
  const research = () => S().currency.researchPoints.toNumber();
  /** Внести долю всей цены. Склад и касса — ровно под этот взнос. */
  const fund = (share: number) => {
    const part = Object.fromEntries(Object.entries(dyson).map(([k, v]) => [k, v!.mul(share).ceil()]));
    const { credits, researchPoints, influence, ...resources } = part;
    set((s) => ({
      currency: { credits, researchPoints, influence },
      resources: Object.fromEntries(Object.entries(s.resources).map(([id, r]) => [id, { ...r, max: D(1e12) }])) as never,
    }));
    stock(Object.fromEntries(Object.entries(resources).map(([k, v]) => [k, v.toNumber()])));
    S().fundMegastructure('dyson_sphere', part);
  };
  const paid = (id: string) => getScenarioStep(id)!.reward!.researchPoints!;

  beforeEach(() => {
    chapterStart(6);
    set((s) => ({ combat: { ...s.combat, nextWaveAt: now + 1e12 }, currency: { ...s.currency, researchPoints: D(0) } }));
  });

  it('закрываются по дороге и платят каждая по разу', () => {
    learn('space_stations');
    run(2);
    expect(left()[0]).toBe('mega_blueprint');
    expect(research()).toBe(paid('mega_orbit'));
    learn('megastructures');
    run(2);
    expect(left()[0]).toBe('mega_first');
    fund(0.1);
    run(2);
    expect(left()[0]).toBe('mega_quarter');
    fund(0.16);
    run(2);
    expect(left()[0]).toBe('mega_half');
    fund(0.25);
    run(2);
    expect(left()[0]).toBe('mega_three_quarters');
    expect(research()).toBe(paid('mega_half'));
    fund(0.25);
    run(2);
    expect(left()).toEqual(['megastructure']);
    expect(research()).toBe(paid('mega_three_quarters'));
    fund(0.6);
    expect(S().megastructures.constructionQueue).toHaveLength(1);
    now += MEGASTRUCTURES.dyson_sphere.buildTime * 1000;
    run(3);
    expect(left()).toEqual([]);
  });

  it('внёс — награда — забрал — внёс снова: второй раз ничего не приходит', () => {
    learn('space_stations', 'megastructures');
    fund(0.3);
    run(2);
    const earned = ['mega_orbit', 'mega_blueprint', 'mega_first', 'mega_quarter'].reduce((sum, id) => sum + paid(id), 0);
    expect(research()).toBe(earned);
    const contributed = dyson.researchPoints!.mul(0.3).ceil().toNumber();
    for (let i = 0; i < 3; i++) {
      S().withdrawMegastructureFunds('dyson_sphere');
      run(2);
      expect(research()).toBe(earned + contributed);
      S().fundMegastructure('dyson_sphere', { researchPoints: D(contributed) });
      run(2);
      expect(research()).toBe(earned);
    }
    expect(left()).toEqual(['mega_half', 'mega_three_quarters', 'megastructure']);
  });

  it('веху держит самая отстающая позиция: 5 % стали «Половину» не закрывают (bigplan 73)', () => {
    learn('space_stations', 'megastructures');
    const rest = Object.fromEntries(Object.entries(dyson).map(([key, amount]) => [key, key === 'steel' ? amount!.mul(0.05) : amount]));
    set((s) => ({ megastructures: { ...s.megastructures, funds: { dyson_sphere: rest } } }));
    run(2);
    expect(left()[0]).toBe('mega_quarter');
    set((s) => ({ megastructures: { ...s.megastructures, funds: { dyson_sphere: { ...rest, steel: dyson.steel!.mul(0.5) } } } }));
    run(2);
    expect(left()[0]).toBe('mega_three_quarters');
  });

  it('стройка идёт — вехи закрыты, хотя записи о взносах уже нет', () => {
    learn('space_stations', 'megastructures');
    set((s) => ({ megastructures: { ...s.megastructures, built: { dyson_sphere: { completedAt: 1, buildProgress: 100, active: true } } } as never }));
    run(2);
    expect(left()).toEqual([]);
  });
});

describe('сейв, начатый до правки', () => {
  const quiet = () => set((s) => ({ combat: { ...s.combat, nextWaveAt: now + 1e12 } }));

  it('глава 6 пройдена, «Престиж» не нажат: кнопка остаётся открытой, лишнего не платят', () => {
    chapterStart(5);
    set((s) => ({ scenario: { ...s.scenario, completedIds: [...stepsBefore(5), 'fleet'] } }));
    quiet();
    const before = S().currency.influence.toNumber();
    fromOldVersion();
    run(3);
    expect(left()).toEqual([]);
    expect(S().currency.influence.toNumber()).toBe(before);
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(6);
  });

  it('глава 6 в самом начале: новые шаги впереди, и повторная загрузка их не дарит', () => {
    chapterStart(5);
    quiet();
    fromOldVersion();
    set((s) => ({ scenario: { ...s.scenario, completedIds: [...s.scenario.completedIds, 'fleet'] } }));
    for (let i = 0; i < 3; i++) reload();
    expect(left()).toEqual(['fleet_battle', 'fleet_escort']);
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(5);
  });

  it('глава 7, Сфера строится или стоит: вехи закрываются сами, один раз', () => {
    for (const stage of ['queue', 'built'] as const) {
      S().resetGame();
      chapterStart(6);
      quiet();
      set((s) => ({
        currency: { ...s.currency, researchPoints: D(0) },
        megastructures: {
          ...s.megastructures,
          built: stage === 'built' ? { dyson_sphere: { id: 'dyson_sphere', builtAt: now, active: true } as never } : {},
          constructionQueue: stage === 'queue' ? [{ megastructureId: 'dyson_sphere', startedAt: now, completesAt: now + 3_600_000 } as never] : [],
        },
      }));
      fromOldVersion();
      run(3);
      expect(left(), stage).toEqual(stage === 'queue' ? ['megastructure'] : []);
      const research = S().currency.researchPoints.toNumber();
      reload();
      run(3);
      expect(S().currency.researchPoints.toNumber(), stage).toBe(research);
    }
  });

  it('глава 7 пройдена — и на седьмом, и на десятом престиже «Престиж» открыт', () => {
    for (const prestige of [6, 7, 10]) {
      S().resetGame();
      chapterStart(prestige);
      set((s) => ({ scenario: { ...s.scenario, completedIds: stepsBefore(99) } }));
      quiet();
      fromOldVersion();
      expect(left(), String(prestige)).toEqual([]);
      S().performPrestige();
      expect(S().prestige.prestigeCount).toBe(prestige + 1);
    }
  });

  it('вознёсшаяся партия: пройденная глава круга не закрывается, следующая не подарена', () => {
    chapterStart(5);
    set((s) => ({
      ascension: { ...s.ascension, ascensionCount: 1 },
      scenario: { ...s.scenario, completedIds: [...stepsBefore(5), 'fleet'], unlockedAll: true },
    }));
    quiet();
    fromOldVersion();
    expect(left()).toEqual([]);
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(6);
    expect(left()).toEqual(['mega_orbit', 'mega_blueprint', 'mega_first', 'mega_quarter', 'mega_half', 'mega_three_quarters', 'megastructure']);
  });
});
