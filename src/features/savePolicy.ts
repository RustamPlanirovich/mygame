/**
 * ПРАВИЛА ЗАПИСИ СЕЙВА — чистая часть (аудит 12.2026, «Единый порядок записи», п. 10–24, 116–120).
 *
 * Здесь только решения: писать или нет, что значит отказ сервера, годится ли локальный снимок.
 * Сеть и состояние — в saveWriter.ts и saveRevision.ts. Вынесено, потому что ошибка в любом из
 * этих решений стоит игроку базы, а проверить их прогоном интерфейса почти невозможно: нужны
 * две вкладки, обрыв сети посреди ответа и скрытая во время загрузки страница.
 */

/**
 * Зачем пишем.
 *  timer   — автосейв; в скрытой вкладке молчит;
 *  hide    — вкладку скрывают;
 *  action  — игрок или игра просят записать сейчас;
 *  leave   — перед сменой партии или выходом;
 *  replace — состояние заменено целиком (открыли копию): прежняя версия обязана уйти в историю.
 */
export type SaveReason = 'timer' | 'hide' | 'action' | 'leave' | 'replace';

const REASONS: readonly SaveReason[] = ['timer', 'hide', 'action', 'leave', 'replace'];

/** `onClick={saveGame}` передаёт событие мыши — всё незнакомое считаем обычным «записать сейчас». */
export const toSaveReason = (raw: unknown): SaveReason =>
  REASONS.includes(raw as SaveReason) ? (raw as SaveReason) : 'action';

export type SaveResult = { ok: true } | { ok: false; error: string; retry?: boolean };

export interface WriteConditions {
  loaded: boolean;
  loading: boolean;
  verifying: boolean;
  halted: boolean;
  authenticated: boolean;
  hidden: boolean;
}

/**
 * Можно ли писать прямо сейчас. null — можно, иначе код отказа.
 *
 * `loaded` — первым: незагруженная вкладка держит в памяти СТАРТОВУЮ базу, и любая запись из неё
 * стирает настоящую (п. 10, 116, 117). Проверка стоит здесь, внутри записи, а не у вызывающих:
 * их больше десятка, и достаточно забыть одного.
 */
export function refuseWrite(reason: SaveReason, c: WriteConditions): string | null {
  if (!c.loaded) return 'NOT_LOADED';
  if (c.loading) return 'LOADING';
  if (c.halted) return 'SAVE_HALTED';
  if (!c.authenticated) return 'NOT_AUTHENTICATED';
  // Скрытая вкладка сохранилась в момент скрытия и с тех пор не считалась: по таймеру она
  // возвращала бы на сервер старое состояние поверх активной (п. 13).
  if (reason === 'timer' && c.hidden) return 'HIDDEN';
  // Вернулись из фона: сначала сверка версии и офлайн-доход, запись — после них.
  if (reason === 'timer' && c.verifying) return 'VERIFYING';
  return null;
}

/** Что значит отказ сервера и что с ним делать. */
export type SaveFailure =
  /** Последним писали мы сами, но ответ потерялся: взять версию и повторить. */
  | { kind: 'own'; saveId: number; revision: number }
  /** Записал кто-то другой: вкладка больше не пишет, решает игрок. */
  | { kind: 'foreign'; saveId: number; revision: number; updatedAt: string | null }
  /** Строка есть, а версии мы не знаем: сначала спросить её у сервера. */
  | { kind: 'unknown-revision' }
  | { kind: 'slot-gone' }
  | { kind: 'old-client' }
  | { kind: 'auth' }
  /** Временное: сеть, перезапуск сервера, лимит запросов. */
  | { kind: 'retry'; error: string }
  /** Повтор не поможет: сейв слишком большой, аккаунт заблокирован. */
  | { kind: 'rejected'; error: string };

const asId = (value: unknown): number | null => {
  const n = Number(value);
  return value !== null && Number.isInteger(n) && n > 0 ? n : null;
};

export function classifySaveFailure(status: number, body: unknown, writerId: string): SaveFailure {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const error = typeof b.error === 'string' ? b.error : `HTTP ${status}`;

  if (status === 401) return { kind: 'auth' };
  if (error === 'SAVE_VERSION_OLDER') return { kind: 'old-client' };
  if (error === 'SLOT_NOT_FOUND' || error === 'NO_CURRENT_SLOT') return { kind: 'slot-gone' };
  if (error === 'REVISION_REQUIRED') return { kind: 'unknown-revision' };
  if (error === 'SAVE_OUTDATED') {
    const saveId = asId(b.saveId);
    const revision = asId(b.revision);
    if (saveId === null || revision === null) return { kind: 'unknown-revision' };
    /*
     * Пустой writerId — НЕ наш: так помечена правка сейва из админки, и запись поверх неё
     * молча отменила бы работу администратора.
     */
    if (b.writerId === writerId) return { kind: 'own', saveId, revision };
    return { kind: 'foreign', saveId, revision, updatedAt: typeof b.updatedAt === 'string' ? b.updatedAt : null };
  }
  // 404 без кода — ответ прокси во время выкатки, а не «сейва нет».
  if (status >= 500 || status === 404 || status === 408 || status === 425 || status === 429) {
    return { kind: 'retry', error };
  }
  return { kind: 'rejected', error };
}

