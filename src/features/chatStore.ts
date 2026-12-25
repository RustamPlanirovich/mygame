/**
 * ЧАТ: ОБЩИЙ И ГИЛЬДЕЙСКИЙ (bigplan.md, пункты 12, 13)
 *
 * История подтягивается обычным GET при открытии панели, новые сообщения приходят по SSE
 * (см. utils/serverStream.ts). Разделение осознанное: поток ничего не хранит и пропущенное
 * во время разрыва не досылает, поэтому единственный способ увидеть прошлое — запросить его.
 */

import { create } from 'zustand';
import type { ChatMessagePayload } from '../utils/serverStream';
import { getAuthHeaders } from '../utils/settingsApi';
import { serverErrorText, type ServerRefusal } from '../core/i18n/serverError';
// Объявление «паузы между сменами имени»: без импорта из игры её не было бы в редакторе.
import '../core/constants/playerParams';

const API_URL = import.meta.env.VITE_API_URL || '';

export type ChatChannel = 'global' | 'guild';

/** Сколько сообщений держим в памяти на канал. */
const MAX_MESSAGES = 200;

/** Догрузка после обрыва: видит ли игрок сейчас чат. */
export interface CatchUp {
  isChatOpen: boolean;
}

interface ChatState {
  channel: ChatChannel;
  global: ChatMessagePayload[];
  guild: ChatMessagePayload[];
  loading: boolean;
  error: string | null;
  /** Всего непрочитанных — для бейджа на кнопке. */
  unread: number;
  /**
   * Непрочитанные по каналам (аудит 12.2026, п. 199). Одного счётчика не хватало: при открытом
   * общем чате сообщение гильдии считалось прочитанным, хотя игрок его не видел.
   */
  unreadBy: Record<ChatChannel, number>;
  /**
   * Набранное, но не отправленное — по каналам (bigplan 73). Панель закрыли посмотреть на карту, и сообщение пропадало;
   * в «Связи» так же (`contactDrafts`). По каналам — чтобы написанное своим не ушло в общий чат после смены вкладки.
   */
  drafts: Record<ChatChannel, string>;
  /** Модератор или администратор: показывать кнопку удаления. Право проверяет сервер. */
  canModerate: boolean;

  setChannel: (channel: ChatChannel) => void;
  setDraft: (channel: ChatChannel, text: string) => void;
  /** Принять сообщение из SSE. */
  receive: (message: ChatMessagePayload, isChatOpen: boolean) => void;
  /** Игрок видит открытый канал — непрочитанного в нём нет. */
  clearUnread: () => void;
  /** Убрать сообщение, удалённое модератором. */
  remove: (channel: ChatChannel, id: string) => void;
  /** Имя игрока сбросили — переписать его и под загруженными сообщениями. */
  rename: (playerId: string, name: string) => void;
  /** Удалить чужое сообщение (модератор). */
  moderate: (channel: ChatChannel, id: string) => Promise<void>;
  setCanModerate: (value: boolean) => void;

  /**
   * История канала. `catchUp` — дочитать пропущенное за разрыв связи: без индикатора загрузки
   * и ошибок в панели, а новые сообщения попадают в непрочитанные.
   */
  loadGlobalHistory: (catchUp?: CatchUp) => Promise<void>;
  loadGuildHistory: (guildId: string, catchUp?: CatchUp) => Promise<void>;
  /** `chapter` — глава автора: по ней отвечающая станция знает, о чём ему ещё рано. */
  sendGlobal: (text: string, chapter?: number) => Promise<{ ok: boolean; error?: string }>;
  sendGuild: (guildId: string, text: string, chapter?: number) => Promise<{ ok: boolean; error?: string }>;
  reset: () => void;
}

/** Понятный текст вместо кода ошибки сервера. Чат гильдии на бирже (marketStore) берёт его же. */
export function humanizeError(refusal: ServerRefusal | string | undefined, fallback = 'Не удалось отправить сообщение'): string {
  return serverErrorText(refusal, fallback, CHAT_ERROR_TEXT);
}

