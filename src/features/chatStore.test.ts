/** Чат: непрочитанные по каналам, догрузка после обрыва, удаление (аудит 12.2026, пп. 97, 104, 199). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessagePayload } from '../utils/serverStream';
import { mergeHistory, useChatStore } from './chatStore';

const msg = (id: number, channel: 'global' | 'guild' = 'global', patch: Partial<ChatMessagePayload> = {}): ChatMessagePayload => ({
  id: String(id), channel, playerId: '1', playerName: 'Сосед', message: `м${id}`, createdAt: id * 1000, ...patch,
});
const chat = () => useChatStore.getState();
const ids = (list: ChatMessagePayload[]) => list.map((m) => m.id);
const serve = (messages: ChatMessagePayload[] | Error) =>
  vi.stubGlobal('fetch', vi.fn(async () => {
    if (messages instanceof Error) throw messages;
    return { ok: true, json: async () => ({ ok: true, messages }) };
  }));

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  chat().reset();
  chat().setChannel('global');
});
afterEach(() => vi.unstubAllGlobals());

describe('непрочитанные', () => {
  it('открыт общий чат — сообщение гильдии остаётся непрочитанным', () => {
    chat().receive(msg(1), true);
    chat().receive(msg(2, 'guild'), true);
    expect(chat().unreadBy).toEqual({ global: 0, guild: 1 });
    expect(chat().unread).toBe(1);
  });

  it('чтение одного канала не гасит другой', () => {
    chat().receive(msg(1), false);
    chat().receive(msg(2, 'guild'), false);
    chat().clearUnread();
    expect(chat().unreadBy).toEqual({ global: 0, guild: 1 });
    chat().setChannel('guild');
    chat().clearUnread();
    expect(chat().unread).toBe(0);
  });
});

describe('догрузка после обрыва связи', () => {
  it('пропущенные сообщения появляются и считаются непрочитанными', async () => {
    chat().receive(msg(1), true);
    serve([msg(1), msg(2), msg(3)]);
    await chat().loadGlobalHistory({ isChatOpen: false });
    expect(ids(chat().global)).toEqual(['1', '2', '3']);
    expect(chat().unread).toBe(2);
  });

  it('на открытом канале непрочитанных не прибавляет', async () => {
    chat().receive(msg(1), true);
    serve([msg(1), msg(2)]);
    await chat().loadGlobalHistory({ isChatOpen: true });
    expect(chat().unread).toBe(0);
  });

  it('неудача не показывает ошибку в панели и не стирает сообщения', async () => {
    chat().receive(msg(1), true);
    serve(new Error('нет сети'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await chat().loadGlobalHistory({ isChatOpen: false });
    expect(chat().error).toBeNull();
    expect(ids(chat().global)).toEqual(['1']);
  });

  it('чат прежней гильдии не подмешивается в новый', async () => {
    chat().receive(msg(50, 'guild', { guildId: 'старая' }), true);
    serve([msg(7, 'guild')]);
    await chat().loadGuildHistory('новая');
    expect(ids(chat().guild)).toEqual(['7']);
  });
});

describe('mergeHistory', () => {
  it('сохраняет сообщение, пришедшее по потоку, пока ехала история', () => {
    expect(ids(mergeHistory([msg(1), msg(4)], [msg(1), msg(2), msg(3)]))).toEqual(['1', '2', '3', '4']);
  });

  it('удалённое модератором не возвращается', () => {
    expect(ids(mergeHistory([msg(1), msg(2), msg(3)], [msg(1), msg(3)]))).toEqual(['1', '3']);
  });
});

it('удаление убирает сообщение только из своего канала', () => {
  chat().receive(msg(1), true);
  chat().receive(msg(1, 'guild'), true);
  chat().remove('global', '1');
  expect(ids(chat().global)).toEqual([]);
  expect(ids(chat().guild)).toEqual(['1']);
});
