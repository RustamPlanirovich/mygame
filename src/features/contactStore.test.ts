/** «Связь»: бейдж, порядок сообщений и то, что вопрос не теряется при сбое (bigplan 65). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendMessage, countUnread, selectContactBadge, useContactStore, type ContactThread } from './contactStore';
import { isSectionOpen } from '../core/constants/chapters';
import type { ContactMessagePayload } from '../utils/serverStream';

vi.mock('../utils/settingsApi', () => ({ getAuthHeaders: () => ({}) }));

const msg = (id: number, author: ContactMessagePayload['author']): ContactMessagePayload => ({ id: String(id), author, message: `#${id}`, createdAt: id });
const thread = (playerId: string, waiting: number): ContactThread => ({
  playerId, playerName: playerId, email: `${playerId}@test.invalid`, online: false, context: {}, waiting, waitingSince: waiting ? 1 : null, readId: '0',
  withStaff: false, handoff: null, last: msg(1, 'player'),
});
const initial = useContactStore.getState();

/** Ответы сервера по пути; запросы записываются. */
let calls: { path: string; body: unknown }[];
let answers: Record<string, () => unknown>;
beforeEach(() => {
  useContactStore.setState(initial, true);
  calls = [];
  answers = {};
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    calls.push({ path, body: init.body ? JSON.parse(init.body as string) : null });
    return { json: async () => answers[path]?.() ?? { ok: true } };
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('бейдж', () => {
  it('считает ответы после прочитанного, свои сообщения — нет', () => {
    const messages = [msg(9, 'staff'), msg(10, 'player'), msg(11, 'staff'), msg(100, 'staff')];
    expect(countUnread(messages, '9')).toBe(2);
    expect(countUnread(messages, '100')).toBe(0);
  });

  it('персоналу — диалоги, где ждут ответа, а не число сообщений', () => {
    expect(selectContactBadge({ messages: [], readId: '0', threads: [thread('a', 3), thread('b', 0), thread('c', 1)] })).toBe(2);
  });
});

describe('сообщения', () => {
  it('дубль из потока не добавляется, опоздавшее встаёт на своё место', () => {
    const list = [msg(9, 'player'), msg(11, 'staff')];
    expect(appendMessage(list, msg(11, 'staff'))).toBe(list);
    expect(appendMessage(list, msg(10, 'staff')).map((m) => m.id)).toEqual(['9', '10', '11']);
  });

  it('пришедшее по потоку, пока ехала история, не пропадает', async () => {
    answers['/api/contact'] = () => {
      useContactStore.getState().receive(msg(12, 'staff'));
      return { ok: true, messages: [msg(10, 'player')], readId: '0' };
    };
    await useContactStore.getState().load();
    expect(useContactStore.getState().messages.map((m) => m.id)).toEqual(['10', '12']);
  });

  it('отказ сервера виден игроку, а отправка сообщает о неудаче', async () => {
    answers['/api/contact'] = () => ({ ok: false, error: 'TOO_FAST', message: 'Слишком часто. Подождите немного.' });
    expect(await useContactStore.getState().send('вопрос', {})).toBe(false);
    expect(useContactStore.getState().error).toBe('Слишком часто. Подождите немного.');
    expect(useContactStore.getState().messages).toEqual([]);
  });

  it('прочитанным отмечается последнее сообщение, и повторно запрос не уходит', async () => {
    useContactStore.setState({ messages: [msg(9, 'staff'), msg(10, 'staff')] });
    await useContactStore.getState().markRead();
    await useContactStore.getState().markRead();
    expect(calls).toEqual([{ path: '/api/contact/read', body: { id: 10 } }]);
  });
});

describe('персонаж', () => {
  const answering = () => useContactStore.getState().answering;

  it('его ответ — непрочитанное, как и ответ разработчика', () => {
    expect(countUnread([msg(9, 'player'), msg(10, 'character'), msg(11, 'staff')], '9')).toBe(2);
  });

  it('«ищет ответ» горит от вопроса до ответа, а при двух вопросах — до второго', async () => {
    answers['/api/contact'] = () => ({ ok: true, message: msg(10, 'player'), answering: true });
    await useContactStore.getState().send('вопрос', {});
    expect(answering()).toBe(true);
    useContactStore.getState().receive(msg(11, 'player')); // Своё из соседней вкладки ничего не гасит.
    expect(answering()).toBe(true);
    useContactStore.getState().receive({ ...msg(12, 'character'), answering: true });
    expect(answering()).toBe(true);
    useContactStore.getState().receive(msg(13, 'character'));
    expect(answering()).toBe(false);
  });

  it('передача, обогнавшая ответ на запрос, не оставляет вечное «ищет ответ»', async () => {
    answers['/api/contact'] = () => {
      useContactStore.getState().receive(msg(11, 'character'));
      return { ok: true, message: msg(10, 'player'), answering: true };
    };
    await useContactStore.getState().send('ты бот?', {});
    expect(answering()).toBe(false);
  });

  it('вопрос у разработчика — сказано, пока он не ответит; потом разговор остаётся за ним', async () => {
    const state = () => {
      const { answering, waiting, withStaff } = useContactStore.getState();
      return { answering, waiting, withStaff };
    };
    answers['/api/contact'] = () => ({ ok: true, message: msg(10, 'player'), answering: true, waiting: false });
    await useContactStore.getState().send('вопрос', {});
    expect(state()).toEqual({ answering: true, waiting: false, withStaff: false });
    // Персонаж не знает и передаёт.
    useContactStore.getState().receive({ ...msg(11, 'character'), waiting: true });
    expect(state()).toEqual({ answering: false, waiting: true, withStaff: true });
    // Следующий вопрос идёт сразу человеку.
    answers['/api/contact'] = () => ({ ok: true, message: msg(12, 'player'), answering: false, waiting: true });
    await useContactStore.getState().send('и ещё', {});
    expect(state()).toEqual({ answering: false, waiting: true, withStaff: true });
    useContactStore.getState().receive({ ...msg(13, 'staff'), waiting: false });
    expect(state()).toEqual({ answering: false, waiting: false, withStaff: true });
    // Снова отвечает персонаж: вернули ему.
    useContactStore.getState().receive({ ...msg(14, 'character'), waiting: false });
    expect(state()).toEqual({ answering: false, waiting: false, withStaff: false });
  });

  it('передача, обогнавшая ответ на запрос, не теряет «вопрос у разработчика»', async () => {
    answers['/api/contact'] = () => {
      useContactStore.getState().receive({ ...msg(11, 'character'), waiting: true });
      return { ok: true, message: msg(10, 'player'), answering: true, waiting: false };
    };
    await useContactStore.getState().send('позовите человека', {});
    expect(useContactStore.getState()).toMatchObject({ answering: false, waiting: true, withStaff: true });
  });

  it('запомненный ответ уходит с главой, на которой спросили', async () => {
    useContactStore.setState({ openedId: '7', threads: [{ ...thread('7', 0), context: { chapter: 3 } }] });
    expect(await useContactStore.getState().remember('в', 'о')).toBe(true);
    expect(calls).toEqual([{ path: '/api/admin/character-answers', body: { question: 'в', answer: 'о', chapter: 3 } }]);
  });
});

describe('персонал', () => {
  it('ответ говорит серверу, что было на экране', async () => {
    useContactStore.setState({ openedId: '7', opened: [msg(9, 'player'), msg(10, 'player')] });
    answers['/api/admin/contact/7'] = () => ({ ok: true, message: msg(12, 'staff'), messages: [msg(12, 'staff')] });
    answers['/api/admin/contact'] = () => ({ ok: true, threads: [] });
    expect(await useContactStore.getState().reply('ответ')).toBe(true);
    expect(calls[0]).toEqual({ path: '/api/admin/contact/7', body: { message: 'ответ', seenId: 10 } });
  });

  it('история прежнего диалога не показывается в открытом следом', async () => {
    answers['/api/admin/contact/7'] = () => {
      useContactStore.setState({ openedId: '8', opened: [] });
      return { ok: true, messages: [msg(1, 'player')] };
    };
    await useContactStore.getState().openThread('7');
    expect(useContactStore.getState()).toMatchObject({ openedId: '8', opened: [] });
  });
});

it('«Связь» открыта с первой минуты, чат — нет', () => {
  const fresh = { completedIds: [], unlockedAll: false, waveNear: false };
  expect(isSectionOpen('contact', 0, fresh)).toBe(true);
  expect(isSectionOpen('chat', 0, fresh)).toBe(false);
});
