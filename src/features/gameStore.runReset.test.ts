/**
 * Начало нового забега: престиж, вознесение, перелёт и «Ещё попытка» карты дня
 * (аудит 12.2026, п. 45, 60, 63, 65, 66, 155).
 *
 * Проверки идут через настоящие действия и настоящий шаг: почти всё здесь ломалось не в
 * момент выдачи, а на первом же `tick`, который срезал выданное по лимиту пустого склада.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLoadedSave, quantumPointsInputOf, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { fullGameState } from './saveRoundtrip.fixture';
import { D } from '../core/math/format';
import { CHAPTERS } from '../core/constants/chapters';
import { getMapDefinition } from '../core/constants/maps';
import { MEGASTRUCTURES } from '../core/constants/megastructures';
import { CHAPTER_CLEAR_QP, quantumPointBreakdown } from '../core/constants/prestige';
import { BASE_EVENT_INTERVAL_MIN } from '../core/constants/randomEvents';
import { SCENARIO } from '../core/constants/scenario';
import { getTuningParam } from '../core/tuning/tuning';
import type { GalaxyId, GameState } from '../core/gameTypes';
import type { MapId } from '../core/gameTypes.maps';

const S = () => useGameStore.getState();
const NOW = new Date('2026-12-23T12:00:00Z').getTime();

const ticks = (count: number, dt = 0.05) => {
  for (let i = 0; i < count; i++) S().tick(dt);
};
const reload = () => applyLoadedSave(JSON.parse(JSON.stringify(serializeGame(S()))));
const chapterQp = () => quantumPointBreakdown(quantumPointsInputOf(S())).chapterBonus;
const allSteps = () => useGameStore.setState((s) => ({ scenario: { ...s.scenario, completedIds: SCENARIO.map((x) => x.id) } }));
/** Сколько лежит на складе базы: буфер — источник, `amount` — его копия. */
const stock = (r: 'steel' | 'energy' | 'ore') => {
  expect(S().resources[r].amount.toString()).toBe(D(S().grid.buffers.base?.[r] ?? 0).toString());
  return S().resources[r].amount.toNumber();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  S().resetGame();
});
afterEach(() => {
  S().resetGame();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('награда за главу (п. 45)', () => {
  it('последняя глава платит один раз, сколько ни перезапускай пустую базу', () => {
    allSteps();
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, prestigeCount: 6, paidChapters: [1, 2, 3, 4, 5, 6] } }));
    expect(chapterQp()).toBe(CHAPTER_CLEAR_QP);

    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(7);
    expect(S().prestige.availableQuantumPoints).toBe(CHAPTER_CLEAR_QP);

    for (let i = 0; i < 6; i++) S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(7);
    expect(S().prestige.availableQuantumPoints).toBe(CHAPTER_CLEAR_QP);
  });

  it('каждая следующая глава платит', () => {
    allSteps();
    for (const chapter of CHAPTERS) {
      expect(chapterQp()).toBe(CHAPTER_CLEAR_QP);
      S().performPrestige();
      expect(S().prestige.paidChapters).toContain(chapter.number);
    }
    expect(chapterQp()).toBe(0);
  });

  it('после вознесения пустой перезапуск не платит за главу, работающая база — платит, и один раз', () => {
    allSteps();
    useGameStore.setState((s) => ({ ascension: { ...s.ascension, ascensionCount: 1 } }));
    expect(chapterQp()).toBe(0);
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(0);

    const working = () => useGameStore.setState((s) => ({ prestige: { ...s.prestige, runPeakValuePerSec: D(6) } }));
    for (const chapter of CHAPTERS) {
      working();
      expect(chapterQp()).toBe(CHAPTER_CLEAR_QP);
      S().performPrestige();
      expect(S().prestige.paidChapters).toContain(chapter.number);
      expect(chapterQp()).toBe(0);
    }
    working();
    expect(chapterQp()).toBe(0);
  });

  it('оплаченные главы переживают загрузку, а старому сейву засчитываются пройденные', () => {
    allSteps();
    S().performPrestige();
    reload();
    expect(S().prestige.paidChapters).toEqual([1]);

    const old = JSON.parse(JSON.stringify(serializeGame(S())));
    delete old.prestige.paidChapters;
    old.saveVersion = 5;
    applyLoadedSave({ ...old, prestige: { ...old.prestige, prestigeCount: 4 } });
    expect(S().prestige.paidChapters).toEqual([1, 2, 3, 4]);
    expect(chapterQp()).toBe(CHAPTER_CLEAR_QP); // пятая ещё не оплачена

    applyLoadedSave({ ...old, prestige: { ...old.prestige, prestigeCount: 7 } });
    expect(chapterQp()).toBe(0);
  });
});

