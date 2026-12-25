/**
 * СВЯЗЬ С РАЗРАБОТЧИКОМ (bigplan.md, пункт 65).
 *
 * Чат открывается со второй главы, а вопросы появляются в первые минуты. Здесь у игрока один личный
 * диалог с персоналом, у персонала — очередь таких диалогов. История едет обычным запросом, новое
 * приходит по общему потоку событий.
 */

import { create } from 'zustand';
import type { ContactMessagePayload } from '../utils/serverStream';
import { getAuthHeaders } from '../utils/settingsApi';
import '../core/constants/characterParams';

const API_URL = import.meta.env.VITE_API_URL || '';

export const MAX_CONTACT_LENGTH = 2000;

export interface ContactThread {
  playerId: string;
  playerName: string;
  /** Почта: имя игрок мог сменить, а счёт его ищут по ней. Приходит только персоналу. */
  email: string;
  online: boolean;
  context: { chapter?: number; step?: string };
  /** Сколько сообщений игрока ждут ответа. */
  waiting: number;
  waitingSince: number | null;
  /** До какого сообщения игрок дочитал. */
  readId: string;
  /** Диалог ведёт человек: персонаж в него не вмешивается. */
  withStaff: boolean;
  /** Почему персонаж передал вопрос и что ответил бы сам. */
  handoff: { reason: string; draft: string | null } | null;
  last: ContactMessagePayload;
}

interface ContactState {
  /** Свой диалог игрока. */
  messages: ContactMessagePayload[];
  readId: string;
  /** Имя персонажа, который отвечает первым; null — отвечает только разработчик. */
  character: string | null;
  /** Персонаж сейчас пишет этому игроку. */
  answering: boolean;
  /** Вопрос ждёт разработчика: игрок писал в тишину, не зная, дошло ли (bigplan 77). */
  waiting: boolean;
  /** Диалог ведёт разработчик: персонаж пока не отвечает. */
  withStaff: boolean;
  /** Очередь персонала; у игрока всегда пустая. */
  threads: ContactThread[];
  /** Какой диалог персонал открыл и что в нём. */
  openedId: string | null;
  opened: ContactMessagePayload[];
  /** С кем диалог: игрока, который ещё не писал, в очереди нет. */
  openedPlayer: Pick<ContactThread, 'playerName' | 'email'> | null;
  /** Панель на экране: тосты и бейдж не нужны. */
  visible: boolean;
  error: string | null;

  load: () => Promise<void>;
  send: (text: string, context: ContactThread['context']) => Promise<boolean>;
  receive: (message: ContactMessagePayload) => void;
  markRead: () => Promise<void>;

  loadThreads: () => Promise<void>;
  openThread: (playerId: string | null) => Promise<void>;
  reply: (text: string) => Promise<boolean>;
  markHandled: () => Promise<void>;
  /** Запомнить ответ для персонажа. */
  remember: (question: string, answer: string) => Promise<boolean>;
}

/** Своё сообщение приходит дважды: ответом на запрос и по потоку. */
export function appendMessage(list: ContactMessagePayload[], message: ContactMessagePayload): ContactMessagePayload[] {
  if (list.some((m) => m.id === message.id)) return list;
  return [...list, message].sort((a, b) => Number(a.id) - Number(b.id));
}

/** Ответы, которых игрок ещё не видел. */
export function countUnread(messages: readonly ContactMessagePayload[], readId: string): number {
  return messages.filter((m) => m.author !== 'player' && Number(m.id) > Number(readId)).length;
}

/** Число на бейдже: игроку — непрочитанные ответы, персоналу — ещё и диалоги, где ждут ответа. */
export const selectContactBadge = (s: Pick<ContactState, 'messages' | 'readId' | 'threads'>): number =>
  countUnread(s.messages, s.readId) + s.threads.filter((t) => t.waiting > 0).length;

const lastId = (messages: readonly ContactMessagePayload[]) => messages[messages.length - 1]?.id ?? '0';

async function request<T>(path: string, body?: unknown): Promise<T> {
  let data: { ok?: boolean; message?: unknown } | null = null;
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: getAuthHeaders(),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    data = await response.json();
  } catch {
    throw new Error('Нет связи с сервером');
  }
  if (!data?.ok) throw new Error(typeof data?.message === 'string' ? data.message : 'Сервер не ответил. Попробуйте ещё раз.');
  return data as T;
}

