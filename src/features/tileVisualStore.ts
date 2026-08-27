/**
 * ОБЩИЙ ВНЕШНИЙ ВИД ТАЙЛОВ: СТОР КЛИЕНТА.
 *
 * Держит конфигурацию, приехавшую с сервера (одну на всех игроков), и черновик редактора.
 *
 * ПОЧЕМУ ЧЕРНОВИК ЖИВЁТ ЗДЕСЬ, А НЕ В КОМПОНЕНТЕ РЕДАКТОРА. Правка должна быть видна на самой
 * карте сразу, до сохранения — иначе «подвинуть иконку на два пикселя» превращается в цикл
 * «сохранил всем → посмотрел → откатил». Черновик виден только этому админу и живёт до закрытия
 * редактора; на сервер уходит только по кнопке.
 *
 * `revision` — счётчик, по которому перерисовывается сетка. Pixi-рендер читает конфигурацию
 * не через подписку (в кадровом цикле хуков нет), а разово через getTileVisuals(); чтобы кадр
 * пересобрался, эффект отрисовки держит revision в зависимостях.
 */

import { create } from 'zustand';
import {
  normalizeTileVisual,
  defaultTileVisual,
  type TileVisual,
} from '../core/tiles/tileVisual';
import { setIconOverrides } from '../core/tiles/iconOverrides';
import {
  fetchTileVisuals,
  saveTileVisuals,
  type TileVisualConfig,
} from '../utils/tileVisualApi';

type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface TileVisualState {
  /** Что сохранено на сервере. */
  entries: Record<string, TileVisual>;
  /** Несохранённая правка администратора; null — редактор ничего не менял. */
  draft: Record<string, TileVisual> | null;
  version: number;
  /** id применённой сейчас конфигурации из истории; null — её удалили либо истории нет. */
  appliedPresetId: number | null;
  status: LoadStatus;
  error: string | null;
  /** Меняется при любом изменении вида — на него смотрит рендер сетки. */
  revision: number;

  ensureLoaded: () => Promise<void>;
  reload: () => Promise<void>;
  applyRemote: (config: TileVisualConfig) => void;
  setDraft: (entries: Record<string, TileVisual>) => void;
  clearDraft: () => void;
  save: (
    entries: Record<string, TileVisual>,
    options?: { label?: string; presetId?: number },
  ) => Promise<void>;
}

/** Нормализация всего набора: сервер мог отдать запись, которую клиент этой версии не знает. */
function normalizeEntries(raw: Record<string, TileVisual> | undefined): Record<string, TileVisual> {
  const out: Record<string, TileVisual> = {};
  for (const [key, value] of Object.entries(raw ?? {})) {
    out[key] = normalizeTileVisual(value, defaultTileVisual(key));
  }
  return out;
}

/**
 * Публикует иконочную часть настроек в реестр, из которого её читает GameIcon.
 *
 * Отдельный канал, а не подписка компонента на стор: примитив `components/ui/icons` лежит
 * ниже слоя features/ и не должен о нём знать (см. core/tiles/iconOverrides.ts).
 */
function publishIcons(visuals: Record<string, TileVisual>): Record<string, TileVisual> {
  setIconOverrides(visuals);
  return visuals;
}

export const useTileVisualStore = create<TileVisualState>((set, get) => ({
  entries: {},
  draft: null,
  version: 0,
  appliedPresetId: null,
  status: 'idle',
  error: null,
  revision: 0,

  ensureLoaded: async () => {
    const { status } = get();
    if (status === 'loading' || status === 'ready') return;
    await get().reload();
  },

  reload: async () => {
    set({ status: 'loading', error: null });
    try {
      const config = await fetchTileVisuals();
      set((s) => ({
        entries: publishIcons(normalizeEntries(config.entries)),
        version: config.version,
        appliedPresetId: config.appliedPresetId,
        status: 'ready',
        error: null,
        revision: s.revision + 1,
      }));
    } catch (e) {
      /*
       * Ошибка загрузки — не повод ломать игру: без конфигурации карта рисуется значениями
       * по умолчанию, ровно как до появления редактора.
       */
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  },

  applyRemote: (config) => {
    /*
     * Черновик сбрасываем: сервер только что сказал, как теперь выглядит карта у всех, и
     * держать поверх этого свою неотправленную правку значит смотреть на мир, которого нет.
     * Потерять при этом можно только НЕсохранённые изменения второго администратора —
     * случай редкий, а альтернатива (молча разъехаться с сервером) хуже.
     */
    set((s) => ({
      entries: publishIcons(normalizeEntries(config.entries)),
      version: config.version,
      appliedPresetId: config.appliedPresetId,
      draft: null,
      status: 'ready',
      revision: s.revision + 1,
    }));
  },

  setDraft: (entries) => {
    set((s) => ({ draft: publishIcons(entries), revision: s.revision + 1 }));
  },

  clearDraft: () => {
    if (get().draft === null) return;
    // Возвращаем интерфейсу сохранённый вид: черновик был виден только этому админу.
    set((s) => ({ draft: null, entries: publishIcons(s.entries), revision: s.revision + 1 }));
  },

  save: async (entries, options) => {
    const config = await saveTileVisuals(entries, options);
    set((s) => ({
      entries: publishIcons(normalizeEntries(config.entries)),
      version: config.version,
      appliedPresetId: config.appliedPresetId,
      draft: null,
      status: 'ready',
      error: null,
      revision: s.revision + 1,
    }));
  },
}));

/**
 * Действующий набор для рендера: черновик редактора важнее сохранённого.
 * Функция, а не селектор: её зовёт кадровый цикл pixi, где хуков нет.
 */
export function getTileVisuals(): Readonly<Record<string, TileVisual>> {
  const state = useTileVisualStore.getState();
  return state.draft ?? state.entries;
}