describe('QP за галактики (п. 155)', () => {
  it('стартовая не считается, каждая открытая — по тарифу', () => {
    expect(quantumPointsInputOf(S()).newGalaxies).toBe(0);
    const before = quantumPointBreakdown(quantumPointsInputOf(S())).subtotal;
    useGameStore.setState((s) => ({
      galaxies: { ...s.galaxies, unlockedGalaxies: [...s.galaxies.unlockedGalaxies, 'galaxy_2_gas_giants', 'galaxy_3_crystal_belts'] },
    }));
    const after = quantumPointBreakdown(quantumPointsInputOf(S()));
    expect(after.subtotal - before).toBe(100);
    expect(after.terms.map((t) => t.id)).toContain('galaxies');
  });

  const OPENED: GalaxyId[] = ['galaxy_2_gas_giants', 'galaxy_3_crystal_belts'];
  const open = (ids: GalaxyId[] = OPENED) =>
    useGameStore.setState((s) => ({ galaxies: { ...s.galaxies, unlockedGalaxies: [...s.galaxies.unlockedGalaxies, ...ids] } }));
  const galaxyQp = () => quantumPointBreakdown(quantumPointsInputOf(S())).terms.find((t) => t.id === 'galaxies')?.qp ?? 0;

  it('платит только первое открытие: в следующих забегах те же галактики очков не дают (bigplan 72)', () => {
    allSteps();
    open();
    expect(galaxyQp()).toBe(100);
    S().performPrestige();
    expect(S().prestige.paidGalaxies).toEqual(OPENED);

    open([...OPENED, 'galaxy_4_uranium_depths']);
    expect(galaxyQp()).toBe(50); // новая — только четвёртая
    reload();
    expect(galaxyQp()).toBe(50);
    S().performPrestige();
    expect(S().prestige.paidGalaxies).toEqual([...OPENED, 'galaxy_4_uranium_depths']);
  });

  it('несостоявшийся престиж галактику оплаченной не помечает', () => {
    open();
    S().performPrestige(); // шаги главы не пройдены
    expect(S().prestige.prestigeCount).toBe(0);
    expect(S().prestige.paidGalaxies).toEqual([]);
    expect(galaxyQp()).toBe(100);
  });

  it('песочница не платит и запись не тратит: на обычной планете очки ещё впереди', () => {
    allSteps();
    useGameStore.setState((s) => ({ maps: { ...s.maps, currentMapId: 'map_creative' } }));
    open();
    S().performPrestige('map_crash_site');
    expect(S().maps.currentMapId).toBe('map_crash_site');
    expect(S().prestige.availableQuantumPoints).toBe(0);
    expect(S().prestige.paidGalaxies).toEqual([]);
  });

  it('сейв без записи открывается: первая оплата ещё впереди, и она одна', () => {
    allSteps();
    open();
    const old = JSON.parse(JSON.stringify(serializeGame(S())));
    delete old.prestige.paidGalaxies;
    applyLoadedSave(old);
    expect(galaxyQp()).toBe(100);
    S().performPrestige();
    open();
    expect(galaxyQp()).toBe(0);
  });

  it('процедурные галактики очков не приносят, сколько их ни открывай', () => {
    const before = quantumPointBreakdown(quantumPointsInputOf(S())).subtotal;
    useGameStore.setState((s) => ({
      ascension: { ...s.ascension, unlocks: { ...s.ascension.unlocks, proceduralGalaxies: true } },
      currency: { ...s.currency, credits: D(1e30) },
    }));
    for (let i = 0; i < 3; i++) {
      S().generateProceduralGalaxy();
      S().exploreProceduralGalaxy(8 + i);
    }
    expect(S().proceduralGalaxies.totalDiscovered).toBe(3);
    useGameStore.setState((s) => ({ currency: { ...s.currency, credits: D(0) } }));
    expect(quantumPointBreakdown(quantumPointsInputOf(S())).subtotal).toBe(before);
  });
});

