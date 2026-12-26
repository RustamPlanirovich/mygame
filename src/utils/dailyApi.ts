/**
 * Карта дня — клиентский API (Scens/19, этап 7) и передача забега через перезагрузку.
 *
 * Переключение слота перезагружает страницу (GameSlotsManager делает так же — «для полной
 * инициализации»), поэтому «начать забег на карте дня» живёт в два шага: до перезагрузки —
 * запись в sessionStorage, после загрузки сейва — `consumeDailyHandoff` в App.tsx. sessionStorage,
 * а не localStorage: метка нужна ровно одной вкладке и ровно один раз, и не должна пережить
 * закрытие окна (cleanupLocalStorage.ts объясняет, почему localStorage здесь не место).
 */
import { dailySubmitText } from '../core/constants/daily';
import { D, formatNumber } from '../core/math/format';
import { notify } from './notifications';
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
  /** rewarded — награда за эти сутки уже отправлена. */
  mine?: { score: number; rank: number; rewarded?: boolean } | null;
  participants?: number;
  /** Сколько влияния даёт первый зачтённый забег суток. */
  reward?: number;
  /** Сколько отправлено в основную игру сейчас; 0 — не первый забег. */
  granted?: number;
}

export async function getDaily(): Promise<DailyResponse> {
  const response = await fetch(`${API_URL}/api/daily`, { headers: getAuthHeaders() });
  return response.json();
}

/** Отправить счёт и сказать игроку, чем кончилось: раньше забег заканчивался молча (bigplan 71). */
export async function submitDailyScore(day: string, score: number): Promise<DailyResponse> {
  const response = await fetch(`${API_URL}/api/daily/score`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ day, score }),
  });
  const reply: DailyResponse = await response.json();
  const said = dailySubmitText(day, formatNumber(D(score)), reply);
  if (said?.ok) notify.success(said.text, 10_000);
  else if (said) notify.warning(said.text, 10_000);
  return reply;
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
