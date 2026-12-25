/**
 * СЕТЬ И ЛОКАЛЬНЫЙ СНИМОК СЕЙВА (аудит 12.2026, п. 17–19).
 *
 * Запросы сейвов ходят отсюда, а не голым fetch: у каждого есть срок (зависший запрос раньше
 * держал замок записи, и автосейв молчал до перезагрузки), а большое тело сжимается.
 */
import { noteConnection } from '../utils/connection';
import { getAuthHeaders } from '../utils/settingsApi';
import { askTime, awayClock, noteServerTime } from './awayClock';
import {
  asFileRun, asVaultSeq, parseSnapshot,
  type FileRun, type LocalSnapshot, type VaultChange, type VaultMark, type VaultOp, type WorkingInfo,
} from './savePolicy';

/** Сейв без сжатия — до мегабайта: на 100 кбит/с 500 КБ едут 40 с. Сервер ждёт запись 180 с. */
const SAVE_TIMEOUT_MS = 150_000;
/**
 * Перед уходом из игры и при операции с сейфом на экране ждёт игрок: 20 с и время на само тело при 64 кбит/с. Один общий
 * короткий срок на медленной сети не дал бы сохраниться при выходе никогда.
 */
const leaveTimeoutMs = (bytes: number) => Math.min(SAVE_TIMEOUT_MS, 20_000 + bytes / 8);
const LOAD_TIMEOUT_MS = 120_000;
/** Сверка версии и прочая мелочь. */
const LIGHT_TIMEOUT_MS = 8_000;

/** Меньшее сжимать незачем: выигрыш — доли секунды, а тело перестаёт читаться в отладчике. */
const GZIP_FROM_CHARS = 64 * 1024;

export interface ApiReply {
  status: number;
  body: any;
}

/** Запрос со сроком. Обрыв и срок — не исключение, а код: их разбирают так же, как отказ сервера. */
async function request(url: string, init: RequestInit, timeoutMs: number): Promise<ApiReply | { status: 0; error: 'NETWORK' | 'TIMEOUT' }> {
  const controller = new AbortController();
  const ask = askTime(awayClock, Date.now());
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    // Тело читаем до снятия срока: на плохой сети виснет именно оно, а не заголовки.
    const body = await response.json().catch((e) => {
      if (controller.signal.aborted) throw e;
      return null;
    });
    // Сейвы — единственный разговор, где сервер называет своё время: по нему считают отсутствие (awayClock.ts).
    noteServerTime(awayClock, body?.serverNow, ask, Date.now());
    noteConnection(true);
    return { status: response.status, body };
  } catch (e) {
    console.warn('[save] запрос не прошёл:', url, e);
    noteConnection(false);
    return { status: 0, error: timedOut ? 'TIMEOUT' : 'NETWORK' };
  } finally {
    clearTimeout(timer);
  }
}

export type Reply = Awaited<ReturnType<typeof request>>;

/** Сжать тело, если браузер умеет: 500 КБ сейва превращаются в 60–100 (п. 18). */
async function encodeBody(json: string): Promise<{ body: string | ArrayBuffer; headers: Record<string, string> }> {
  if (json.length < GZIP_FROM_CHARS || typeof CompressionStream === 'undefined') return { body: json, headers: {} };
  try {
    const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
    return { body: await new Response(stream).arrayBuffer(), headers: { 'Content-Encoding': 'gzip' } };
  } catch (e) {
    console.warn('[save] сжать не удалось, отправляем как есть', e);
    return { body: json, headers: {} };
  }
}

export interface PutSaveBody {
  saveType: 'auto' | 'manual';
  data: unknown;
  name?: string;
  slotId?: number;
  saveId?: number;
  baseRevision?: number;
  writerId: string;
  takeover?: boolean;
  /** Какие операции сейфа учтены в `data` и какую провести вместе с записью. */
  vaultSeq?: number;
  vaultOp?: VaultOp;
  /** Отметка записываемой партии. Обязательна: без неё сервер считает вкладку прежней сборкой. */
  fileRun: FileRun | null;
  /** Копия — из файла: по его отметке сервер решает, своя это партия или чужая. null — отметки в файле нет. */
  fileMark?: VaultMark | null;
}