/** Последняя рабочая строка слота, как её отдаёт GET /api/saves/working. */
export interface WorkingInfo {
  saveId: number;
  revision: number;
  writerId: string | null;
  updatedAt?: string | null;
}

/** Сверка после возвращения во вкладку: на сервере всё ещё наша версия? */
export function compareWorking(
  mine: { saveId: number | null; revision: number | null },
  server: WorkingInfo | null,
  writerId: string,
): 'same' | 'own' | 'foreign' {
  // Строки нет — затирать нечего, первая запись её создаст.
  if (!server) return 'same';
  // «Не новее нашей», а не «равна»: сверка могла прочитать строку до того, как дошла наша же
  // запись, сделанная при скрытии вкладки, — это не чужая версия, а вчерашняя.
  if (server.saveId === mine.saveId && mine.revision !== null && server.revision <= mine.revision) return 'same';
  return server.writerId === writerId ? 'own' : 'foreign';
}

// ============================================================================
// Локальный снимок: последние секунды игры перед закрытием вкладки (п. 17)
// ============================================================================

export interface LocalSnapshot {
  v: 1;
  userId: number;
  slotId: number;
  saveId: number | null;
  /** Версия, поверх которой он сделан: применим, только пока на сервере она же. */
  revision: number | null;
  writerId: string;
  takenAt: number;
  data: Record<string, unknown>;
}

export interface ServerSave {
  userId: number | null;
  slotId: number | null;
  /** Рабочая строка слота; null — слот пуст или в нём только ручные копии. */
  working: WorkingInfo | null;
  /** Когда клиент собрал payload, который сейчас отдаёт сервер (`data.writtenAt`). 0 — старый сейв. */
  writtenAt: number;
}

/**
 * Продолжает ли снимок то, что лежит на сервере.
 *
 * Без проверки версии он воскресил бы старую базу поверх сыгранного на телефоне, без userId —
 * попал бы в чужой аккаунт. Разошедшаяся версия допустима в одном случае: последним писал сам
 * автор снимка — запись при скрытии дошла, а ответа вкладка уже не увидела.
 */
export function snapshotContinues(snapshot: LocalSnapshot | null, server: ServerSave): boolean {
  if (!snapshot || server.userId === null || server.slotId === null) return false;
  if (snapshot.userId !== server.userId || snapshot.slotId !== server.slotId) return false;
  if (!(snapshot.takenAt > server.writtenAt)) return false;
  const w = server.working;
  if (!w) return snapshot.saveId === null;
  if (snapshot.saveId === w.saveId && snapshot.revision === w.revision) return true;
  return w.writerId !== null && w.writerId === snapshot.writerId;
}

export function parseSnapshot(raw: string | null): LocalSnapshot | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<LocalSnapshot> | null;
    if (!s || s.v !== 1 || !s.data || typeof s.data !== 'object') return null;
    if (asId(s.userId) === null || asId(s.slotId) === null || !Number.isFinite(s.takenAt)) return null;
    return s as LocalSnapshot;
  } catch {
    return null;
  }
}

// ============================================================================
// Файл сохранения (п. 23)
// ============================================================================

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Похож ли файл на сейв. Без проверки любой JSON открылся бы «успешно»: загрузчик терпим и на месте
 * недостающих секций ставит начальные — игрок получил бы пустую базу вместо своей.
 */
export function parseSaveFile(
  text: string,
  clientVersion: number,
): { ok: true; data: Record<string, unknown> } | { ok: false; error: 'NOT_A_SAVE' | 'CLIENT_OUTDATED' } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'NOT_A_SAVE' };
  }
  if (!isObject(data) || !isObject(data.resources) || !Array.isArray(data.buildings) || !isObject(data.grid)) {
    return { ok: false, error: 'NOT_A_SAVE' };
  }
  if (Number(data.saveVersion) > clientVersion) return { ok: false, error: 'CLIENT_OUTDATED' };
  return { ok: true, data };
}

// ============================================================================
// Мелкие правила
// ============================================================================

/**
 * Подпись вкладки. F5 её сохраняет: запись, отправленная перед самой перезагрузкой, доезжает уже
 * после неё и с новой подписью выглядела бы чужой вкладкой. Но «Дублировать вкладку» копирует
 * sessionStorage вместе с подписью, поэтому прежняя годится только после настоящей перезагрузки —
 * иначе две вкладки считали бы записи друг друга своими и снова затирали бы одна другую.
 */