export const useContactStore = create<ContactState>((set, get) => {
  /** Текст ошибки — в панель; что делать с неотправленным, решает вызвавший. */
  const attempt = async (action: () => Promise<void>): Promise<boolean> => {
    try {
      await action();
      set({ error: null });
      return true;
    } catch (e) {
      set({ error: e instanceof Error ? e.message : 'Что-то пошло не так' });
      return false;
    }
  };

  return {
    messages: [],
    readId: '0',
    character: null,
    answering: false,
    waiting: false,
    withStaff: false,
    threads: [],
    openedId: null,
    opened: [],
    openedPlayer: null,
    visible: false,
    error: null,

    load: async () => {
      await attempt(async () => {
        const data = await request<Pick<ContactState, 'messages' | 'readId' | 'character' | 'answering' | 'waiting' | 'withStaff'>>('/api/contact');
        // Пришедшее по потоку, пока ехал ответ, не теряем.
        set((s) => ({
          messages: s.messages.reduce(appendMessage, data.messages),
          readId: Number(s.readId) > Number(data.readId) ? s.readId : data.readId,
          character: data.character,
          answering: data.answering,
          waiting: data.waiting,
          withStaff: data.withStaff,
        }));
      });
    },

    send: (text, context) => attempt(async () => {
      const { message, answering, waiting = false } = await request<{ message: ContactMessagePayload; answering: boolean; waiting: boolean }>(
        '/api/contact', { message: text, context },
      );
      get().receive(message);
      // Передача без раздумий приходит по потоку раньше ответа на сам запрос: она и знает, у кого вопрос сейчас.
      const overtaken = get().messages.some((m) => m.author !== 'player' && Number(m.id) > Number(message.id));
      if (!overtaken) set((s) => ({ answering, waiting, withStaff: waiting || s.withStaff }));
    }),

    receive: (message) => set((s) => {
      const messages = appendMessage(s.messages, message);
      if (message.author === 'player') return { messages };
      const waiting = message.waiting === true;
      // Ответил человек — разговор пока его; ответил персонаж и вопрос никого не ждёт — снова персонажа.
      return { messages, answering: message.answering === true, waiting, withStaff: waiting || message.author === 'staff' };
    }),

    markRead: async () => {
      const { messages, readId } = get();
      if (countUnread(messages, readId) === 0) return;
      const id = lastId(messages);
      set({ readId: id });
      // Не дошло — бейдж вернётся при следующем входе, это не ошибка для игрока.
      await request('/api/contact/read', { id: Number(id) }).catch(() => undefined);
    },

    loadThreads: async () => {
      await attempt(async () => {
        const { threads, character } = await request<{ threads: ContactThread[]; character: string | null }>('/api/admin/contact');
        set({ threads, character });
      });
      const { openedId } = get();
      if (openedId) await get().openThread(openedId);
    },

    openThread: async (playerId) => {
      if (playerId !== get().openedId) set({ openedId: playerId, opened: [], openedPlayer: null, error: null });
      if (playerId === null) return;
      await attempt(async () => {
        const { messages, player } = await request<{ messages: ContactMessagePayload[]; player: ContactState['openedPlayer'] }>(
          `/api/admin/contact/${playerId}`,
        );
        // Пока ехал ответ, могли открыть другой диалог.
        if (get().openedId === playerId) set({ opened: messages, openedPlayer: player });
      });
    },

    reply: async (text) => {
      const { openedId, opened } = get();
      // seenId — что было на экране: пришедшее позже остаётся в очереди.
      const sent = await attempt(async () => {
        const { message } = await request<{ message: ContactMessagePayload }>(
          `/api/admin/contact/${openedId}`, { message: text, seenId: Number(lastId(opened)) },
        );
        if (get().openedId === openedId) set((s) => ({ opened: appendMessage(s.opened, message) }));
      });
      // Очередь обновит и поток, но без связи вопрос так и висел бы «ждёт ответа».
      if (sent) await get().loadThreads();
      return sent;
    },

    markHandled: async () => {
      const { openedId, opened } = get();
      const done = await attempt(async () => {
        await request(`/api/admin/contact/${openedId}/handled`, { seenId: Number(lastId(opened)) });
      });
      if (done) await get().loadThreads();
    },

    remember: (question, answer) => attempt(async () => {
      const chapter = get().threads.find((t) => t.playerId === get().openedId)?.context.chapter;
      await request('/api/admin/character-answers', { question, answer, chapter });
    }),
  };
});
