/**
 * ЧТО ВКЛАДКА ЗНАЕТ О СВОЁМ СЕЙВЕ (bigplan.md, пункт 30.3; аудит 12.2026, п. 10, 12, 116, 117)
 *
 * Сервер считает записи сохранения (`game_save.revision`). Клиент присылает ту версию,
 * поверх которой он писал; если в БД уже другая — запись отклоняется с 409.
 *
 * ПОЧЕМУ ЗДЕСЬ НЕ ТОЛЬКО ВЕРСИЯ. Раньше вкладка помнила одну пару (saveId, revision), а
 * остальное спрашивала по дороге: какой сейв текущий — у сервера (один указатель на весь
 * аккаунт), какой слот — в localStorage (один на все вкладки браузера). Соседняя вкладка
 * переключала слот, и эта начинала писать свою базу в чужую партию. А факта «сейв вообще
 * загружен» не было нигде: сбой загрузки, обрыв при проверке входа или скрытая во время
 * загрузки вкладка отправляли на сервер стартовую базу поверх настоящей. Теперь слот, строка
 * сейва, версия и признак `loaded` живут в памяти вкладки и меняются только вместе.
 *
 * ПОЧЕМУ НЕ В ИГРОВОМ СТОРЕ. Это не игровое состояние, а факт о конкретной строке в БД: в сейв
 * ему попадать незачем (иначе версия уехала бы внутрь собственных данных), в тик — тем более.
 * Свой маленький стор, а не голые переменные, — потому что на него смотрит интерфейс:
 * индикатор сохранения, вопрос о чужой вкладке, экран неудачной загрузки.
 *
 * ПОЧЕМУ ПАРА (saveId, revision), А НЕ ОДНО ЧИСЛО. Версии разных сейвов между собой не
 * сравнимы. После переключения слота число от предыдущего слота — мусор, который при
 * совпадении значений тихо разрешил бы запись поверх чужого прогресса.
 */
import { create } from 'zustand';
import { asFileRun, asVaultSeq, pickWriterId, type FileRun, type PendingVaultOp } from './savePolicy';

/** Почему вкладка перестала писать: дальше решает игрок (components/game/save/SaveGuard). */
export interface SaveHalt {
  /** foreign — сейв записал кто-то другой; slot-gone — слота больше нет; old-client — на сервере сейв новой сборки. */
  kind: 'foreign' | 'slot-gone' | 'old-client';
  /** Что лежит на сервере сейчас: поверх этой версии пишет «Играть здесь». */
  saveId: number | null;
  revision: number | null;
  updatedAt: string | null;
  /**
   * Там прошла операция сейфа биржи, а здешнее состояние о ней не знает. «Играть здесь» не
   * предлагаем: ресурс оказался бы и на складе, и в сейфе (аудит 12.2026, п. 25).
   */
  mustLoad?: boolean;
}

export interface SaveSession {
  /** Чья это вкладка. Локальный снимок другого игрока применять нельзя. */
  userId: number | null;
  slotId: number | null;
  /** Рабочая строка слота (save_type='auto'). null — слот ещё пуст, первая запись её создаст. */
  saveId: number | null;
  revision: number | null;
  /** Последняя операция сейфа биржи, учтённая в состоянии вкладки. null — сервер номера не назвал. */
  vaultSeq: number | null;
  /** Операция сейфа без известного исхода. */
  vaultOp: PendingVaultOp | null;
  /** Партия из файла другой игры: взнос в сейф закрыт до престижа. null — обычная партия. */
  fileRun: FileRun | null;
  /** Когда записан сейв, с которого вкладка начала (часы браузера). */
  baseWrittenAt: number;
  /** Состояние в памяти — действительно база этого слота. Без этого не пишется НИЧЕГО. */
  loaded: boolean;
  /** Идёт loadGame: состояние вот-вот заменят, писать прежнее уже нельзя. */
  loading: boolean;
  /** Вкладка вернулась из фона и сверяет версию: таймер ждёт результата. */
  verifying: boolean;
  halt: SaveHalt | null;
  /** Следующая запись заменяет чужую версию по решению игрока — сервер обязан сложить её в историю. */
  takeover: boolean;
  /** Почему не открылась база: код для экрана «Повторить». */
  loadError: string | null;

