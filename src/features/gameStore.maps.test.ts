/**
 * Запуск карты и геометрия сетки (bigplan.md, пункты 21, 31).
 *
 * ЗАЧЕМ ЭТОТ ФАЙЛ
 * Гексагональную сетку нельзя было увидеть в игре вообще. Не потому, что рендер не умел её
 * рисовать, а потому что до hex-карт нельзя было дойти: startMap проверял массив
 * maps.unlockedMaps, а тот пополняется единственным местом (completeMap), которое ниоткуда
 * не вызывается. Массив навсегда оставался стартовой парой КВАДРАТНЫХ карт, все четыре
 * гексагональные закрыты требованиями — и «Начать игру» на доступной карте не делало ничего.
 *
 * Здесь проверяется правило запуска. Переключателя геометрии вместе с картой больше нет: все
 * карты гексовые (bigplan 50), и разойтись рисунку и соседству негде.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { calculateCost, useGameStore } from './gameStore';
import { BUILDINGS_WITH_PROXIMITY } from '../core/constants/buildings';
import { getBasePos } from '../core/systems/baseGrid';
import { MAP_DEFINITIONS, getMapDefinition, getUnlockedMaps } from '../core/constants/maps';
import type { MapId } from '../core/gameTypes.maps';
import { INITIAL_RESEARCH } from '../core/constants/initialState';
import { mapUnlockProgressOf, resolveRunMap } from '../core/systems/mapRun';
import { SCENARIO } from '../core/constants/scenario';

/** Карта, закрытая требованием технологии. */
const TECH_MAP = getMapDefinition('map_crystal_caves')!;
/** Стартовая планета: открыта сразу. */
const CRASH_MAP = getMapDefinition('map_crash_site')!;

beforeEach(() => {
  useGameStore.getState().resetGame();
});

/** Выполняет требование карты — ровно то, что показывает доступность на экране выбора. */
function satisfyRequirement(mapId: string) {
  const map = getMapDefinition(mapId)!;
  const req = map.unlockRequirement;

  if (req.type === 'technology' && req.technologyId) {
    useGameStore.setState((s) => ({
      research: {
        ...s.research,
        technologies: { ...s.research.technologies, [req.technologyId!]: true },
      },
    }));
  } else if (req.type === 'ascension') {
    useGameStore.setState((s) => ({
      ascension: { ...s.ascension, ascensionCount: req.ascensionLevel ?? 0 },
    }));
  } else if (req.type === 'playtime') {
    useGameStore.setState((s) => ({
      stats: { ...s.stats, totalPlayTime: (req.playtimeHours ?? 0) * 3600 },
    }));
  }
}

describe('startMap и разблокировка', () => {
  it('карта, требование которой выполнено, ЗАПУСКАЕТСЯ', () => {
    // Регрессия: раньше здесь ничего не происходило — карта не значилась в unlockedMaps.
    expect(useGameStore.getState().maps.unlockedMaps).not.toContain(TECH_MAP.id);

    satisfyRequirement(TECH_MAP.id);
    useGameStore.getState().startMap(TECH_MAP.id as any);

    const { maps, grid } = useGameStore.getState();
    expect(maps.currentMapId).toBe(TECH_MAP.id);
    expect(maps.activeMapData?.mapId).toBe(TECH_MAP.id);
    expect(grid.width).toBe(TECH_MAP.gridDimensions.width);
    expect(grid.height).toBe(TECH_MAP.gridDimensions.height);
  });

  it('карта с невыполненным требованием не запускается', () => {
    const before = useGameStore.getState().maps.currentMapId;
    useGameStore.getState().startMap(TECH_MAP.id as any);
    expect(useGameStore.getState().maps.currentMapId).toBe(before);
  });

  it('запущенная карта попадает в unlockedMaps — две системы сходятся', () => {
    satisfyRequirement(TECH_MAP.id);
    useGameStore.getState().startMap(TECH_MAP.id as any);
    expect(useGameStore.getState().maps.unlockedMaps).toContain(TECH_MAP.id);
  });

  it('планета, где уже был, открыта и после сброса технологий — и на экране выбора, и в сторе (bigplan 73)', () => {
    const shown = () => getUnlockedMaps(mapUnlockProgressOf(useGameStore.getState())).map((map) => map.id);
    expect(shown()).not.toContain(TECH_MAP.id);
    satisfyRequirement(TECH_MAP.id);
    useGameStore.getState().startMap(TECH_MAP.id as any);
    // Технологии и поле обнуляет престиж; `unlockedMaps` он бережёт.
    useGameStore.setState((s) => ({
      research: INITIAL_RESEARCH,
      maps: { ...s.maps, currentMapId: 'map_crash_site' },
      prestige: { ...s.prestige, prestigeCount: 6 },
    }));
    expect(shown()).toContain(TECH_MAP.id);
    expect(resolveRunMap(useGameStore.getState(), TECH_MAP.id as MapId)).toBe(TECH_MAP.id);
  });

  it('экран выбора и стор согласны по каждой планете', () => {
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, prestigeCount: 6 } }));
    const state = useGameStore.getState();
    const shown = new Set(getUnlockedMaps(mapUnlockProgressOf(state)).map((map) => map.id));
    for (const { id } of MAP_DEFINITIONS) expect(resolveRunMap(state, id as MapId) === id, id).toBe(shown.has(id));
  });
});


