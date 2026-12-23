// API для работы с настройками пользователя и авторизацией

import type { GameSettings } from '../core/gameTypes.settings';
import type { ResourceType } from '../core/gameTypes';
import { DEFAULT_SETTINGS } from '../core/gameTypes.settings';
import { closeSaveSession, getSaveSlotId } from '../features/saveRevision';

const API_URL = import.meta.env.VITE_API_URL || '';

// ========== AUTH TOKENS ==========

/**
 * Получить токен авторизации из localStorage
 */
export const getAuthToken = (): string | null => {
  return localStorage.getItem('authToken');
};

/**
 * Сохранить токен авторизации
 */
export const setAuthToken = (token: string): void => {
  localStorage.setItem('authToken', token);
};

/**
 * Удалить токен авторизации
 */
export const removeAuthToken = (): void => {
  localStorage.removeItem('authToken');
};

/**
 * Очистить все пользовательские данные из localStorage
 * Вызывается при logout и при входе нового пользователя
 */
export const clearAllUserData = (): void => {
  // Удаляем данные персистентных сторов
  localStorage.removeItem('finance-storage');
  localStorage.removeItem('analytics-storage');
  localStorage.removeItem('sync-store');
  // Советник прежнего игрока: доставался следующему аккаунту и сам торговал (аудит 12.2026, п. 43).
  localStorage.removeItem('advisor-storage');
  
  // Удаляем данные игры
  localStorage.removeItem('gameState');
  localStorage.removeItem('currentSaveId');
  localStorage.removeItem('currentSlotId');
  localStorage.removeItem('user');
  
  console.log('[Auth] All user data cleared from localStorage');
};

/**
 * Получить заголовки для авторизованных запросов
 */
export const getAuthHeaders = (): Record<string, string> => {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  
  return headers;
};

/**
 * Проверить, авторизован ли пользователь
 */
export const isAuthenticated = (): boolean => {
  return !!getAuthToken();
};

/** «Не узнали, вошёл ли игрок»: сервер молчит. Токен цел — показываем «Повторить», а не вход. */
export const SESSION_UNREACHABLE = 'CONNECTION_ERROR';
const SESSION_TIMEOUT_MS = 20_000;

/**
 * Получить информацию о текущей сессии
 */
export const getCurrentSession = async (): Promise<{ ok: boolean; user?: any; error?: string }> => {
  if (!isAuthenticated()) {
    return { ok: false, error: 'NOT_AUTHENTICATED' };
  }

  /*
   * ВЫГОНЯЕТ ТОЛЬКО ОТКАЗ САМОГО СЕРВЕРА (аудит 12.2026, п. 116). Обрыв связи и 5xx раньше
   * выглядели как «не вошёл»: игрок видел форму входа, хотя токен цел, а игра под ней уже тикала
   * стартовой базой — и через полминуты автосейв записывал её поверх настоящей.
   */
  try {
    const response = await fetch(`${API_URL}/api/auth/session`, {
      headers: getAuthHeaders(),
      signal: AbortSignal.timeout(SESSION_TIMEOUT_MS),
    });

    if (response.status === 401) {
      // Токен недействителен, удаляем его
      removeAuthToken();
      return { ok: false, error: 'INVALID_TOKEN' };
    }
    if (response.status >= 500 || response.status === 429 || response.status === 408) {
      return { ok: false, error: SESSION_UNREACHABLE };
    }

    return await response.json();
  } catch (err) {
    console.error('Ошибка получения сессии:', err);
    return { ok: false, error: SESSION_UNREACHABLE };
  }
};

/**
 * Выход (удаление текущей сессии)
 */
export const logout = async (): Promise<{ ok: boolean; error?: string }> => {
  // Партия закрыта: таймер автосейва не должен стучаться с только что погашенным токеном.
  closeSaveSession();

  if (!isAuthenticated()) {
    return { ok: true };
  }

  try {
    const response = await fetch(`${API_URL}/api/auth/logout`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });

    const data = await response.json();
    
    // Всегда удаляем токен и все данные локально, даже если запрос не удался
    removeAuthToken();
    clearAllUserData();
    
    return data;
  } catch (err) {
    console.error('Ошибка выхода:', err);
    removeAuthToken();
    clearAllUserData();
    return { ok: true };
  }
};

/**
 * Получить ID текущего пользователя из localStorage
 * @deprecated Используйте getCurrentSession() вместо этого
 */
export const getUserId = (): string | null => {
  const userStr = localStorage.getItem('user');
  if (!userStr) return null;
  try {
    const user = JSON.parse(userStr);
    return user.id?.toString() || null;
  } catch {
    return null;
  }
};

/*
 * Последние известные настройки. Они живут на сервере, и читать их запросом в момент клика нельзя:
 * «спросить перед сносом» решается сразу. До первой загрузки — значения по умолчанию.
 */
let cachedSettings: GameSettings = DEFAULT_SETTINGS;

/** Настройки без запроса к серверу: то, что загрузили или сохранили последним (аудит 12.2026, п. 102). */
export const getCachedSettings = (): GameSettings => cachedSettings;