export async function putSave(payload: PutSaveBody, playerWaits = false): Promise<Reply> {
  const { body, headers } = await encodeBody(JSON.stringify(payload));
  return request(
    '/api/saves',
    { method: 'PUT', headers: { ...getAuthHeaders(), 'Content-Type': 'application/json', ...headers }, body },
    playerWaits ? leaveTimeoutMs(typeof body === 'string' ? body.length : body.byteLength) : SAVE_TIMEOUT_MS,
  );
}

/** Последнее сохранение слота. Без номера — текущего слота аккаунта; старый сервер номер не читает. */
export const getLatestSave = (slotId: number | null = null): Promise<Reply> =>
  request(
    // `empty=ok` — «сохранений нет» обычным ответом, а не 404: у новичка это не сбой (bigplan 71).
    `/api/saves/latest/manual?empty=ok${slotId === null ? '' : `&slotId=${slotId}`}`,
    { headers: getAuthHeaders() },
    LOAD_TIMEOUT_MS,
  );

/**
 * Последняя рабочая строка слота, без самого сейва.
 * undefined — узнать не удалось (нет сети, старый сервер): решение отложит сама запись, у неё
 * версия проверяется в любом случае.
 */
export async function getWorkingSave(slotId: number): Promise<WorkingInfo | null | undefined> {
  const reply = await request(`/api/saves/working?slotId=${slotId}`, { headers: getAuthHeaders() }, LIGHT_TIMEOUT_MS);
  if ('error' in reply || reply.status !== 200 || reply.body?.ok !== true) return undefined;
  return readWorking(reply.body.working);
}

/**
 * Прошла ли операция сейфа, ответ на которую потерялся.
 *
 * «Не нашлась» ещё не значит «не пройдёт»: запрос может быть в пути. Закрывает вопрос следующая
 * запись партии — она сменит ревизию, и опоздавшая операция получит отказ.
 */
export async function getVaultOp(
  id: string,
): Promise<{ ok: true; op: { saveId: number; revision: number; vaultSeq: number } | null } | { ok: false; error: string }> {
  const reply = await request(`/api/saves/vault-op/${id}`, { headers: getAuthHeaders() }, LIGHT_TIMEOUT_MS);
  if ('error' in reply) return { ok: false, error: reply.error };
  if (reply.status === 401) return { ok: false, error: 'NOT_AUTHENTICATED' };
  if (reply.status >= 500 || reply.status === 429) return { ok: false, error: String(reply.body?.error ?? `HTTP ${reply.status}`) };
  return { ok: true, op: reply.body?.op ?? null };
}

/** Привести `working` из ответа к типу. undefined — сервер его не прислал. */
export function readWorking(raw: any): WorkingInfo | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const saveId = Number(raw.saveId);
  const revision = Number(raw.revision);
  if (!Number.isInteger(saveId) || !Number.isInteger(revision)) return undefined;
  return {
    saveId,
    revision,
    writerId: typeof raw.writerId === 'string' ? raw.writerId : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    vaultSeq: asVaultSeq(raw.vaultSeq),
    fileRun: asFileRun(raw.fileRun),
  };
}

// ============================================================================
// Открытие копии
// ============================================================================

/** Содержимое сохранения без последствий: по нему проверяют, что копия читается. */
export const getSave = (saveId: number): Promise<Reply> =>
  request(`/api/saves/${saveId}`, { headers: getAuthHeaders() }, LOAD_TIMEOUT_MS);

/**
 * Сделать копию рабочим сейвом игры. Партию подменяет сервер, а не вкладка: вместе с ней сейф биржи
 * возвращается к моменту копии, и разделить это на два запроса нельзя (аудит 12.2026, п. 205).
 */