  // ——— для индикатора ———
  saving: boolean;
  lastSavedAt: number | null;
  /** Когда прошла запись ПО ПРОСЬБЕ: на неё отвечают словом, автосейв молчит (bigplan 77). */
  answeredAt: number | null;
  /** С какого момента записи не проходят. null — последняя прошла. */
  failingSince: number | null;
  lastError: string | null;
  /** Сервер больше не принимает токен: нужен повторный вход, партия остаётся в памяти. */
  authLost: boolean;
}

const EMPTY: SaveSession = {
  userId: null,
  slotId: null,
  saveId: null,
  revision: null,
  vaultSeq: null,
  vaultOp: null,
  fileRun: null,
  baseWrittenAt: 0,
  loaded: false,
  loading: false,
  verifying: false,
  halt: null,
  takeover: false,
  loadError: null,
  saving: false,
  lastSavedAt: null,
  answeredAt: null,
  failingSince: null,
  lastError: null,
  authLost: false,
};

export const useSaveSession = create<SaveSession>(() => ({ ...EMPTY }));

export const getSaveSession = (): SaveSession => useSaveSession.getState();

/**
 * Эта строка и есть партия на экране, и пишет в неё эта вкладка. Открыть её «как копию» нельзя: перед открытием игра
 * дописывает последние секунды, то есть вернула бы то же самое (bigplan 73). База не открылась или строку держит
 * другая вкладка — там лежит не то, что на экране, и открыть её есть смысл.
 */
export const isPartyOnScreen = ({ loaded, halt, saveId }: SaveSession, id: number): boolean =>
  loaded && halt === null && saveId === id;
export const patchSaveSession = (patch: Partial<SaveSession>): void => useSaveSession.setState(patch);

const WRITER_KEY = 'saveWriterId';
let writerId: string | null = null;

/** Подпись этой вкладки в каждой записи: по ней отличают свой потерянный ответ от чужой вкладки. */
export function getWriterId(): string {
  if (writerId) return writerId;
  let stored: string | null = null;
  let navigation: string | null = null;
  try {
    stored = sessionStorage.getItem(WRITER_KEY);
    const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    navigation = entry?.type ?? null;
  } catch {
    /* приватное окно или не браузер (тесты): подпись проживёт до перезагрузки */
  }
  writerId = pickWriterId(stored, navigation);
  try {
    sessionStorage.setItem(WRITER_KEY, writerId);
  } catch {
    /* см. выше */
  }
  return writerId;
}

/*
 * КАКАЯ ИГРА ОТКРЫТА В ЭТОЙ ВКЛАДКЕ — через перезагрузку (bigplan 77). Сервер помнит одну игру на аккаунт, последнюю
 * открытую: две вкладки с разными играми, F5 в первой — и в ней открывалась вторая. sessionStorage у каждой вкладки свой;
 * уход в другую игру и выход его чистят (closeSaveSession), и тогда открывается та, что назвал сервер.
 */
const TAB_SLOT_KEY = 'saveTabSlot';

function rememberTabSlot({ userId, slotId }: SaveSession): void {
  if (userId === null || slotId === null) return;
  try {
    sessionStorage.setItem(TAB_SLOT_KEY, `${userId}.${slotId}`);
  } catch {
    /* хранилища нет — после F5 откроется последняя игра аккаунта, как раньше */
  }
}

export function forgetTabSlot(): void {
  try {
    sessionStorage.removeItem(TAB_SLOT_KEY);
  } catch {
    /* см. выше */
  }
}

/** Игра, открытая здесь до перезагрузки. null — вкладка новая или в ней вошёл другой игрок. */
export function recallTabSlot(): number | null {
  try {
    const [userId, slotId] = (sessionStorage.getItem(TAB_SLOT_KEY) ?? '').split('.');
    return positiveInt(userId) !== null && positiveInt(userId) === getSaveSession().userId ? positiveInt(slotId) : null;
  } catch {
    return null;
  }
}

const positiveInt = (value: unknown): number | null => {
  const n = Number(value);
  return value !== null && Number.isInteger(n) && n > 0 ? n : null;
};

