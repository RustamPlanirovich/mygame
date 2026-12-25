/**
 * ПРАВИЛА ЗАПИСИ СЕЙВА — чистая часть (аудит 12.2026, «Единый порядок записи», п. 10–24, 116–120).
 *
 * Здесь только решения: писать или нет, что значит отказ сервера, годится ли локальный снимок.
 * Сеть и состояние — в saveWriter.ts и saveRevision.ts. Вынесено, потому что ошибка в любом из
 * этих решений стоит игроку базы, а проверить их прогоном интерфейса почти невозможно: нужны
 * две вкладки, обрыв сети посреди ответа и скрытая во время загрузки страница.
 */
import type { VaultResource } from '../core/gameTypes.market';

/**
 * Зачем пишем.
 *  timer   — автосейв; в скрытой вкладке молчит;
 *  hide    — вкладку скрывают;
 *  action  — игрок или игра просят записать сейчас;
 *  leave   — перед сменой партии или выходом.
 */
export type SaveReason = 'timer' | 'hide' | 'action' | 'leave';

const REASONS: readonly SaveReason[] = ['timer', 'hide', 'action', 'leave'];

/** `onClick={saveGame}` передаёт событие мыши — всё незнакомое считаем обычным «записать сейчас». */
export const toSaveReason = (raw: unknown): SaveReason =>
  REASONS.includes(raw as SaveReason) ? (raw as SaveReason) : 'action';

export type SaveResult = { ok: true } | { ok: false; error: string; retry?: boolean; message?: string };

/**
 * Операция сейфа биржи, которую запись партии везёт с собой: сервер проводит обе одной транзакцией
 * (server/vault-ops.js; аудит 12.2026, п. 25, 35).
 */
export interface VaultOp {
  id: string;
  /** claim — получить вывод, начатый клиентом до 12.2026. */
  kind: 'deposit' | 'withdraw' | 'claim';
  resource: VaultResource;
  amount: string;
}

/**
 * Что станет с сейфом биржи, если открыть старую копию: он вернётся к её моменту (п. 205). Суммы — строки
 * сервера, список возвращается ему без изменений как согласие игрока.
 */
export interface VaultChange {
  resource: VaultResource;
  /** Выведенное после копии вернётся в сейф. */
  toVault?: string;
  /** Внесённое после копии уйдёт из сейфа. */
  fromVault?: string;
  /** Внесённое, которого в сейфе уже нет, спишется со склада копии. */
  fromSave?: string;
  /** Нет ни там ни там: копию не открыть. */
  short?: string;
}

/** Номер операции. Не crypto.randomUUID: по http без шифрования его в браузере нет, а игра открывается и так. */
export function newVaultOpId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

/** Операция, исход которой ещё не известен. */
export interface PendingVaultOp extends VaultOp {
  /** Сколько лежало до того, как взнос отложили со склада: возврат не должен упереться в лимит. */
  before: string;
  /** Ответ потерялся: до любой следующей записи надо спросить у сервера, прошла ли она. */
  lost: boolean;
  /** Игроку уже сказали «ждём связи» — об исходе надо сообщить отдельно. */
  reported?: boolean;
}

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

/**
 * Партия открыта из файла другой игры: в сейф биржи она не вносит до первого престижа (bigplan 77; server/file-run.js —
 * замок там). Внутри — счётчики на момент открытия файла. Вкладка возит отметку с собой: у копии и у «Играть здесь» сервер
 * сам не знает, какую партию ему прислали.
 */
export interface FileRun {
  prestiges: number;
  ascensions: number;
}

const asCount = (value: unknown): number => (typeof value === 'number' && value > 0 ? Math.floor(value) : 0);

export const asFileRun = (raw: unknown): FileRun | null =>
  isObject(raw) ? { prestiges: asCount(raw.prestiges), ascensions: asCount(raw.ascensions) } : null;