const CHAT_ERROR_TEXT: Record<string, string> = {
  TOO_FAST: 'Слишком часто — подождите секунду',
  TOO_MANY_MESSAGES: 'Слишком много сообщений подряд, подождите немного',
  INVALID_MESSAGE: 'Сообщение пустое или слишком длинное',
  NOT_IN_GUILD: 'Вы не состоите в гильдии',
  MESSAGE_NOT_FOUND: 'Сообщение уже удалено',
  MODERATOR_REQUIRED: 'Недостаточно прав, чтобы удалить сообщение',
};

/**
 * Добавить сообщение, не допустив дубликата.
 *
 * Дубликат реален: отправитель получает сообщение и в ответе на POST, и в своей же
 * SSE-рассылке, если сервер когда-нибудь начнёт присылать его и автору.
 */
function append(list: ChatMessagePayload[], message: ChatMessagePayload): ChatMessagePayload[] {
  if (list.some((m) => m.id === message.id)) return list;
  const next = [...list, message];
  return next.length > MAX_MESSAGES ? next.slice(next.length - MAX_MESSAGES) : next;
}

/**
 * Подставить историю с сервера, не потеряв то, что пришло по потоку, пока она ехала.
 * Список сервера главный: чего в нём нет среди старых, то удалил модератор.
 */
export function mergeHistory(
  current: ChatMessagePayload[],
  history: ChatMessagePayload[],
): ChatMessagePayload[] {
  const newest = history[history.length - 1];
  if (!newest) return [];
  const known = new Set(history.map((m) => m.id));
  const late = current.filter((m) => !known.has(m.id) && Number(m.id) > Number(newest.id));
  return [...history, ...late].slice(-MAX_MESSAGES);
}

/** Прибавить непрочитанные в канал, если игрок его сейчас не видит. */
function withUnread(
  state: Pick<ChatState, 'channel' | 'unread' | 'unreadBy'>,
  channel: ChatChannel,
  count: number,
  isChatOpen: boolean,
): Partial<ChatState> {
  if (count <= 0 || (isChatOpen && state.channel === channel)) return {};
  return {
    unread: state.unread + count,
    unreadBy: { ...state.unreadBy, [channel]: state.unreadBy[channel] + count },
  };
}

/** Состояние после прихода истории канала. */
function applyHistory(
  state: ChatState,
  channel: ChatChannel,
  history: ChatMessagePayload[],
  catchUp: CatchUp | undefined,
): Partial<ChatState> {
  const list = state[channel];
  const lastSeen = list[list.length - 1];
  // Канал ни разу не открывали — сколько в нём нового, сказать нечего.
  const missed = catchUp && lastSeen
    ? history.filter((m) => Number(m.id) > Number(lastSeen.id)).length
    : 0;
  return {
    [channel]: mergeHistory(list, history),
    ...(catchUp ? {} : { loading: false }),
    ...withUnread(state, channel, missed, catchUp?.isChatOpen ?? true),
  };
}

const NO_UNREAD: Record<ChatChannel, number> = { global: 0, guild: 0 };
const NO_DRAFTS: Record<ChatChannel, string> = { global: '', guild: '' };

