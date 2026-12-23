/**
 * ЕДИНСТВЕННЫЙ ПИСАТЕЛЬ РАБОЧЕГО СЕЙВА (аудит 12.2026, «Единый порядок записи»).
 *
 * Все записи партии — таймер, скрытие вкладки, выдача админа, уход из слота — идут через `flush`.
 * Раньше у записи было несколько хозяев, и каждый чинил свою беду: проигравший гонку перезагружал
 * состояние, повтор после 409 затирал чужое, второй вызов молча бросали.
 *
 * Состояние игры сюда приходит функцией `collect`: модуль не знает о gameStore, поэтому
 * проверяется без него, а стор — без цикла импортов.
 */
import { isAuthenticated } from '../utils/settingsApi';
import {
  classifySaveFailure,
  compareWorking,
  createSerialWriter,
  refuseWrite,
  type SaveFailure,
  type SaveReason,
  type SaveResult,
} from './savePolicy';
import { adoptWorkingRow, getSaveSession, getWriterId, haltSaves, patchSaveSession } from './saveRevision';
import { dropSnapshot, getWorkingSave, putSave, writeSnapshot } from './saveTransport';

export interface CollectedSave {
  data: Record<string, unknown>;
  /** Вызвать, когда именно ЭТОТ payload лёг на сервер. */
  onPersisted?: () => void;
}

export interface SaveWriterDeps {
  collect: () => CollectedSave;
  /** Отказ, который повтор не вылечит: игроку нужно сказать словами. */
  onRejected?: (error: string) => void;
  /** Запись прошла в другую строку, чем раньше, — передвинуть указатель аккаунта. */
  onRowChanged?: (saveId: number) => void;
}

/** Своя потерянная запись и неизвестная версия лечатся повтором, но не бесконечным. */
const MAX_ATTEMPTS = 3;

const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export function createSaveWriter(deps: SaveWriterDeps) {
  const conditions = () => {
    const s = getSaveSession();
    return {
      loaded: s.loaded,
      loading: s.loading,
      verifying: s.verifying,
      halted: s.halt !== null,
      authenticated: isAuthenticated(),
      hidden: isHidden(),
    };
  };

  /** Когда сделан последний снимок этой вкладки. */
  let snapshotAt = 0;

  /** Снимок в localStorage: переживёт закрытие вкладки и сервер, который не отвечает. */
  const snapshot = (data?: Record<string, unknown>): boolean => {
    const s = getSaveSession();
    // Те же условия, что у записи на сервер, кроме входа: истёкшая сессия — не повод терять игру.
    if (!s.loaded || s.loading || s.halt || s.userId === null || s.slotId === null) return false;
    snapshotAt = Date.now();
    return writeSnapshot({
      v: 1,
      userId: s.userId,
      slotId: s.slotId,
      saveId: s.saveId,
      revision: s.revision,
      writerId: getWriterId(),
      takenAt: snapshotAt,
      data: data ?? deps.collect().data,
    });
  };

  const fail = (error: string, retry: boolean, data?: Record<string, unknown>): SaveResult => {
    const s = getSaveSession();
    patchSaveSession({ failingSince: s.failingSince ?? Date.now(), lastError: error });
    // Сервер недоступен — следующего шанса может не быть: вкладку закроют или телефон её убьёт.
    if (data) snapshot(data);
    return { ok: false, error, retry };
  };

  const write = async (reason: SaveReason): Promise<SaveResult> => {
    const refusal = refuseWrite(reason, conditions());
    if (refusal) {
      if (refusal === 'NOT_AUTHENTICATED') {
        patchSaveSession({ authLost: true });
        return fail(refusal, true, deps.collect().data);
      }
      return { ok: false, error: refusal };
    }

    /*
     * Решение «заменить чужую версию» хранится до удачной записи, а не живёт одним запросом:
     * оборвись он, следующий автосейв записал бы поверх уже без просьбы сложить её в историю.
     */
    if (reason === 'replace') patchSaveSession({ takeover: true });

    let collected: CollectedSave;
    try {
      collected = deps.collect();
    } catch (e) {
      console.error('[save] состояние не собралось в сейв', e);
      return fail('SERIALIZE_FAILED', false);
    }
    const { data, onPersisted } = collected;
    const collectedAt = Date.now();
    const writerId = getWriterId();
    const slotId = getSaveSession().slotId;
    patchSaveSession({ saving: true });

    try {
      for (let attempt = 1; ; attempt++) {
        const s = getSaveSession();
        const reply = await putSave(
          {
            saveType: 'auto',
            data,
            writerId,
            ...(slotId !== null ? { slotId } : {}),
            ...(s.saveId !== null && s.revision !== null ? { saveId: s.saveId, baseRevision: s.revision } : {}),
            ...(s.takeover ? { takeover: true } : {}),
          },
          reason === 'leave',
        );

        // Пока запрос шёл, вкладка сменила партию: ответ не про неё.
        const now = getSaveSession();
        if (!now.loaded || now.slotId !== slotId) return { ok: false, error: 'SESSION_CLOSED' };

        if ('error' in reply) return fail(reply.error, true, data);

        if (reply.status >= 200 && reply.status < 300 && reply.body?.ok !== false) {
          const row = reply.body?.save;
          adoptWorkingRow(row?.id, row?.revision);
          patchSaveSession({
            takeover: false,
            lastSavedAt: Date.now(),
            failingSince: null,
            lastError: null,
            authLost: false,
          });
          onPersisted?.();
          // Снимок, сделанный уже ПОСЛЕ отправки (вкладку закрывают), новее записанного — оставляем.
          if (snapshotAt <= collectedAt) dropSnapshot(now.userId, slotId);
          const written = getSaveSession().saveId;
          if (written !== null && (written !== s.saveId || reason === 'replace')) deps.onRowChanged?.(written);
          return { ok: true };
        }

        const failure = await resolveUnknown(classifySaveFailure(reply.status, reply.body, writerId), slotId, writerId);
        switch (failure.kind) {
          case 'own':
            adoptWorkingRow(failure.saveId, failure.revision);
            if (attempt < MAX_ATTEMPTS) continue;
            return fail('SAVE_OUTDATED', true, data);
          case 'foreign':
            haltSaves({ kind: 'foreign', saveId: failure.saveId, revision: failure.revision, updatedAt: failure.updatedAt });
            return { ok: false, error: 'SAVE_HALTED' };
          case 'slot-gone':
          case 'old-client':
            haltSaves({ kind: failure.kind, saveId: null, revision: null, updatedAt: null });
            return { ok: false, error: 'SAVE_HALTED' };
          case 'auth':
            patchSaveSession({ authLost: true });
            return fail('NOT_AUTHENTICATED', true, data);
          case 'retry':
            return fail(failure.error, true, data);
          case 'rejected':
            // Один раз на причину: автосейв упрётся в неё снова через полминуты.
            if (now.lastError !== failure.error) deps.onRejected?.(failure.error);
            return fail(failure.error, false, data);
          case 'unknown-revision':
            return fail('REVISION_REQUIRED', true, data);
        }
      }
    } finally {
      patchSaveSession({ saving: false });
    }
  };

  const queue = createSerialWriter<SaveResult>(write);

  return {
    flush: (reason: SaveReason): Promise<SaveResult> => queue.flush(reason),
    idle: queue.idle,
    snapshot: () => snapshot(),
  };
}

