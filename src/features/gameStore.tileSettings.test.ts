/**
 * Продвинутые настройки зданий обязаны переживать загрузку сейва.
 *
 * `serializeGame` писал `grid.tileSettings` в сейв с самой «Фазы 5», а вот обе рукописные
 * ветки восстановления в gameStore (`loadGameFromSave` и `loadGame`) перечисляют поля grid
 * по одному и про tileSettings просто забыли: базой шёл `...state.grid`, то есть пустой
 * INITIAL. Снаружи это выглядело как «изменения в продвинутых настройках не сохраняются» —
 * режим, приоритеты, авто-продажа и правила жили до первой перезагрузки страницы.
 *
 * Тест идёт через настоящий `loadGameFromSave` (с заглушками localStorage и fetch), потому что
 * ломалась именно эта ветка: сериализация и `deserializeGame` работали всё это время верно.
 */

import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { deserializeGame, serializeGame } from './gameSave';
import type { GameState } from '../core/gameTypes';

/** Токен нужен только чтобы `isAuthenticated()` пропустил загрузку дальше. */
const fakeLocalStorage = () => {
  const map = new Map<string, string>([['authToken', 'test-token']]);
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    length: 0,
  } as unknown as Storage;
};

describe('загрузка сейва: продвинутые настройки зданий', () => {
  const TILE = '3,3';
  let savePayload: Record<string, unknown>;

  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeLocalStorage());

    // Ставим здание и настраиваем его так, как это делает панель настроек.
    useGameStore.setState((s) => ({
      grid: { ...s.grid, tiles: { ...s.grid.tiles, [TILE]: 'iron_mine' } },
    }));
    const store = useGameStore.getState();
    store.setBuildingMode(TILE, 'economy');
    store.updateAutoSell(TILE, { enabled: true, resource: 'ore', threshold: 60, keepAmount: '0' });
    store.upsertBuildingRule(TILE, {
      id: 'rule_test',
      enabled: true,
      match: 'all',
      triggers: [{ id: 'rule_test_t0', metric: 'energy_coverage', op: 'lt', value: 50 }],
      action: { type: 'disable' },
    });

    savePayload = serializeGame(useGameStore.getState() as unknown as GameState) as unknown as Record<string, unknown>;

    // Полная перезагрузка страницы: в памяти снова пустые настройки.
    useGameStore.setState((s) => ({ grid: { ...s.grid, tileSettings: {} } }));

    // Сейв приходит через HTTP, поэтому прогоняем его через JSON — как в реальности.
    const wire = JSON.parse(JSON.stringify(savePayload));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        new Response(
          JSON.stringify(
            String(url).startsWith('/api/saves/')
              ? { ok: true, save: { id: 1, revision: 1, data: wire } }
              : { ok: true },
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useGameStore.getState().resetGame();
  });

  /** Обе ветки восстановления забыли tileSettings, поэтому проверяются обе. */
  const expectRestored = () => {
    const settings = useGameStore.getState().grid.tileSettings?.[TILE];
    expect(settings).toBeDefined();
    expect(settings?.mode).toBe('economy');
    expect(settings?.autoSell).toEqual([
      { enabled: true, resource: 'ore', threshold: 60, keepAmount: '0' },
    ]);
    expect(settings?.rules?.map((r) => r.id)).toEqual(['rule_test']);
  };

  it('loadGameFromSave: режим, авто-продажа и правила возвращаются', async () => {
    const res = await useGameStore.getState().loadGameFromSave(1);
    expect(res.ok).toBe(true);
    expectRestored();
  });

  // Ветка перезагрузки страницы: App вызывает именно loadGame, а не loadGameFromSave.
  it('loadGame: настройки возвращаются при входе в игру', async () => {
    await useGameStore.getState().loadGame();
    expectRestored();
  });

  // Износ, приоритеты и лимиты игра не читала никогда — из старых сейвов они уходят (аудит 12.2026, п. 71).
  it('старые поля без дела в новый сейв не переносятся', async () => {
    const settings = (savePayload.grid as { tileSettings: Record<string, object> }).tileSettings;
    Object.assign(settings[TILE], { health: 40, outputPriority: 5, inputPriorities: { ore: 1 }, storageLimits: [], stats: {} });
    const { grid } = deserializeGame(savePayload);
    expect(Object.keys(grid!.tileSettings![TILE]).sort()).toEqual(['autoSell', 'buildingId', 'mode', 'rules', 'tileKey']);
  });

  /*
   * Сброс при уходе со страницы и выход из аккаунта зовут saveGame поверх таймера автосейва.
   * Две записи разом — это 409 на второй, поэтому они идут по очереди. Раньше опоздавшая получала
   * SAVE_IN_FLIGHT и пропадала вместе с настройкой, ради которой её звали (аудит 12.2026, п. 22).
   */
  it('настройка, изменённая во время автосейва, уезжает следующей записью', async () => {
    await useGameStore.getState().loadGame();
    const bodies: any[] = [];
    let active = 0;
    let overlapped = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'PUT' && _url === '/api/saves') {
          overlapped ||= ++active > 1;
          const raw = init.body;
          bodies.push(JSON.parse(raw instanceof ArrayBuffer ? gunzipSync(Buffer.from(raw)).toString('utf8') : String(raw)));
          await new Promise((resolve) => setTimeout(resolve, 5));
          active--;
        }
        return new Response(JSON.stringify({ ok: true, save: { id: 1, revision: bodies.length + 1 } }), { status: 200 });
      }),
    );

    const auto = useGameStore.getState().saveGame('timer');
    useGameStore.getState().setBuildingMode(TILE, 'overclock');
    const leaving = useGameStore.getState().saveGame('leave');

    expect(await auto).toEqual({ ok: true });
    expect(await leaving).toEqual({ ok: true });
    expect(overlapped).toBe(false);
    expect(bodies.map((b) => b.data.grid.tileSettings[TILE].mode)).toEqual(['economy', 'overclock']);
  });
});
