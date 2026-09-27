/**
 * Размер сетки переживает перезагрузку страницы.
 *
 * ЧТО БЫЛО СЛОМАНО
 * Игрок жаловался: «после сохранения большой карты и перезагрузки видна не вся карта, а если
 * купить „Сектор: Расширение“ — карта открывается полностью, как должна быть».
 *
 * Причина — не в сохранении: и serializeGame, и оба загрузчика писали и читали grid.width
 * правильно. Сразу ПОСЛЕ восстановления loadGame/loadGameFromSave безусловно присваивали
 * сетке размеры карты (`width = mapDef.gridDimensions.width`). Но сетка законно растёт выше
 * размеров карты: buyUpgrade('sector_expansion') зовёт ensureGridSize на 18 + 2×уровень и на
 * карту не смотрит. Сохранённые 24×24 обрезались обратно до 16×16, а следующая покупка
 * исследования снова растила сетку до 18 + 2×уровень — отсюда и «исследование чинит карту».
 *
 * Здесь проверяется обе половины: что исследование действительно уводит сетку за размеры
 * карты (иначе тест ниже ничего не значит) и что синхронизация с картой её больше не режет.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBasePos, gridSizeForLoadedMap, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { MAP_DEFINITIONS, getMapDefinition } from '../core/constants/maps';

/** Стартовая квадратная карта: с неё начинается игра, на ней и ловился баг. */
const SQUARE_MAP = MAP_DEFINITIONS.find((m) => m.gridType === 'square')!;

beforeEach(() => {
  useGameStore.getState().resetGame();
});

describe('gridSizeForLoadedMap', () => {
  it('НЕ сжимает сетку, которая больше карты', () => {
    // Регрессия: ровно этот случай терял клетки после перезагрузки страницы.
    expect(gridSizeForLoadedMap({ width: 24, height: 24 }, { width: 16, height: 16 })).toEqual({
      width: 24,
      height: 24,
    });
  });

  it('расширяет сетку меньше карты до размеров карты', () => {
    // Ради этого синхронизация и существует: сейв со старой маленькой сеткой
    // должен получить всю площадь карты.
    expect(gridSizeForLoadedMap({ width: 12, height: 12 }, { width: 20, height: 20 })).toEqual({
      width: 20,
      height: 20,
    });
  });

  it('считает стороны независимо', () => {
    expect(gridSizeForLoadedMap({ width: 30, height: 10 }, { width: 16, height: 16 })).toEqual({
      width: 30,
      height: 16,
    });
  });

  it('совпадающие размеры оставляет как есть', () => {
    const same = gridSizeForLoadedMap({ width: 16, height: 16 }, { width: 16, height: 16 });
    expect(same).toEqual({ width: 16, height: 16 });
  });
});

describe('«Сектор: Расширение» и загрузка сейва', () => {
  /**
   * Кладёт в базовый буфер заведомо достаточно ресурсов на ОДНУ покупку.
   * Вызывать перед каждой: buyUpgrade в конце обрезает базовый буфер по вместимости
   * складов (clampBaseBufferToCaps), поэтому «залить один раз на всё» не работает.
   */
  const fundBase = () => {
    useGameStore.setState((s) => ({
      grid: {
        ...s.grid,
        buffers: {
          ...s.grid.buffers,
          base: { ...s.grid.buffers.base, energy: '1e12', steel: '1e12' },
        },
      },
    }));
  };

  it('исследование растит сетку ВЫШЕ размеров карты', () => {
    useGameStore.getState().startMap(SQUARE_MAP.id as never);
    const mapSize = getMapDefinition(SQUARE_MAP.id)!.gridDimensions;
    expect(useGameStore.getState().grid.width).toBe(mapSize.width);

    for (let i = 0; i < 3; i++) {
      fundBase();
      useGameStore.getState().buyUpgrade('sector_expansion');
    }

    const grown = useGameStore.getState().grid.width;
    expect(useGameStore.getState().research.levels.sector_expansion).toBe(3);
    // 18 (BASE_GRID_SIZE) + 2 за уровень — и это больше карты, иначе баг был бы незаметен.
    expect(grown).toBe(24);
    expect(grown).toBeGreaterThan(mapSize.width);
  });

  it('синхронизация с картой сохраняет выращенную сетку', () => {
    useGameStore.getState().startMap(SQUARE_MAP.id as never);
    for (let i = 0; i < 3; i++) {
      fundBase();
      useGameStore.getState().buyUpgrade('sector_expansion');
    }

    const grid = useGameStore.getState().grid;
    const mapSize = getMapDefinition(SQUARE_MAP.id)!.gridDimensions;

    // То, что делают loadGame и loadGameFromSave сразу после восстановления сейва.
    expect(gridSizeForLoadedMap(grid, mapSize)).toEqual({
      width: grid.width,
      height: grid.height,
    });
  });
});