/**
 * Сервер сказал «строка есть, назови версию» — так бывает, когда ответ на САМУЮ ПЕРВУЮ запись
 * слота потерялся или слот тем временем начали в другой вкладке. Номер сервер намеренно не
 * называет (старый клиент написал бы по нему поверх), поэтому спрашиваем, чья строка.
 */
async function resolveUnknown(failure: SaveFailure, slotId: number | null, writerId: string): Promise<SaveFailure> {
  if (failure.kind !== 'unknown-revision' || slotId === null) return failure;
  const working = await getWorkingSave(slotId);
  if (!working) return failure;
  return working.writerId === writerId
    ? { kind: 'own', saveId: working.saveId, revision: working.revision }
    : { kind: 'foreign', saveId: working.saveId, revision: working.revision, updatedAt: working.updatedAt ?? null };
}

/**
 * Вкладка вернулась из фона: её версия всё ещё последняя? Возвращает false, если партию за это
 * время продолжили в другом месте, — тогда ни офлайн-дохода, ни записи, решает игрок.
 * Без связи отвечаем true: у самой записи версия проверяется всё равно.
 */
export async function verifyWorkingSave(): Promise<boolean> {
  const before = getSaveSession();
  if (!before.loaded || before.halt || before.slotId === null) return false;
  patchSaveSession({ verifying: true });
  try {
    const server = await getWorkingSave(before.slotId);
    const mine = getSaveSession();
    if (!mine.loaded || mine.halt || mine.slotId !== before.slotId) return false;
    if (server === undefined) return true;
    const verdict = compareWorking(mine, server, getWriterId());
    if (verdict === 'own' && server) adoptWorkingRow(server.saveId, server.revision);
    if (verdict !== 'foreign' || !server) return true;
    haltSaves({ kind: 'foreign', saveId: server.saveId, revision: server.revision, updatedAt: server.updatedAt ?? null });
    return false;
  } finally {
    patchSaveSession({ verifying: false });
  }
}