export const openSave = (
  saveId: number,
  body: { slotId?: number; writerId: string; accepted?: VaultChange[]; detail?: string },
): Promise<Reply> =>
  request(
    `/api/saves/${saveId}/open`,
    {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, now: Date.now() }),
    },
    LOAD_TIMEOUT_MS,
  );

// ============================================================================
// История на сервере
// ============================================================================

export interface SaveVersion {
  id: number;
  revision: number;
  /** Почему отложена; слова — versionNote (core/i18n/saveTexts.ts). */
  reason: string;
  /** Что открывали поверх неё: «копии „До вклада“». */
  detail?: string | null;
  savedAt: string;
}

const refusal = (reply: Reply): { ok: false; error: string } => ({
  ok: false,
  error: 'error' in reply ? reply.error : String(reply.body?.error ?? `HTTP ${reply.status}`),
});

export async function getSaveHistory(saveId: number): Promise<{ ok: true; history: SaveVersion[] } | { ok: false; error: string }> {
  const reply = await request(`/api/saves/${saveId}/history`, { headers: getAuthHeaders() }, LIGHT_TIMEOUT_MS);
  if ('error' in reply || reply.body?.ok !== true || !Array.isArray(reply.body.history)) return refusal(reply);
  return { ok: true, history: reply.body.history };
}

/** Вернуть версию отдельной ручной копией. Рабочая партия остаётся как была. */
export async function restoreSaveVersion(
  historyId: number,
  /** Имя по часам игрока: сервер написал бы время по своим. */
  name: string,
): Promise<{ ok: true; saveId: number; name: string } | { ok: false; error: string }> {
  const reply = await request(
    `/api/saves/history/${historyId}/restore`,
    { method: 'POST', headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) },
    SAVE_TIMEOUT_MS,
  );
  if ('error' in reply || reply.body?.ok !== true) return refusal(reply);
  return { ok: true, saveId: Number(reply.body.save?.id), name: String(reply.body.save?.name ?? '') };
}

// ============================================================================
// Локальный снимок
// ============================================================================

/*
 * localStorage — сознательное исключение из правила «всё на сервере» (cleanupLocalStorage.ts).
 * При закрытии вкладки сеть уже не работает: обычный fetch отменяется, у keepalive предел 64 КБ,
 * а записать синхронно можно только сюда. Живёт снимок до первой удачной записи на сервер.
 */
const SNAPSHOT_PREFIX = 'saveSnapshot.v1.';
const snapshotKey = (userId: number, slotId: number) => `${SNAPSHOT_PREFIX}${userId}.${slotId}`;

export function readSnapshot(userId: number | null, slotId: number | null): LocalSnapshot | null {
  if (userId === null || slotId === null) return null;
  try {
    return parseSnapshot(localStorage.getItem(snapshotKey(userId, slotId)));
  } catch {
    return null;
  }
}

export function dropSnapshot(userId: number | null, slotId: number | null): void {
  if (userId === null || slotId === null) return;
  try {
    localStorage.removeItem(snapshotKey(userId, slotId));
  } catch {
    /* хранилище недоступно — и снимка в нём нет */
  }
}

/** Записать снимок. Квота браузера (~5 МБ) может не пустить: тогда уступают чужие слоты и история цен. */
export function writeSnapshot(snapshot: LocalSnapshot): boolean {
  const key = snapshotKey(snapshot.userId, snapshot.slotId);
  const put = (value: LocalSnapshot) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  };
  if (put(snapshot)) return true;

  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const other = localStorage.key(i);
      if (other?.startsWith(SNAPSHOT_PREFIX) && other !== key) localStorage.removeItem(other);
    }
  } catch {
    return false;
  }
  if (put(snapshot)) return true;

  // История цен — большая часть сейва и единственная, которую не жалко: графики накопятся снова.
  const market = snapshot.data.market as Record<string, unknown> | undefined;
  if (market && put({ ...snapshot, data: { ...snapshot.data, market: { ...market, history: {} } } })) return true;
  console.warn('[save] локальный снимок не поместился в хранилище браузера');
  return false;
}
