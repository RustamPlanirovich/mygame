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
import { mentionsName } from '../core/i18n/mentions';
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
  /**
   * Игрок листает старое: канал открыт, но новых сообщений он не видит. Они приходили молча, а метка гасла, будто
   * прочитаны (bigplan 77). Ставит ChatPanel.
   */
  scrolledUp: boolean;
  /** Канал, за которым пришли по ссылке: панель открывается на нём, даже если ждёт ответ в «Связи». */
  asked: ChatChannel | null;
  /** Модератор или администратор: показывать кнопку удаления. Право проверяет сервер. */
  canModerate: boolean;

  setChannel: (channel: ChatChannel) => void;
  /** Попросить канал у панели, которая сейчас откроется. null — уже открылась. */
  askChannel: (channel: ChatChannel | null) => void;
  setDraft: (channel: ChatChannel, text: string) => void;
  /** Принять сообщение из SSE. */
  receive: (message: ChatMessagePayload, isChatOpen: boolean) => void;
  /** Игрок видит канал (по умолчанию — открытый) — непрочитанного в нём нет. */
  clearUnread: (channel?: ChatChannel) => void;
  setScrolledUp: (scrolledUp: boolean) => void;
  /** Гильдии больше нет: её переписка, счётчик и черновик уходят вместе с ней. */
  forgetGuild: () => void;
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

/** Понятный текст вместо кода ошибки сервера. */
export function humanizeError(
  refusal: (ServerRefusal & { retryAfterMs?: number }) | string | undefined,
  fallback = 'Не удалось отправить сообщение',
): string {
  // Сколько ждать, знает сервер: «подождите немного» висело и тогда, когда писать уже можно (bigplan 77).
  if (typeof refusal === 'object' && refusal?.error === 'TOO_MANY_MESSAGES' && refusal.retryAfterMs) {
    return `Слишком много сообщений подряд. Следующее — через ${Math.ceil(refusal.retryAfterMs / 1000)} с.`;
  }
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
  state: Pick<ChatState, 'channel' | 'unread' | 'unreadBy' | 'scrolledUp'>,
  channel: ChatChannel,
  count: number,
  isChatOpen: boolean,
): Partial<ChatState> {
  if (count <= 0 || (isChatOpen && state.channel === channel && !state.scrolledUp)) return {};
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
  scrolledUp: false,
  asked: null,
  canModerate: false,

  setChannel: (channel) => set({ channel, error: null }),
  askChannel: (asked) => set((state) => ({ asked, channel: asked ?? state.channel })),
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

  clearUnread: (channel) =>
    set((state) => {
      const seen = channel ?? state.channel;
      const count = state.unreadBy[seen];
      if (count === 0) return state;
      return { unread: state.unread - count, unreadBy: { ...state.unreadBy, [seen]: 0 } };
    }),

  setScrolledUp: (scrolledUp) => set((state) => (state.scrolledUp === scrolledUp ? state : { scrolledUp })),

  forgetGuild: () =>
    set((state) => ({
      guild: [],
      unread: state.unread - state.unreadBy.guild,
      unreadBy: { ...state.unreadBy, guild: 0 },
      drafts: { ...state.drafts, guild: '' },
    })),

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

  sendGlobal: (text, chapter) => send('global', '/api/chat/global', { message: text, chapter }),
  sendGuild: (guildId, text, chapter) => send('guild', `/api/guilds/${guildId}/chat`, { message: text, chapter }),

  reset: () => set({ global: [], guild: [], unread: 0, unreadBy: NO_UNREAD, drafts: NO_DRAFTS, scrolledUp: false, asked: null, error: null, loading: false }),
}));

async function send(channel: ChatChannel, path: string, body: object): Promise<{ ok: boolean; error?: string }> {
  const refuse = (error: string, clearAfterMs?: number) => {
    useChatStore.setState({ error });
    // Писать снова можно — отказ больше не висит: он читался как запрет.
    if (clearAfterMs) setTimeout(() => useChatStore.setState((s) => (s.error === error ? { error: null } : s)), clearAfterMs);
    return { ok: false, error };
  };
  try {
    const response = await fetch(`${API_URL}${path}`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(body) });
    const data = await response.json();
    if (!data.ok) return refuse(humanizeError(data), data.retryAfterMs);
    /*
     * Своё сообщение добавляем из ответа: сервер рассылает по SSE всем, и автор в эту рассылку попадает — но полагаться
     * на возврат по сети для собственного действия значит показывать задержку там, где её быть не должно. Дубликат
     * отсекается по id в append().
     */
    useChatStore.setState((state) => ({ [channel]: append(state[channel], { ...data.message, channel }), error: null }) as Partial<ChatState>);
    return { ok: true };
  } catch {
    return refuse('Нет связи с сервером');
  }
}

/**
 * Сколько новых сообщений обращены к игроку по имени. Число на «Меню» весь чат не считает — он не гас бы никогда, — и
 * ответ на вопрос терялся вместе с прочими. Непрочитанные — последние в списке: канал дописывается с конца.
 */
export function unreadMentions(
  state: Pick<ChatState, ChatChannel | 'unreadBy'>,
  myId: string | null,
  name: string | undefined,
): number {
  const fresh = (['global', 'guild'] as const).flatMap((channel) => {
    const count = state.unreadBy[channel];
    return count > 0 ? state[channel].slice(-count) : [];
  });
  return fresh.filter((m) => m.playerId !== myId && mentionsName(m.message, name)).length;
}

/** Текущий список сообщений выбранного канала. */
export function selectActiveMessages(state: ChatState): ChatMessagePayload[] {
  return state.channel === 'guild' ? state.guild : state.global;
}