/**
 * Перезагрузка страницы не меняет поле (просьба Rustam).
 *
 * Было: загрузка растила сетку до `18 + 2×уровень` независимо от карты. На «Бесплодной Луне»
 * (12×12) каждая перезагрузка давала 18×18 с новой случайной полосой жил, хотя игрок ничего
 * не покупал. Тест идёт через настоящие loadGame и loadGameFromSave: оба пути собирают сетку
 * по-своему, и чинить надо было оба.
 */
describe('перезагрузка сохраняет поле как есть', () => {
  const SMALL = MAP_DEFINITIONS.find((m) => m.gridType === 'square' && m.gridDimensions.width < 18)!;

  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

  const stubApi = (data: unknown) => {
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (k === 'authToken' ? 'test-token' : null),
      setItem: () => undefined,
      removeItem: () => undefined,
      clear: () => undefined,
      key: () => null,
      length: 0,
    } as unknown as Storage);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = String(url);
        if (u.includes('/api/saves/latest/manual') || /\/api\/saves\/\d+$/.test(u)) {
          return json({ ok: true, save: { id: 7, revision: 3, name: 'test', save_type: 'manual', data } });
        }
        return json({ ok: true });
      }),
    );
  };

  /** Партия на маленькой карте; `levels` уровней расширения куплено по-честному. */
  const smallMapSave = (levels: number) => {
    useGameStore.setState((s) => ({ stats: { ...s.stats, totalPlayTime: 10 * 3600 } }));
    useGameStore.getState().startMap(SMALL.id as never);
    for (let i = 0; i < levels; i++) {
      useGameStore.setState((s) => ({
        grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '1e12', steel: '1e12' } } },
      }));
      useGameStore.getState().buyUpgrade('sector_expansion');
    }
    const grid = useGameStore.getState().grid;
    const data = { ...serializeGame(useGameStore.getState()), savedAt: Date.now() };
    useGameStore.getState().resetGame();
    return { data, grid };
  };

  afterEach(async () => {
    // Загрузка дописывает id слота на сервер, не дожидаясь вызывающего.
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    useGameStore.getState().resetGame();
  });

  it.each([
    ['loadGame', () => useGameStore.getState().loadGame()],
    ['loadGameFromSave', () => useGameStore.getState().loadGameFromSave(7)],
  ])('%s: карта 12×12 остаётся 12×12 с теми же жилами', async (_name, load) => {
    const { data, grid } = smallMapSave(0);
    expect(grid.width).toBeLessThan(18);
    stubApi(data);

    await load();

    const loaded = useGameStore.getState().grid;
    expect({ width: loaded.width, height: loaded.height }).toEqual({ width: grid.width, height: grid.height });
    expect(loaded.deposits).toEqual(grid.deposits);
  });

  it.each([
    ['loadGame', () => useGameStore.getState().loadGame()],
    ['loadGameFromSave', () => useGameStore.getState().loadGameFromSave(7)],
  ])('%s: расширенное поле и закреплённая база переживают загрузку', async (_name, load) => {
    const { data, grid } = smallMapSave(2);
    expect(grid.width).toBe(SMALL.gridDimensions.width + 4);
    stubApi(data);

    await load();

    const loaded = useGameStore.getState().grid;
    expect({ width: loaded.width, height: loaded.height }).toEqual({ width: grid.width, height: grid.height });
    // База закреплена расширением — и именно закреплённая клетка должна приехать из сейва,
    // а не центр выросшего поля.
    expect(grid.basePos).toBeTruthy();
    expect(loaded.basePos).toEqual(grid.basePos);
    expect(getBasePos(loaded)).toEqual(getBasePos(grid));
    expect(loaded.deposits).toEqual(grid.deposits);
  });
});
