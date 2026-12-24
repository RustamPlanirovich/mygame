/** Своё имя: предложение и «Профиль» видят одно и то же (bigplan 73). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnName } from '../core/auth/playerName';
import { useOwnNameStore } from './ownNameStore';

const given: OwnName = { name: 'Игрок-4821', chosen: false, offer: true, renameDays: 7, nextChangeAt: null };
const store = () => useOwnNameStore.getState();
let calls: string[];
const serve = (body: object) => vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
  calls.push(`${init.method ?? 'GET'} ${url} ${init.body ?? ''}`.trim());
  return { status: 200, json: async () => body };
}));

beforeEach(() => {
  calls = [];
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  useOwnNameStore.setState({ own: given });
});
afterEach(() => vi.unstubAllGlobals());

describe('ownNameStore', () => {
  it('выбрал имя — предложение ушло, где бы ни выбрал', async () => {
    serve({ ok: true, ...given, name: 'Северянин', chosen: true, offer: false });
    expect(await store().save('Северянин')).toBeNull();
    expect(calls).toEqual(['PUT /api/profile/name {"name":"Северянин"}']);
    expect(store().own).toMatchObject({ name: 'Северянин', offer: false });
  });

  it('отказ — текстом, а имя и предложение на месте', async () => {
    serve({ ok: false, error: 'NAME_TAKEN' });
    expect(await store().save('Литейщик')).toBe('Такое имя уже есть. Выберите другое');
    expect(store().own).toEqual(given);
  });

  it('«Оставить так» запоминает сервер: на другом устройстве не спросят', async () => {
    serve({ ok: true });
    await store().keep();
    expect(calls).toEqual(['POST /api/profile/name/later {}']);
    expect(store().own).toMatchObject({ name: 'Игрок-4821', offer: false });
  });

  it('сервер не ответил — прежнее имя не пропадает', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('нет сети'); }));
    await store().load();
    expect(store().own).toEqual(given);
  });
});