/*
 * Регрессия: переход на новую карту оставлял счётчики зданий от предыдущей.
 *
 * Поле стиралось, а `building.count` — нет, и цена (`baseCost × costFactor^count`) оставалась
 * набитой на прошлой карте. На «Бесплодной Луне» это был тупик: Малый Конденсатор, который
 * ЕДИНСТВЕННЫЙ поднимает лимит энергии в начале, стоил больше самого лимита.
 */
describe('счётчики зданий на новой карте', () => {
  const BATTERY = 'battery_mk1';

  /** Ставит счётчик зданию так, будто игрок настроил их на прошлой карте. */
  function pretendBuilt(buildingId: string, count: number) {
    useGameStore.setState((s) => ({
      buildings: s.buildings.map((b) => (b.id === buildingId ? { ...b, count } : b)),
    }));
  }

  it('счётчик обнуляется вместе с полем', () => {
    pretendBuilt(BATTERY, 21);
    useGameStore.getState().startMap(CRASH_MAP.id as any);

    const battery = useGameStore.getState().buildings.find((b) => b.id === BATTERY)!;
    expect(battery.count).toBe(0);
  });

  it('цена первого здания на новой карте — базовая, а не набитая на прошлой', () => {
    const base = calculateCost(
      BUILDINGS_WITH_PROXIMITY.find((b) => b.id === BATTERY)!,
      1,
    ).energy!;

    pretendBuilt(BATTERY, 21);
    useGameStore.getState().startMap(CRASH_MAP.id as any);

    const battery = useGameStore.getState().buildings.find((b) => b.id === BATTERY)!;
    const cost = calculateCost(battery, 1).energy!;

    expect(cost.toNumber()).toBeCloseTo(base.toNumber(), 6);
    // И он по карману: лимит энергии на старте карты его перекрывает.
    expect(cost.lte(useGameStore.getState().resources.energy.max)).toBe(true);
  });

  it('здания на орбитальных платформах карту переживают — их счётчики остаются', () => {
    pretendBuilt(BATTERY, 5);
    // Платформа не принадлежит карте: два конденсатора на ней продолжают стоять.
    useGameStore.setState((s) => ({
      galaxies: {
        ...s.galaxies,
        platforms: [
          { id: 'p1', grid: { tiles: { '1,1': BATTERY, '2,2': BATTERY } } } as any,
        ],
      },
    }));

    useGameStore.getState().startMap(CRASH_MAP.id as any);

    const battery = useGameStore.getState().buildings.find((b) => b.id === BATTERY)!;
    expect(battery.count).toBe(2);
  });

  it('незавершённые работы прошлой карты не переезжают на новую', () => {
    useGameStore.setState((s) => ({
      grid: {
        ...s.grid,
        tileJobs: {
          '3,3': { kind: 'build', buildingId: BATTERY, startedAt: 0, duration: 1000 } as any,
        },
      },
    }));

    useGameStore.getState().startMap(CRASH_MAP.id as any);
    expect(useGameStore.getState().grid.tileJobs).toEqual({});
  });
});

/**
 * Перелёт как часть перезапуска протокола (Scens/17, §4.7).
 *
 * Отдельной кнопки «Карты» больше нет: планету следующего забега выбирают на экране
 * престижа. Проверяется три вещи: выбор работает с пятой главы и только для открытой карты;
 * забег действительно начинается на выбранной планете (геометрия, размер, currentMapId); и
 * престиж с гекс-карты без выбора возвращает на квадратное место крушения, а не оставляет
 * гекс-геометрию на квадратном поле, как было раньше.
 */