/**
 * Загрузить настройки пользователя с сервера
 */
export const loadSettingsFromServer = async (): Promise<GameSettings> => {
  cachedSettings = await fetchSettings();
  return cachedSettings;
};

const fetchSettings = async (): Promise<GameSettings> => {
  if (!isAuthenticated()) {
    return DEFAULT_SETTINGS;
  }

  try {
    const response = await fetch(`${API_URL}/api/settings`, {
      headers: getAuthHeaders(),
    });

    if (response.status === 401) {
      removeAuthToken();
      return DEFAULT_SETTINGS;
    }

    const data = await response.json();
    
    if (data.ok && data.settings && Object.keys(data.settings).length > 0) {
      // Мерджим с дефолтными настройками на случай, если в БД сохранены не все поля
      return { ...DEFAULT_SETTINGS, ...data.settings };
    }
    
    return DEFAULT_SETTINGS;
  } catch (err) {
    console.error('Ошибка загрузки настроек:', err);
    return DEFAULT_SETTINGS;
  }
};

/**
 * Сохранить настройки пользователя на сервер
 */
export const saveSettingsToServer = async (settings: GameSettings): Promise<{ ok: boolean; error?: string }> => {
  if (!isAuthenticated()) {
    return { ok: false, error: 'NOT_AUTHENTICATED' };
  }

  try {
    const response = await fetch(`${API_URL}/api/settings`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ settings }),
    });

    if (response.status === 401) {
      removeAuthToken();
      return { ok: false, error: 'NOT_AUTHENTICATED' };
    }

    const data = await response.json();
    // Здесь, а не в экранах настроек: их два (настройки и профиль), и о сохранении сообщает один.
    if (data?.ok) cachedSettings = settings;
    return data;
  } catch (err) {
    console.error('Ошибка сохранения настроек:', err);
    return { ok: false, error: 'Ошибка подключения к серверу' };
  }
};

/**
 * Применить настройки (можно добавить логику применения настроек к игре)
 */
export const applySettings = (settings: GameSettings) => {
  // Здесь можно добавить логику применения настроек
  // Например, изменение FPS, включение/выключение анимаций и т.д.
  console.log('Применение настроек:', settings);
};

// ========== USER PREFERENCES API ==========

/**
 * Прочитать СТАРОЕ место хранения закреплённых ресурсов — колонку users.pinned_resources
 * (bigplan.md, пункт 30.2). Нужно ровно для одного: разового переноса пинов в сейв слота
 * при первой загрузке (см. usePinnedResources). Новых записей сюда больше не делается.
 */
export const loadPinnedResourcesFromServer = async (): Promise<ResourceType[]> => {
  // Тёмная материя — экзотика восьмой эры; закреплять её на первом экране новичка незачем (Scens/17, §1.2).
  const DEFAULT_PINNED: ResourceType[] = ['energy', 'ore', 'ice', 'carbon', 'steel'];
  
  if (!isAuthenticated()) {
    return DEFAULT_PINNED;
  }

  try {
    const response = await fetch(`${API_URL}/api/preferences/pinned-resources`, {
      headers: getAuthHeaders(),
    });

    if (response.status === 401) {
      removeAuthToken();
      return DEFAULT_PINNED;
    }

    const data = await response.json();
    
    if (data.ok && Array.isArray(data.pinnedResources)) {
      return data.pinnedResources;
    }
    
    return DEFAULT_PINNED;
  } catch (err) {
    console.error('Ошибка загрузки pinned resources:', err);
    return DEFAULT_PINNED;
  }
};

/*
 * savePinnedResourcesToServer УДАЛЁН (bigplan.md, пункт 30.2): пины — часть сейва слота,
 * и отдельная запись в колонку аккаунта вернула бы ровно ту проблему, из-за которой они
 * переезжали между картами.
 */

/**
 * Сохранить current save ID на сервер
 */
export const saveCurrentSaveIdToServer = async (currentSaveId: number | null): Promise<{ ok: boolean; error?: string }> => {
  if (!isAuthenticated()) return { ok: false, error: 'NOT_AUTHENTICATED' };

  try {
    const response = await fetch(`${API_URL}/api/preferences/current-save`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ currentSaveId }),
    });

    if (response.status === 401) {
      removeAuthToken();
      return { ok: false, error: 'NOT_AUTHENTICATED' };
    }

    return await response.json();
  } catch (err) {
    console.error('Ошибка сохранения current save ID:', err);
    return { ok: false, error: 'Ошибка подключения к серверу' };
  }
};

// ========== GAME SLOTS API ==========

export interface GameSlot {
  id: number;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  last_played_at: string | null;
  play_time_seconds: number;
}

export interface GameSlotWithSave extends GameSlot {
  latestSave?: {
    id: number;
    name: string;
    save_type: 'manual' | 'auto';
    data: any;
    created_at: string;
    updated_at: string;
  } | null;
}

/**
 * Получить список всех игровых слотов пользователя
 */
