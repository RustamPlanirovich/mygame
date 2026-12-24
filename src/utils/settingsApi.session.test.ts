/**
 * Выгоняет только отказ сервера (аудит 12.2026, п. 116): обрыв связи и перезапуск раньше выглядели
 * как «не вошёл», и поверх живой партии появлялась форма входа.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeStorage } from '../features/testing/fakeSaveServer';
import { getCurrentSession, isAuthenticated, SESSION_UNREACHABLE } from './settingsApi';

const answer = (status: number, body: unknown = { ok: status === 200 }) =>
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('localStorage', createFakeStorage({ authToken: 't' }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('401 — токен недействителен, он удаляется', async () => {
  answer(401);
  expect(await getCurrentSession()).toEqual({ ok: false, error: 'INVALID_TOKEN' });
  expect(isAuthenticated()).toBe(false);
});

it.each([500, 502, 503, 429])('%i — не узнали: токен цел', async (status) => {
  answer(status);
  expect(await getCurrentSession()).toEqual({ ok: false, error: SESSION_UNREACHABLE });
  expect(isAuthenticated()).toBe(true);
});

it('обрыв связи и страница прокси вместо JSON — тоже', async () => {
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('Failed to fetch');
  });
  expect(await getCurrentSession()).toEqual({ ok: false, error: SESSION_UNREACHABLE });
  vi.stubGlobal('fetch', async () => new Response('<html>', { status: 200 }));
  expect(await getCurrentSession()).toEqual({ ok: false, error: SESSION_UNREACHABLE });
  expect(isAuthenticated()).toBe(true);
});

it('номер игрока известен из сессии сейва, строкой — так его присылает биржа', async () => {
  const { getUserId } = await import('./settingsApi');
  const { setSaveUser } = await import('../features/saveRevision');
  setSaveUser(null);
  expect(getUserId()).toBeNull();
  setSaveUser(42);
  expect(getUserId()).toBe('42');
  setSaveUser(null);
});