describe('«Квантовая Память» (п. 60)', () => {
  const prestigeWith = (level: number, targetMap?: MapId) => {
    allSteps();
    useGameStore.setState((s) => ({
      prestige: { ...s.prestige, upgrades: { quantum_resource_retention: level } },
      resources: { ...s.resources, steel: { ...s.resources.steel, amount: D(100_000), max: D(200_000) } },
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, steel: '100000' } } },
    }));
    S().performPrestige(targetMap);
    expect(S().prestige.prestigeCount).toBe(1);
  };

  it('обещанная доля склада лежит в новом забеге и через десять секунд', () => {
    prestigeWith(3);
    expect(stock('steel')).toBe(30_000);
    ticks(200);
    expect(stock('steel')).toBe(30_000);
  });

  it('переживает сохранение и загрузку', () => {
    prestigeWith(3);
    ticks(2);
    reload();
    ticks(2);
    expect(stock('steel')).toBe(30_000);
  });

  it('без улучшения склад пуст, стартовая энергия на месте', () => {
    prestigeWith(0);
    ticks(1);
    expect(stock('steel')).toBe(0);
    expect(stock('energy')).toBe(50);
  });

  it('складывается со стартовыми ресурсами выбранной планеты', () => {
    const map = getMapDefinition('map_volcanic_world')!;
    prestigeWith(3, 'map_volcanic_world');
    // Планета может быть закрыта технологией: тогда забег начинается на стартовой.
    if (S().maps.currentMapId === 'map_volcanic_world') {
      expect(stock('energy')).toBeGreaterThanOrEqual(map.startingResources.energy ?? 0);
    }
    ticks(5);
    expect(stock('steel')).toBeGreaterThanOrEqual(30_000);
  });
});

describe('запас сверх склада', () => {
  const setReserve = (amount: number) =>
    useGameStore.setState((s) => ({
      resources: { ...s.resources, ore: { ...s.resources.ore, amount: D(amount), max: D(amount), reserve: D(amount) } },
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ore: String(amount) } } },
    }));

  it('тает вслед за тратами и обратно не накапливается', () => {
    setReserve(5000);
    ticks(2);
    expect(stock('ore')).toBe(5000);

    // Трата.
    useGameStore.setState((s) => ({
      resources: { ...s.resources, ore: { ...s.resources.ore, amount: D(4000) } },
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ore: '4000' } } },
    }));
    ticks(1);
    expect(S().resources.ore.max.toNumber()).toBe(4000);
    // Пополнение упирается в новый, меньший лимит.
    S().addResource('ore', 900);
    ticks(1);
    expect(stock('ore')).toBe(4000);
  });

  it('когда остаток помещается в склад, лимит снова обычный', () => {
    setReserve(5000);
    useGameStore.setState((s) => ({
      resources: { ...s.resources, ore: { ...s.resources.ore, amount: D(10) } },
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ore: '10' } } },
    }));
    ticks(1);
    expect(S().resources.ore.max.toNumber()).toBe(1000);
    expect(S().resources.ore.reserve).toBeUndefined();
  });
});

describe('стартовые ресурсы планеты (п. 63)', () => {
  it.each<MapId>(['map_volcanic_world', 'map_creative'])('%s: выданное не сгорает на первых шагах', (mapId) => {
    const def = getMapDefinition(mapId)!;
    useGameStore.setState((s) => ({
      maps: { ...s.maps, unlockedMaps: [...s.maps.unlockedMaps, mapId] },
      research: { ...s.research, technologies: Object.fromEntries(Object.keys(s.research.technologies).map((t) => [t, true])) as GameState['research']['technologies'] },
      prestige: { ...s.prestige, prestigeCount: 6 },
      ascension: { ...s.ascension, ascensionCount: 9 },
      stats: { ...s.stats, totalPlayTime: 1e9 },
    }));
    S().startMap(mapId);
    expect(S().maps.currentMapId).toBe(mapId);
    ticks(20);
    for (const [res, amount] of Object.entries(def.startingResources)) {
      expect(S().resources[res as 'ore'].amount.toNumber(), res).toBe(amount);
    }
    reload();
    ticks(2);
    for (const [res, amount] of Object.entries(def.startingResources)) {
      expect(S().resources[res as 'ore'].amount.toNumber(), res).toBe(amount);
    }
  });
});