export function pickWriterId(stored: string | null, navigation: string | null): string {
  if (stored && navigation === 'reload') return stored;
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Точка отсчёта офлайна в payload.
 *
 * Пока отчёт об отсутствии не принят, его добычи в ресурсах нет, а обычный savedAt = «сейчас»
 * говорил бы, что отсутствие оплачено: автосейв под открытым окном стирал доход за ночь (п. 118).
 * Сдвигаем на ДЛИНУ отсутствия, а не ставим его начало: минуты, сыгранные с открытым окном, уже
 * начислены тиком, и от начала периода они оплатились бы второй раз.
 */
export function unpaidSavedAt(now: number, report: { elapsedSeconds: number } | null): number {
  const unpaidMs = report && Number.isFinite(report.elapsedSeconds) ? Math.max(0, report.elapsedSeconds) * 1000 : 0;
  return now - unpaidMs;
}

/** Пауза до следующей попытки: после сбоя 5, 10, 20 с и дальше обычные 30. */
export function autosaveDelayMs(failures: number, intervalSeconds: number): number {
  const base = intervalSeconds * 1000;
  return failures <= 0 ? base : Math.min(base, 5000 * 2 ** (failures - 1));
}

/** Разрыв настенных часов между кадрами, начиная с которого время считается отсутствием. */
export const WALL_GAP_MS = 60_000;

/**
 * Сколько времени видимая вкладка не считалась (п. 126): ноутбук уснул, не скрывая страницу.
 * Скрытую не трогаем — её время считает возвращение из фона, и оплатить его дважды нельзя.
 */
export function wallGapMs(previous: number | null, now: number, hidden: boolean): number {
  if (previous === null || hidden) return 0;
  const gap = now - previous;
  return gap >= WALL_GAP_MS ? gap : 0;
}

/** «только что», «40 с назад», «3 мин назад» — для индикатора. */
export function agoText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 5) return 'только что';
  return `${spanText(s * 1000)} назад`;
}

export function spanText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} с`;
  if (s < 3600) return `${Math.floor(s / 60)} мин`;
  return `${Math.floor(s / 3600)} ч`;
}

/** Человеческая причина отказа. Коды сервера игроку не показываем. */
export function saveProblemText(error: string): string {
  // Загрузка копии отдаёт исключение строкой: «Error: SAVE_UNREADABLE».
  if (error.includes('SAVE_UNREADABLE')) return 'Это сохранение не удалось прочитать. Партия на экране не изменена.';
  switch (error) {
    case 'PAYLOAD_TOO_LARGE':
      return 'Сохранение слишком большое. Сообщите администратору.';
    case 'NOT_AUTHENTICATED':
      return 'Вход устарел. Войдите снова — партия останется на экране.';
    case 'NETWORK':
      return 'Нет связи с сервером.';
    case 'TIMEOUT':
      return 'Сервер не ответил вовремя.';
    case 'NOT_LOADED':
    case 'LOADING':
      return 'База ещё не загружена.';
    case 'SAVE_HALTED':
      return 'Партия открыта в другом месте.';
    case 'ACCOUNT_BANNED':
      return 'Аккаунт заблокирован.';
    case 'SAVE_NAME_EXISTS':
      return 'Сохранение с таким именем уже есть.';
    case 'SAVE_NOT_FOUND':
      return 'Такого сохранения больше нет.';
    case 'NOT_A_SAVE':
      return 'Этот файл — не сохранение игры.';
    case 'CLIENT_OUTDATED':
      return 'Файл сделан в более новой версии игры. Обновите страницу.';
    default:
      return `Сервер не принял запись (${error}).`;
  }
}

/**
 * Одна запись в работе, одна в очереди.
 *
 * Прежний замок отвечал второму вызову «уже пишем» и бросал его: «сохранить перед уходом» во время
 * автосейва не сохраняло ничего (п. 22). Теперь опоздавший ждёт СВОЮ запись, и она собирает
 * состояние заново. Таймеру своя не нужна — ему хватает конца текущей.
 */
export function createSerialWriter<R>(write: (reason: SaveReason) => Promise<R>) {
  let active: Promise<R> | null = null;
  let queued: { reason: SaveReason; promise: Promise<R> } | null = null;

  const start = (reason: SaveReason): Promise<R> => {
    const run: Promise<R> = write(reason).finally(() => {
      if (active === run) active = null;
    });
    active = run;
    return run;
  };

  return {
    flush(reason: SaveReason): Promise<R> {
      if (!active && !queued) return start(reason);
      if (reason === 'timer') return active ?? queued!.promise;
      if (queued) {
        // «Прежнюю версию — в историю» сильнее любой другой причины: потерять её в очереди нельзя.
        if (reason === 'replace') queued.reason = 'replace';
        return queued.promise;
      }
      const job = { reason, promise: null as unknown as Promise<R> };
      job.promise = active!
        .then(() => undefined, () => undefined)
        .then(() => {
          queued = null;
          return start(job.reason);
        });
      queued = job;
      return job.promise;
    },
    /** Дождаться, пока не останется ни идущей, ни ждущей записи. */
    async idle(): Promise<void> {
      while (active || queued) {
        await (queued?.promise ?? active)!.then(() => undefined, () => undefined);
      }
    },
  };
}