/** Что значит отказ сервера и что с ним делать. */
export type SaveFailure =
  /** Последним писали мы сами, но ответ потерялся: взять версию и повторить. */
  | { kind: 'own'; saveId: number; revision: number; vaultSeq: number | null }
  /** Записал кто-то другой: вкладка больше не пишет, решает игрок. */
  | { kind: 'foreign'; saveId: number; revision: number; vaultSeq: number | null; updatedAt: string | null }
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

/** Номер операции сейфа: 0 — операций не было, null — сервер его не назвал (старая сборка). */
export const asVaultSeq = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;

/**
 * Знает ли состояние вкладки обо всех операциях сейфа. Нет — писать его нельзя даже по просьбе
 * игрока: внесённое в сейф вернулось бы на склад, а выведенное пропало (п. 25).
 */
export const knowsVault = (mine: number | null, server: number | null): boolean =>
  server === null || (mine ?? 0) === server;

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
    const vaultSeq = asVaultSeq(b.vaultSeq);
    if (b.writerId === writerId) return { kind: 'own', saveId, revision, vaultSeq };
    return { kind: 'foreign', saveId, revision, vaultSeq, updatedAt: typeof b.updatedAt === 'string' ? b.updatedAt : null };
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
  /** Последняя операция сейфа в этой игре. null — сервер старой сборки. */
  vaultSeq?: number | null;
  fileRun?: FileRun | null;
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
  /** Какие операции сейфа учтены в `data`. */
  vaultSeq?: number | null;
  /** Операция, ушедшая на сервер без ответа. В `data` она НЕ учтена: исход узнает загрузка. */
  vaultOp?: VaultOp;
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
 *
 * Операция сейфа — такая же запись, но снимок без неё вернул бы внесённое на склад. Поэтому номер
 * обязан совпасть, либо недостающая операция — та самая, что лежит в снимке.
 */
export function snapshotContinues(snapshot: LocalSnapshot | null, server: ServerSave): boolean {
  if (!snapshot || server.userId === null || server.slotId === null) return false;
  if (snapshot.userId !== server.userId || snapshot.slotId !== server.slotId) return false;
  if (!(snapshot.takenAt > server.writtenAt)) return false;
  const w = server.working;
  if (!w) return snapshot.saveId === null;
  if (snapshot.saveId === w.saveId && snapshot.revision === w.revision) return true;
  if (w.writerId === null || w.writerId !== snapshot.writerId) return false;
  const known = snapshot.vaultSeq ?? null;
  return knowsVault(known, w.vaultSeq ?? null) || (!!snapshot.vaultOp && knowsVault((known ?? 0) + 1, w.vaultSeq ?? null));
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
 * Читается ли сейв — одно правило на вход в игру, открытие копии и файл (bigplan 77).
 *
 * Недостающую секцию загрузчик заполнит начальной: у старых партий её и не было. А секция не того вида (поле — списком,
 * здания — словом) — это порча, и на её месте тоже встала бы начальная: файл с испорченным полем принимался, и вместо
 * базы открывалась пустая площадка. Нет ни одной из главных — это вообще не сейв.
 */
export function isReadableSave(save: unknown): boolean {
  if (!isObject(save)) return false;
  const { resources, buildings, grid } = save;
  const absent = (value: unknown) => value === undefined || value === null;
  if (absent(resources) && absent(buildings) && absent(grid)) return false;
  return (
    (absent(resources) || isObject(resources)) &&
    (absent(buildings) || Array.isArray(buildings)) &&
    (absent(grid) || (isObject(grid) && (absent(grid.tiles) || isObject(grid.tiles))))
  );
}

/** Похож ли файл на сейв: в файле обязаны быть все главные секции, его пишет сама игра. */
export function parseSaveFile(
  text: string,
  clientVersion: number,
): { ok: true; data: Record<string, unknown>; vault: VaultMark | null } | { ok: false; error: 'NOT_A_SAVE' | 'CLIENT_OUTDATED' } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'NOT_A_SAVE' };
  }
  if (!isObject(data) || !isReadableSave(data) || !data.resources || !data.buildings || !data.grid) {
    return { ok: false, error: 'NOT_A_SAVE' };
  }
  if (Number(data.saveVersion) > clientVersion) return { ok: false, error: 'CLIENT_OUTDATED' };
  const { vaultMark, ...save } = data;
  const slotId = isObject(vaultMark) ? asId(vaultMark.slotId) : null;
  const seq = isObject(vaultMark) ? asVaultSeq(vaultMark.seq) : null;
  if (slotId === null || seq === null) return { ok: true, data: save, vault: null };
  const fileRun = asFileRun((vaultMark as Record<string, unknown>).fileRun);
  return { ok: true, data: save, vault: { slotId, seq, ...(fileRun ? { fileRun } : {}) } };
}