describe('вознесение начинает забег по тем же правилам, что престиж (п. 65)', () => {
  beforeEach(() => {
    useGameStore.setState(fullGameState(NOW));
    useGameStore.setState((s) => ({
      prestige: { ...s.prestige, prestigeCount: 50, lifetimeQuantumPoints: 1e6 },
      megastructures: {
        ...s.megastructures,
        built: Object.fromEntries(
          Object.keys(MEGASTRUCTURES).map((id) => [id, { completedAt: 1, buildProgress: 100, active: true }]),
        ),
      },
    }));
    S().performAscension();
    expect(S().ascension.ascensionCount).toBe(3);
  });

  it('выдаёт обещанные стартовые кредиты, и они не считаются прогрессом забега', () => {
    expect(S().currency.credits.toNumber()).toBe(1000 + 30_000);
    expect(quantumPointsInputOf(S()).runCredits.toNumber()).toBe(0);
  });

  it('первая волна — с отсрочкой, врагов прошлого забега нет', () => {
    expect(S().combat.enemies).toEqual([]);
    expect(S().combat.waveEndsAt).toBe(0);
    // От вознесения, а не от загрузки страницы: INITIAL_COMBAT посчитан вместе с модулем.
    const seconds = Number(getTuningParam('combat.first_wave_delay_seconds')!.default);
    expect(S().combat.nextWaveAt - NOW).toBe(seconds * 1000);
    expect(S().randomEvents.nextEventAt - NOW).toBe(BASE_EVENT_INTERVAL_MIN);
  });

  it('карта — стартовая, как и поле; событие и запись о прошлой карте сняты', () => {
    expect(S().maps.currentMapId).toBe('map_crash_site');
    expect(S().maps.activeMapData).toBeNull();
    expect(S().maps.currentEvent).toBeNull();
    expect(S().maps.unlockedMaps).toContain('map_ice_giant');
  });

  it('ИКАР помнит себя, но не сказанное; сделки торговца обнулены', () => {
    expect(S().icarus.said).toEqual({});
    expect(S().icarus.archive).toEqual(['frag_1']);
    expect(S().icarus.verbosity).toBe('all');
    expect(S().npcTrader).toMatchObject({ met: true, deals: [], refreshAt: 0 });
  });

  it('главы нового цикла снова не оплачены', () => {
    expect(S().prestige.paidChapters).toEqual([]);
  });

  it('и галактики тоже: первое открытие в новом цикле снова платит (bigplan 72)', () => {
    expect(S().prestige.paidGalaxies).toEqual([]);
  });
});

describe('«Ещё попытка» карты дня (п. 66)', () => {
  it('вторая попытка начинается так же, как первая', () => {
    S().startDailyRun('2026-12-23', 4242);
    const first = JSON.parse(JSON.stringify(serializeGame(S())));

    // Прокачанная партия: улучшения, артефакты, вознесения, открытая биржа.
    const full = fullGameState(NOW);
    useGameStore.setState({ ...full, energyDemonRent: D(3) });
    S().startDailyRun('2026-12-23', 4242);
    const second = JSON.parse(JSON.stringify(serializeGame(S())));

    // Настройки интерфейса — не преимущество: их вторая попытка не отбирает.
    expect(second.uiPrefs).toEqual(full.uiPrefs);
    delete first.uiPrefs;
    delete second.uiPrefs;
    expect(second).toEqual(first);
  });
});

describe('случайные события', () => {
  it.each([
    ['новая игра', () => S().resetGame()],
    ['престиж', () => (allSteps(), S().performPrestige(), expect(S().prestige.prestigeCount).toBe(1))],
  ])('%s после часа игры начинается без события на первом шаге', (_name, restart) => {
    vi.setSystemTime(NOW + 3_600_000);
    restart();
    expect(S().randomEvents.nextEventAt).toBe(NOW + 3_600_000 + BASE_EVENT_INTERVAL_MIN);
    ticks(1);
    expect(S().randomEvents.eventHistory).toEqual([]);
  });
});
