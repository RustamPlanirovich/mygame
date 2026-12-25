/** Чат: непрочитанные по каналам, догрузка после обрыва, удаление (аудит 12.2026, пп. 97, 104, 199). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessagePayload } from '../utils/serverStream';
import { humanizeError, mergeHistory, unreadMentions, useChatStore } from './chatStore';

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

  it('листает старое — новое считается, хотя канал открыт', () => {
    chat().setScrolledUp(true);
    chat().receive(msg(1), true);
    expect(chat().unreadBy.global).toBe(1);
    chat().setScrolledUp(false);
    chat().receive(msg(2), true);
    expect(chat().unreadBy.global).toBe(1);
  });

  it('вышел из гильдии — её переписка, счётчик и черновик уходят, общий чат цел', () => {
    chat().receive(msg(1), false);
    chat().receive(msg(2, 'guild'), false);
    chat().setDraft('guild', 'это для своих');
    chat().setDraft('global', 'куплю сталь');
    chat().forgetGuild();
    expect(chat()).toMatchObject({ guild: [], unread: 1, unreadBy: { global: 1, guild: 0 }, drafts: { global: 'куплю сталь', guild: '' } });
    expect(ids(chat().global)).toEqual(['1']);
  });

  it('обращения по имени — только новые и чужие, из обоих каналов', () => {
    const unread = () => unreadMentions(chat(), '7', 'Ветер');
    chat().receive(msg(1, 'global', { message: 'Ветер, это уже прочитано' }), true);
    chat().receive(msg(2, 'global', { message: 'продам сталь' }), false);
    expect(unread()).toBe(0);
    chat().receive(msg(3, 'global', { message: 'ветер, продам пластик' }), false);
    chat().receive(msg(4, 'guild', { message: 'спасибо, Ветер!' }), false);
    chat().receive(msg(5, 'guild', { message: 'Ветер — это я', playerId: '7' }), false);
    expect(unread()).toBe(2);
    expect(unreadMentions(chat(), '7', undefined)).toBe(0);
  });
});

describe('модератор сбросил имя (bigplan 74)', () => {
  it('прежнее имя уходит из обоих каналов, чужие и непрочитанное не меняются', () => {
    chat().receive(msg(1, 'global', { playerId: '7', playerName: 'Грубиян' }), false);
    chat().receive(msg(2), false);
    chat().receive(msg(3, 'guild', { playerId: '7', playerName: 'Грубиян' }), false);
    chat().rename('7', 'Игрок-4821');
    expect(chat().global.map((m) => m.playerName)).toEqual(['Игрок-4821', 'Сосед']);
    expect(chat().guild.map((m) => m.playerName)).toEqual(['Игрок-4821']);
    expect(chat().unread).toBe(3);
  });
});

describe('черновик (bigplan 73)', () => {
  it('у каждого канала свой и переживает смену вкладки; выход из игры его стирает', () => {
    chat().setDraft('global', 'куплю ста');
    chat().setChannel('guild');
    chat().setDraft('guild', 'это для своих');
    chat().setChannel('global');
    expect(chat().drafts).toEqual({ global: 'куплю ста', guild: 'это для своих' });
    chat().reset();
    expect(chat().drafts).toEqual({ global: '', guild: '' });
  });
});

describe('отказ сервера', () => {
  it('частые сообщения: сказано, сколько ждать, а отказ уходит, когда писать уже можно', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({ ok: false, error: 'TOO_MANY_MESSAGES', retryAfterMs: 11_200 }) })));
    await chat().sendGlobal('ещё');
    expect(chat().error).toBe('Слишком много сообщений подряд. Следующее — через 12 с.');
    vi.advanceTimersByTime(11_000);
    expect(chat().error).not.toBeNull();
    vi.advanceTimersByTime(300);
    expect(chat().error).toBeNull();
    vi.useRealTimers();
  });

  it('лимит запросов — с пояснением сервера, а код на экран не попадает', async () => {
    const refuse = (body: object) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({ ok: false, ...body }) })));
    refuse({ error: 'RATE_LIMITED', message: 'Слишком много запросов. Повторите через 12 с.' });
    expect(await chat().sendGlobal('привет')).toEqual({ ok: false, error: 'Слишком много запросов. Повторите через 12 с.' });
    refuse({ error: 'SOMETHING_NEW' });
    await chat().sendGuild('7', 'привет');
    expect(chat().error).toBe('Не удалось отправить сообщение');
    expect(humanizeError('RATE_LIMITED')).toContain('Подождите');
    expect(humanizeError('TOO_FAST')).toBe('Слишком часто — подождите секунду');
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