describe('перезапуск протокола с выбором планеты', () => {
  const enoughForPrestige = (prestigeCount: number) =>
    useGameStore.setState((s) => ({
      // Прогресс забега, иначе престиж ничего не делает.
      currency: { ...s.currency, credits: s.currency.credits.add(1e9) },
      prestige: { ...s.prestige, prestigeCount },
      // Ворота главы (Scens/19, этап 0.3): без пройденных шагов престижа нет.
      scenario: { ...s.scenario, completedIds: SCENARIO.map((step) => step.id) },
    }));

  it('с пятой главы забег начинается на выбранной открытой планете', () => {
    satisfyRequirement(TECH_MAP.id);
    enoughForPrestige(4);

    useGameStore.getState().performPrestige(TECH_MAP.id as any);

    const { maps, grid, prestige } = useGameStore.getState();
    expect(prestige.prestigeCount).toBe(5);
    expect(maps.currentMapId).toBe(TECH_MAP.id);
    expect(grid.width).toBe(TECH_MAP.gridDimensions.width);
    expect(grid.height).toBe(TECH_MAP.gridDimensions.height);
    expect(Object.keys(grid.tiles)).toHaveLength(0);
  });

  it('до пятой главы выбор игнорируется: протокол перезапускается на месте крушения', () => {
    satisfyRequirement(TECH_MAP.id);
    enoughForPrestige(1);

    useGameStore.getState().performPrestige(TECH_MAP.id as any);

    expect(useGameStore.getState().prestige.prestigeCount).toBe(2);
    expect(useGameStore.getState().maps.currentMapId).toBe('map_crash_site');
  });

  it('запертую планету выбрать нельзя даже в пятой главе', () => {
    enoughForPrestige(4);

    useGameStore.getState().performPrestige(TECH_MAP.id as any);

    expect(useGameStore.getState().maps.currentMapId).toBe('map_crash_site');
  });

  it('престиж с другой карты без выбора возвращает на место крушения', () => {
    satisfyRequirement(TECH_MAP.id);
    useGameStore.getState().startMap(TECH_MAP.id as any);
    expect(useGameStore.getState().maps.currentMapId).toBe(TECH_MAP.id);
    enoughForPrestige(0);

    useGameStore.getState().performPrestige();

    const { maps, grid } = useGameStore.getState();
    expect(maps.currentMapId).toBe('map_crash_site');
    expect(grid.width).toBe(getMapDefinition('map_crash_site')!.gridDimensions.width);
  });
});

/**
 * «Сектор: Расширение» — единственное, что меняет размер поля (просьба Rustam).
 *
 * Формула была `18 + 2×уровень` для любой карты: на «Бесплодной Луне» (12×12) первый уровень
 * давал сразу 20×20, а загрузка сейва без всякой покупки растила поле до 18×18. Ещё поле росло
 * само при отдалении колесом. Теперь — размер карты плюс два ряда за уровень, а база остаётся
 * на своей клетке: поле растёт вправо и вниз, и центр уезжал бы с каждым уровнем.
 */
describe('расширение сектора', () => {
  const SMALL = MAP_DEFINITIONS.find((m) => m.gridDimensions.width < 18)!;
  const fund = () =>
    useGameStore.setState((s) => ({
      grid: {
        ...s.grid,
        buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '1e9', steel: '1e9' } },
      },
      resources: {
        ...s.resources,
        energy: { ...s.resources.energy, amount: s.resources.energy.amount.add(1e9), max: s.resources.energy.max.add(1e9) },
        steel: { ...s.resources.steel, amount: s.resources.steel.amount.add(1e9), max: s.resources.steel.max.add(1e9) },
      },
    }));

  it('на маленькой карте уровень добавляет ровно два ряда, а не дотягивает до 18', () => {
    satisfyRequirement(SMALL.id);
    useGameStore.getState().startMap(SMALL.id as any);
    const before = useGameStore.getState().grid;
    expect({ width: before.width, height: before.height }).toEqual(SMALL.gridDimensions);

    fund();
    useGameStore.getState().buyUpgrade('sector_expansion');
    const after = useGameStore.getState().grid;
    expect({ width: after.width, height: after.height }).toEqual({
      width: SMALL.gridDimensions.width + 2,
      height: SMALL.gridDimensions.height + 2,
    });
  });

  it('база не переезжает, а старые клетки поля не меняются', () => {
    satisfyRequirement(SMALL.id);
    useGameStore.getState().startMap(SMALL.id as any);
    const before = useGameStore.getState().grid;
    const baseBefore = getBasePos(before);

    fund();
    useGameStore.getState().buyUpgrade('sector_expansion');
    fund();
    useGameStore.getState().buyUpgrade('sector_expansion');
    const after = useGameStore.getState().grid;

    expect(getBasePos(after)).toEqual(baseBefore);
    // Центр нового поля — другая клетка: без закрепления база уехала бы туда.
    expect({ x: Math.floor(after.width / 2), y: Math.floor(after.height / 2) }).not.toEqual(baseBefore);
    for (const [key, deposit] of Object.entries(before.deposits ?? {})) {
      expect(after.deposits?.[key], key).toBe(deposit);
    }
  });

  it('перелёт с купленными уровнями сразу даёт карту нужного размера', () => {
    fund();
    useGameStore.getState().buyUpgrade('sector_expansion');
    satisfyRequirement(SMALL.id);
    useGameStore.getState().startMap(SMALL.id as any);
    const grid = useGameStore.getState().grid;
    // Иначе поле дорастало бы до уровней при следующей загрузке сейва.
    expect({ width: grid.width, height: grid.height }).toEqual({
      width: SMALL.gridDimensions.width + 2,
      height: SMALL.gridDimensions.height + 2,
    });
    expect(grid.basePos ?? null).toBeNull();
  });
});