/** Отметка в файле сохранения: из какой он игры и какие операции сейфа биржи в нём учтены (п. 205). */
export interface VaultMark {
  slotId: number;
  seq: number;
  /** Файл сделан из партии, которая сама открыта из чужого файла: замок едет дальше. */
  fileRun?: FileRun;
}

/**
 * Какие операции сейфа ЭТОЙ игры знает партия из файла. Файл другой игры или без отметки не знает ни
 * одной: иначе внесённое до импорта осталось бы и в сейфе, и в открытой партии.
 */
export const vaultSeqOfFile = (mark: VaultMark | null, slotId: number | null): number =>
  mark !== null && mark.slotId === slotId ? mark.seq : 0;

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
      return 'Сохранение слишком большое. Напишите об этом в «Связь».';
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
    case 'VAULT_OP_PENDING':
      return 'Сервер ещё не ответил, прошла ли операция с сейфом биржи. Попробуйте, когда вернётся связь.';
    case 'ACCOUNT_BANNED':
      return 'Аккаунт заблокирован.';
    case 'SAVE_NAME_EXISTS':
      return 'Сохранение с таким именем уже есть.';
    case 'SAVE_ON_SCREEN':
      return 'Это и есть партия на экране. Вернуться назад можно из её «Прежних версий».';
    case 'SAVE_NOT_FOUND':
      return 'Такого сохранения больше нет.';
    case 'VAULT_ROLLBACK_CONFIRM':
      return 'Сейф биржи изменился, пока вы решали. Откройте сохранение ещё раз.';
    case 'NOT_A_SAVE':
      return 'Этот файл — не сохранение игры.';
    case 'CLIENT_OUTDATED':
      return 'Файл сделан в более новой версии игры. Обновите страницу.';
    default:
      // Лимит запросов и сбой на сервере проходят сами — остальное повтором не лечится.
      return /^HTTP (5\d\d|429)$|^RATE_LIMITED$|^INTERNAL_ERROR$|^REQUEST_TIMEOUT$/.test(error)
        ? 'Сервер сейчас занят. Попробуйте через минуту.'
        : 'Сервер не принял запись. Попробуйте ещё раз, а если не поможет — напишите в «Связь».';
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
      if (queued) return queued.promise;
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
    /**
     * Запись, которую нельзя слить с соседней: операция сейфа. Ждёт, пока очередь опустеет, а не
     * отказывает из-за идущего автосейва (п. 25).
     */
    async exclusive(run: () => Promise<R>): Promise<R> {
      while (active || queued) {
        await (queued?.promise ?? active)!.then(() => undefined, () => undefined);
      }
      const job: Promise<R> = run().finally(() => {
        if (active === job) active = null;
      });
      active = job;
      return job;
    },
    /** Дождаться, пока не останется ни идущей, ни ждущей записи. */
    async idle(): Promise<void> {
      while (active || queued) {
        await (queued?.promise ?? active)!.then(() => undefined, () => undefined);
      }
    },
  };
}
