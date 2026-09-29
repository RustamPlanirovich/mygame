/**
 * Карта дня — клиентский API (Scens/19, этап 7) и передача забега через перезагрузку.
 *
 * Переключение слота перезагружает страницу (GameSlotsManager делает так же — «для полной
 * инициализации»), поэтому «начать забег на карте дня» живёт в два шага: до перезагрузки —
 * запись в sessionStorage, после загрузки сейва — `consumeDailyHandoff` в App.tsx. sessionStorage,
 * а не localStorage: метка нужна ровно одной вкладке и ровно один раз, и не должна пережить
 * закрытие окна (cleanupLocalStorage.ts объясняет, почему localStorage здесь не место).
 */
import { getAuthHeaders } from './settingsApi';

const API_URL = import.meta.env.VITE_API_URL || '';
const HANDOFF_KEY = 'dailyHandoff';

export interface DailyTopEntry {
  rank: number;
  playerId: string;
  playerName: string;
  score: number;
  mine: boolean;
}

export interface DailyResponse {
  ok: boolean;
  error?: string;
  day?: string;
  seed?: number;
  mapId?: string;
  minutes?: number;
  top?: DailyTopEntry[];
  mine?: { score: number; rank: number } | null;
  participants?: number;
}

export async function getDaily(): Promise<DailyResponse> {
  const response = await fetch(`${API_URL}/api/daily`, { headers: getAuthHeaders() });
  return response.json();
}

export async function submitDailyScore(day: string, score: number): Promise<DailyResponse> {
  const response = await fetch(`${API_URL}/api/daily/score`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ day, score }),
  });
  return response.json();
}

export interface DailyHandoff {
  day: string;
  seed: number;
}

export function setDailyHandoff(handoff: DailyHandoff): void {
  try {
    sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(handoff));
  } catch {
    /* приватное окно: без метки забег просто не начнётся, и панель попросит нажать снова */
  }
}

/** Прочитать и стереть метку. Один раз: повторная загрузка страницы не должна начинать забег заново. */
export function consumeDailyHandoff(): DailyHandoff | null {
  try {
    const raw = sessionStorage.getItem(HANDOFF_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(HANDOFF_KEY);
    const parsed = JSON.parse(raw) as Partial<DailyHandoff>;
    if (typeof parsed.day !== 'string' || typeof parsed.seed !== 'number') return null;
    return { day: parsed.day, seed: parsed.seed };
  } catch {
    return null;
  }
}