/** Чей это вход. Зовётся до загрузки сейва: без id игрока локальные снимки не используются. */
export function setSaveUser(userId: unknown): void {
  patchSaveSession({ userId: positiveInt(userId) });
}

/** Слот партии ЭТОЙ вкладки. Не из localStorage: он один на все вкладки (аудит 12.2026, п. 12). */
export const getSaveSlotId = (): number | null => getSaveSession().slotId;

/** Состояние в памяти — настоящая база игрока, а не стартовая заглушка. */
export const isSaveLoaded = (): boolean => getSaveSession().loaded;

export interface WorkingRow {
  slotId: number | null;
  saveId: unknown;
  revision: unknown;
  vaultSeq?: unknown;
  fileRun?: unknown;
}

const workingPatch = (row: WorkingRow) => {
  const saveId = positiveInt(row.saveId);
  const revision = positiveInt(row.revision);
  // Половина пары бесполезна и опасна: строка без версии ушла бы на сервер записью вслепую.
  return saveId !== null && revision !== null ? { saveId, revision } : { saveId: null, revision: null };
};

/**
 * Запомнить, с чем работаем, ещё не разрешая писать: сейв получен, но не применён. Операция сейфа,
 * ждавшая исхода, относилась к прежнему состоянию: в сейве с сервера она либо уже есть, либо её нет.
 */
export function noteWorkingRow(row: WorkingRow): void {
  patchSaveSession({
    slotId: positiveInt(row.slotId),
    ...workingPatch(row),
    vaultSeq: asVaultSeq(row.vaultSeq),
    vaultOp: null,
    fileRun: asFileRun(row.fileRun),
  });
}

/**
 * База в памяти настоящая — с этого момента вкладка пишет. Зовётся только ПОСЛЕ успешного
 * `set`: пометить раньше значит вернуть ошибку, из-за которой исключение внутри `set`
 * оставляло пустую базу с уже известной версией — и автосейв проходил без конфликта.
 */
export function markSaveLoaded(now: number = Date.now()): void {
  patchSaveSession({
    loaded: true,
    halt: null,
    takeover: false,
    loadError: null,
    failingSince: null,
    lastError: null,
    authLost: false,
    lastSavedAt: now,
  });
  rememberTabSlot(getSaveSession());
}

/** Вкладка больше не хозяйка этой партии: смена слота, выход. Дальше ни записи, ни снимка. */
export function closeSaveSession(): void {
  forgetTabSlot();
  patchSaveSession({ ...EMPTY, userId: getSaveSession().userId });
}

/** Остановить запись до решения игрока. */
export function haltSaves(halt: SaveHalt): void {
  patchSaveSession({ halt });
}

/**
 * Запомнить версию, пришедшую с сервера (успешная запись, админская выдача).
 *
 * У загруженной вкладки меняется только версия СВОЕЙ строки: ручное сохранение — отдельная
 * копия, и её id, попав сюда, увёл бы автосейв писать поверх контрольной точки (п. 21).
 */
export function rememberSaveRevision(saveId: unknown, revision: unknown): void {
  const id = positiveInt(saveId);
  const rev = positiveInt(revision);
  if (id === null || rev === null) return;
  const session = getSaveSession();
  if (session.loaded && session.saveId !== id) return;
  patchSaveSession({ saveId: id, revision: rev });
}

/** Наша строка сменилась: сервер создал её первой записью или назвал в ответе о конфликте. */
export function adoptWorkingRow(saveId: unknown, revision: unknown): void {
  const id = positiveInt(saveId);
  const rev = positiveInt(revision);
  if (id === null || rev === null) return;
  patchSaveSession({ saveId: id, revision: rev });
}

/** Версия для записи в этот saveId — или null, если она неизвестна либо относится к другому сейву. */
export function getSaveRevisionFor(saveId: unknown): number | null {
  const id = positiveInt(saveId);
  const session = getSaveSession();
  return id !== null && id === session.saveId ? session.revision : null;
}

/** Забыть версию: любой случай «дальше мы не знаем, что в БД». */
export function forgetSaveRevision(): void {
  patchSaveSession({ saveId: null, revision: null });
}
