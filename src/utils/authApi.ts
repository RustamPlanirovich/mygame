/**
 * Вход, регистрация, восстановление доступа и сессии игрока (bigplan 55).
 *
 * Каждая функция возвращает `{ ok: false, error }` вместо исключения: форме нужен код ошибки,
 * чтобы показать понятный текст (`authErrorMessage`), а не «Ошибка подключения» на любой
 * неудаче. Обрыв сети — код NETWORK, не-JSON ответ (прокси, деплой) — HTTP_<статус>.
 */
import { parseResetToken } from '../core/auth/resetLink';
import type { AuthErrorPayload } from '../core/auth/authErrors';
import type { OwnName } from '../core/auth/playerName';
import {
  clearAllUserData,
  getAuthHeaders,
  loadPinnedResourcesFromServer,
  loadSettingsFromServer,
  setAuthToken,
} from './settingsApi';

const API_URL = import.meta.env.VITE_API_URL || '';

export type AuthResult<T = unknown> = ({ ok: true } & T) | ({ ok: false } & AuthErrorPayload);

async function call<T>(path: string, init: RequestInit = {}, withAuth = false): Promise<AuthResult<T>> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: withAuth ? getAuthHeaders() : { 'Content-Type': 'application/json' },
    });
  } catch {
    return { ok: false, error: 'NETWORK' };
  }
  try {
    return (await response.json()) as AuthResult<T>;
  } catch {
    return { ok: false, error: `HTTP_${response.status}` };
  }
}

const post = <T>(path: string, body: unknown, withAuth = false) =>
  call<T>(path, { method: 'POST', body: JSON.stringify(body) }, withAuth);

export interface SignInPayload {
  token: string | null;
  expiresAt?: string;
}

export const login = (email: string, password: string) =>
  post<SignInPayload>('/api/auth/login', { email, password });

/** Пустое имя — не ошибка: сервер даст «Игрок-…», и сменить его можно в «Профиле». */
export const register = (email: string, password: string, gameName: string) =>
  post<SignInPayload>('/api/auth/register', { email, password, gameName });

export const getOwnName = () => call<OwnName>('/api/profile/name', {}, true);

export const changeOwnName = (name: string) =>
  call<OwnName>('/api/profile/name', { method: 'PUT', body: JSON.stringify({ name }) }, true);

/** «Оставить так»: больше не предлагать выбрать имя — ни здесь, ни на другом устройстве. */
export const keepOwnName = () => post('/api/profile/name/later', {}, true);

export interface RecoveryOptions {
  /** Сервер умеет отправить письмо со ссылкой. */
  email: boolean;
  /** Куда писать, если письма нет или оно не пришло (SUPPORT_CONTACT). */
  contact: string | null;
  passwordMinLength: number;
  /** Как часто можно менять имя. Сервер прежней сборки не присылает. */
  renameDays?: number;
}

export const getRecoveryOptions = () => call<RecoveryOptions>('/api/auth/recovery');

export const requestPasswordReset = (email: string) =>
  post('/api/auth/password-reset/request', { email });

export const checkResetToken = (token: string) =>
  post<{ email: string; expiresAt: string }>('/api/auth/password-reset/check', { token });

export const confirmPasswordReset = (token: string, newPassword: string) =>
  post<SignInPayload>('/api/auth/password-reset/confirm', { token, newPassword });

export const changePassword = (currentPassword: string, newPassword: string) =>
  post<{ sessionsRevoked: number }>('/api/auth/password', { currentPassword, newPassword }, true);

export interface SessionInfo {
  id: number;
  created_at: string;
  last_activity_at: string;
  expires_at: string;
  user_agent: string | null;
  ip_address: string | null;
  current: boolean;
}

export const listSessions = () => call<{ sessions: SessionInfo[] }>('/api/auth/sessions', {}, true);

export const endSession = (id: number) =>
  call(`/api/auth/sessions/${id}`, { method: 'DELETE' }, true);

export const logoutOtherSessions = () =>
  post<{ sessionsRevoked: number }>('/api/auth/logout-others', {}, true);

/** Токен сброса из адресной строки (`/#reset=…`) или null. */
export function readResetTokenFromLocation(): string | null {
  return typeof window === 'undefined' ? null : parseResetToken(window.location.hash);
}

/**
 * Убрать токен из адресной строки, не перезагружая страницу: иначе после входа перезагрузка
 * снова открыла бы форму сброса, а ссылка осталась бы в истории вкладки.
 */
export function clearResetTokenFromLocation(): void {
  if (typeof window === 'undefined' || !window.location.hash) return;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

/**
 * Завершить вход выданным токеном: стереть данные прошлого игрока, сохранить токен,
 * подтянуть настройки и перезагрузить страницу ради чистой инициализации сторов.
 */
export async function completeSignIn(token: string): Promise<void> {
  // Данные прошлого пользователя — до сохранения токена: иначе они утекут в новый аккаунт.
  clearAllUserData();
  setAuthToken(token);
  try {
    await Promise.all([loadSettingsFromServer(), loadPinnedResourcesFromServer()]);
  } catch (err) {
    console.warn('Не удалось загрузить настройки пользователя:', err);
  }
  clearResetTokenFromLocation();
  window.location.reload();
}