export const getGameSlots = async (): Promise<{ ok: boolean; slots?: GameSlot[]; currentSlotId?: number | null; error?: string }> => {
  if (!isAuthenticated()) {
    return { ok: false, error: 'NOT_AUTHENTICATED' };
  }

  try {
    const response = await fetch(`${API_URL}/api/slots`, {
      headers: getAuthHeaders(),
    });

    if (response.status === 401) {
      removeAuthToken();
      return { ok: false, error: 'NOT_AUTHENTICATED' };
    }

    return await response.json();
  } catch (err) {
    console.error('Ошибка получения игровых слотов:', err);
    return { ok: false, error: 'Ошибка подключения к серверу' };
  }
};

/**
 * Создать новый игровой слот
 */
export const createGameSlot = async (name: string, description?: string): Promise<{ ok: boolean; slot?: GameSlot; error?: string }> => {
  if (!isAuthenticated()) {
    return { ok: false, error: 'NOT_AUTHENTICATED' };
  }

  try {
    const response = await fetch(`${API_URL}/api/slots`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ name, description }),
    });

    if (response.status === 401) {
      removeAuthToken();
      return { ok: false, error: 'NOT_AUTHENTICATED' };
    }

    return await response.json();
  } catch (err) {
    console.error('Ошибка создания игрового слота:', err);
    return { ok: false, error: 'Ошибка подключения к серверу' };
  }
};

/**
 * Обновить игровой слот
 */
export const updateGameSlot = async (slotId: number, name?: string, description?: string): Promise<{ ok: boolean; slot?: GameSlot; error?: string }> => {
  if (!isAuthenticated()) {
    return { ok: false, error: 'NOT_AUTHENTICATED' };
  }

  try {
    const response = await fetch(`${API_URL}/api/slots/${slotId}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ name, description }),
    });

    if (response.status === 401) {
      removeAuthToken();
      return { ok: false, error: 'NOT_AUTHENTICATED' };
    }

    return await response.json();
  } catch (err) {
    console.error('Ошибка обновления игрового слота:', err);
    return { ok: false, error: 'Ошибка подключения к серверу' };
  }
};

/**
 * Удалить игровой слот. `currentSlotId` в ответе — игра, на которую сервер переключил аккаунт,
 * если удалили текущую; null — игр не осталось.
 */
export const deleteGameSlot = async (slotId: number): Promise<{ ok: boolean; currentSlotId?: number | null; error?: string }> => {
  if (!isAuthenticated()) {
    return { ok: false, error: 'NOT_AUTHENTICATED' };
  }

  try {
    const response = await fetch(`${API_URL}/api/slots/${slotId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });

    if (response.status === 401) {
      removeAuthToken();
      return { ok: false, error: 'NOT_AUTHENTICATED' };
    }

    return await response.json();
  } catch (err) {
    console.error('Ошибка удаления игрового слота:', err);
    return { ok: false, error: 'Ошибка подключения к серверу' };
  }
};

/**
 * Переключить АККАУНТ на игровой слот: какая игра откроется при следующей загрузке страницы.
 * Партию этой вкладки не меняет — вызывающий сам сохраняет её, закрывает и перезагружает страницу
 * (features/saveActions.ts).
 */
export const switchGameSlot = async (slotId: number): Promise<{ ok: boolean; slot?: GameSlot; latestSave?: any; error?: string }> => {
  if (!isAuthenticated()) {
    return { ok: false, error: 'NOT_AUTHENTICATED' };
  }

  try {
    const response = await fetch(`${API_URL}/api/slots/${slotId}/switch`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });

    if (response.status === 401) {
      removeAuthToken();
      return { ok: false, error: 'NOT_AUTHENTICATED' };
    }

    return await response.json();
  } catch (err) {
    console.error('Ошибка переключения на игровой слот:', err);
    return { ok: false, error: 'Ошибка подключения к серверу' };
  }
};

/**
 * Получить текущий игровой слот с последним сохранением
 */
export const getCurrentGameSlot = async (): Promise<{ ok: boolean; slot?: GameSlot | null; latestSave?: any; error?: string }> => {
  if (!isAuthenticated()) {
    return { ok: false, error: 'NOT_AUTHENTICATED' };
  }

  try {
    const response = await fetch(`${API_URL}/api/slots/current`, {
      headers: getAuthHeaders(),
    });

    if (response.status === 401) {
      removeAuthToken();
      return { ok: false, error: 'NOT_AUTHENTICATED' };
    }

    return await response.json();
  } catch (err) {
    console.error('Ошибка получения текущего игрового слота:', err);
    return { ok: false, error: 'Ошибка подключения к серверу' };
  }
};

/** Какой слот считает текущим сервер. null — никакого или узнать не удалось. */
export const getCurrentServerSlotId = async (): Promise<number | null> => {
  const list = await getGameSlots();
  return list.ok ? (list.currentSlotId ?? null) : null;
};

/**
 * Слот партии, открытой в ЭТОЙ вкладке; null — ещё не загружена.
 *
 * Раньше читался из localStorage, общего на все вкладки браузера: соседняя вкладка переключала
 * игру, и эта начинала относить свои выдачи и планы к чужой партии (аудит 12.2026, п. 12).
 */
export const getCurrentSlotId = (): number | null => getSaveSlotId();