export const useChatStore = create<ChatState>((set, get) => ({
  channel: 'global',
  global: [],
  guild: [],
  loading: false,
  error: null,
  unread: 0,
  unreadBy: NO_UNREAD,
  drafts: NO_DRAFTS,
  canModerate: false,

  setChannel: (channel) => set({ channel, error: null }),
  setDraft: (channel, text) => set((state) => ({ drafts: { ...state.drafts, [channel]: text } })),

  receive: (message, isChatOpen) => {
    set((state) => {
      const key = message.channel === 'guild' ? 'guild' : 'global';
      const updated = append(state[key], message);
      if (updated === state[key]) return state;

      return {
        [key]: updated,
        // Счётчик растёт, только если канал не на экране: иначе бейдж висел бы при открытом чате.
        ...withUnread(state, key, 1, isChatOpen),
      } as Partial<ChatState>;
    });
  },

  clearUnread: () =>
    set((state) => {
      const seen = state.unreadBy[state.channel];
      if (seen === 0) return state;
      return { unread: state.unread - seen, unreadBy: { ...state.unreadBy, [state.channel]: 0 } };
    }),

  remove: (channel, id) =>
    set((state) => ({ [channel]: state[channel].filter((m) => m.id !== id) }) as Partial<ChatState>),

  rename: (playerId, name) =>
    set((state) => {
      const renamed = (list: ChatMessagePayload[]) => list.map((m) => (m.playerId === playerId ? { ...m, playerName: name } : m));
      return { global: renamed(state.global), guild: renamed(state.guild) };
    }),

  moderate: async (channel, id) => {
    try {
      const response = await fetch(`${API_URL}/api/admin/chat/${channel}/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const data = await response.json();
      if (data.ok || data.error === 'MESSAGE_NOT_FOUND') get().remove(channel, id);
      set({ error: data.ok ? null : humanizeError(data, 'Не удалось удалить сообщение') });
    } catch {
      set({ error: 'Нет связи с сервером' });
    }
  },

  setCanModerate: (value) => set((state) => (state.canModerate === value ? state : { canModerate: value })),

  loadGlobalHistory: async (catchUp) => {
    if (!catchUp) set({ loading: true, error: null });
    try {
      const response = await fetch(`${API_URL}/api/chat/global`, { headers: getAuthHeaders() });
      const data = await response.json();
      if (!data.ok) {
        if (!catchUp) set({ loading: false, error: humanizeError(data, 'Не удалось загрузить сообщения') });
        return;
      }
      set((state) => applyHistory(state, 'global', data.messages ?? [], catchUp));
    } catch (e) {
      if (!catchUp) set({ loading: false, error: 'Нет связи с сервером' });
      console.warn('[chat] история общего чата:', e);
    }
  },

  loadGuildHistory: async (guildId, catchUp) => {
    if (!catchUp) set({ loading: true, error: null });
    try {
      const response = await fetch(`${API_URL}/api/guilds/${guildId}/chat`, {
        headers: getAuthHeaders(),
      });
      const data = await response.json();
      if (!data.ok) {
        if (!catchUp) set({ loading: false, error: humanizeError(data, 'Не удалось загрузить сообщения') });
        return;
      }
      // Гильдейский эндпоинт существовал до этой работы и channel не проставляет.
      const messages: ChatMessagePayload[] = (data.messages ?? []).map(
        (m: ChatMessagePayload) => ({ ...m, channel: 'guild' as const, guildId }),
      );
      // Сообщения прежней гильдии в чат новой не переносим.
      set((state) =>
        applyHistory(
          { ...state, guild: state.guild.filter((m) => (m.guildId ?? guildId) === guildId) },
          'guild',
          messages,
          catchUp,
        ),
      );
    } catch (e) {
      if (!catchUp) set({ loading: false, error: 'Нет связи с сервером' });
      console.warn('[chat] история чата гильдии:', e);
    }
  },

  sendGlobal: async (text, chapter) => {
    try {
      const response = await fetch(`${API_URL}/api/chat/global`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ message: text, chapter }),
      });
      const data = await response.json();
      if (!data.ok) {
        const error = humanizeError(data);
        set({ error });
        return { ok: false, error };
      }
      /*
       * Своё сообщение добавляем из ответа: сервер рассылает по SSE всем, и автор в эту
       * рассылку попадает — но полагаться на возврат по сети для собственного действия значит
       * показывать задержку там, где её быть не должно. Дубликат отсекается по id в append().
       */
      set((state) => ({ global: append(state.global, data.message), error: null }));
      return { ok: true };
    } catch {
      const error = 'Нет связи с сервером';
      set({ error });
      return { ok: false, error };
    }
  },

  sendGuild: async (guildId, text, chapter) => {
    try {
      const response = await fetch(`${API_URL}/api/guilds/${guildId}/chat`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ message: text, chapter }),
      });
      const data = await response.json();
      if (!data.ok) {
        const error = humanizeError(data);
        set({ error });
        return { ok: false, error };
      }
      set((state) => ({
        guild: append(state.guild, { ...data.message, channel: 'guild' }),
        error: null,
      }));
      return { ok: true };
    } catch {
      const error = 'Нет связи с сервером';
      set({ error });
      return { ok: false, error };
    }
  },

  reset: () => set({ global: [], guild: [], unread: 0, unreadBy: NO_UNREAD, drafts: NO_DRAFTS, error: null, loading: false }),
}));

/** Текущий список сообщений выбранного канала. */
export function selectActiveMessages(state: ChatState): ChatMessagePayload[] {
  return state.channel === 'guild' ? state.guild : state.global;
}
