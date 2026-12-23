/**
 * ЕДИНСТВЕННЫЙ ПИСАТЕЛЬ РАБОЧЕГО СЕЙВА (аудит 12.2026, «Единый порядок записи»).
 *
 * Все записи партии — таймер, скрытие вкладки, выдача админа, уход из слота — идут через `flush`.
 * Раньше у записи было несколько хозяев, и каждый чинил свою беду: проигравший гонку перезагружал
 * состояние, повтор после 409 затирал чужое, второй вызов молча бросали.
 *
 * Состояние игры сюда приходит функцией `collect`: модуль не знает о gameStore, поэтому
 * проверяется без него, а стор — без цикла импортов.
 *
 * ОПЕРАЦИЯ СЕЙФА БИРЖИ — тоже запись партии (п. 25, 35): сервер проводит сейв и сейф одной
 * транзакцией. Отправляется она ОДИН раз. Ответ потерялся — вслепую не повторяем: взнос лежит
 * отложенным (в сейве и снимке он при этом числится на складе), и до любой следующей записи
 * спрашиваем сервер, прошла ли операция. «Не нашлась» окончательно только после этой следующей
 * записи: она сменит ревизию, и запрос, застрявший в пути, уже не примут.
 */
import { isAuthenticated } from '../utils/settingsApi';
import {
  classifySaveFailure,
  asVaultSeq,
  compareWorking,
  createSerialWriter,
  knowsVault,
  refuseWrite,
  type SaveFailure,
  type SaveReason,
  type SaveResult,
  type PendingVaultOp,
  type VaultOp,
} from './savePolicy';
import { adoptWorkingRow, getSaveSession, getWriterId, haltSaves, patchSaveSession } from './saveRevision';
import { dropSnapshot, getVaultOp, getWorkingSave, putSave, writeSnapshot } from './saveTransport';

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
  vault: {
    /** Отложить взнос со склада. Возвращает, сколько лежало до этого, или null — столько нет. */
    hold: (op: VaultOp) => string | null;
    /** Исход известен: начислить вывод, забыть о взносе или вернуть его на склад. */
    settle: (op: PendingVaultOp, applied: boolean) => void;
  };
}

/** applied — проведена, refused — ничего не изменилось, pending — сервер пока не ответил. */
export type VaultTransfer = { state: 'applied' } | { state: 'pending' } | { state: 'refused'; error: string; message?: string };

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
      vaultSeq: s.vaultSeq,
      ...(s.vaultOp ? { vaultOp: bareOp(s.vaultOp) } : {}),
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

  /** Операция решилась: счётчики — в сессию, ресурс — туда, где ему место. */
  const settleOp = (applied: boolean) => {
    const op = getSaveSession().vaultOp;
    if (!op) return;
    patchSaveSession({ vaultOp: null });
    deps.vault.settle(op, applied);
  };

  /** Узнать судьбу операции с потерянным ответом. Код ошибки — узнать не вышло, писать пока нельзя. */
  const askAboutLostOp = async (): Promise<string | null> => {
    const op = getSaveSession().vaultOp;
    if (!op) return null;
    const answer = await getVaultOp(op.id);
    if (!answer.ok) return answer.error;
    if (answer.op && getSaveSession().vaultOp?.id === op.id) {
      const { saveId, revision, vaultSeq } = answer.op;
      patchSaveSession({ saveId, revision, vaultSeq });
      settleOp(true);
    }
    return null;
  };

  const lostAuth = (data: Record<string, unknown>) => {
    patchSaveSession({ authLost: true });
    return fail('NOT_AUTHENTICATED', true, data);
  };

  /**
   * @param op операция сейфа, которую надо провести вместе с записью. Тогда `ok` значит «проведена»,
   *   а при отказе всё остаётся как было.
   */
  const write = async (reason: SaveReason, op: VaultOp | null = null): Promise<SaveResult> => {
    const refusal = refuseWrite(reason, conditions());
    if (refusal) {
      if (refusal === 'NOT_AUTHENTICATED') return lostAuth(deps.collect().data);
      return { ok: false, error: refusal };
    }

    /*
     * Решение «заменить чужую версию» хранится до удачной записи, а не живёт одним запросом:
     * оборвись он, следующий автосейв записал бы поверх уже без просьбы сложить её в историю.
     */
    if (reason === 'replace') patchSaveSession({ takeover: true });

    const writerId = getWriterId();
    const slotId = getSaveSession().slotId;
    patchSaveSession({ saving: true });
    try {
      for (let attempt = 1; ; attempt++) {
        // Без нужды не ждём и мига: запись при скрытии вкладки обязана собраться и уйти сразу.
        const unknown = getSaveSession().vaultOp?.lost ? await askAboutLostOp() : null;
        // Пока запрос шёл, вкладка сменила партию: ответ не про неё.
        const isClosed = () => !getSaveSession().loaded || getSaveSession().slotId !== slotId;
        if (isClosed()) return { ok: false, error: 'SESSION_CLOSED' };
        if (unknown) return unknown === 'NOT_AUTHENTICATED' ? lostAuth(deps.collect().data) : fail(unknown, true, deps.collect().data);

        if (op && attempt === 1) {
          const before = deps.vault.hold(op);
          if (before === null) return { ok: false, error: 'NOT_ENOUGH_IN_GAME' };
          patchSaveSession({ vaultOp: { ...op, before, lost: false } });
        }
        const waiting = getSaveSession().vaultOp;
        // О своей операции только что узнали: она прошла, а с ней и запись партии.
        if (op && !waiting) return { ok: true };
        const sending = waiting && !waiting.lost ? bareOp(waiting) : null;
        /** Отказ, после которого операция уже не пройдёт. */
        const refuse = <T extends SaveResult>(result: T): T => {
          settleOp(false);
          return result;
        };

        let collected: CollectedSave;
        try {
          collected = deps.collect();
        } catch (e) {
          console.error('[save] состояние не собралось в сейв', e);
          if (sending) settleOp(false);
          return fail('SERIALIZE_FAILED', false);
        }
        const { data, onPersisted } = collected;
        const collectedAt = Date.now();
        const s = getSaveSession();
        const reply = await putSave(
          {
            saveType: 'auto',
            data,
            writerId,
            ...(slotId !== null ? { slotId } : {}),
            ...(s.saveId !== null && s.revision !== null ? { saveId: s.saveId, baseRevision: s.revision } : {}),
            ...(s.takeover ? { takeover: true } : {}),
            ...(s.vaultSeq !== null ? { vaultSeq: s.vaultSeq } : {}),
            ...(sending ? { vaultOp: sending } : {}),
          },
          reason === 'leave' || sending !== null,
        );
        if (isClosed()) return { ok: false, error: 'SESSION_CLOSED' };

        /** Ответа на операцию нет: следующий круг спросит о ней, прежде чем писать. */
        const loseOp = () => patchSaveSession({ vaultOp: { ...waiting!, lost: true } });

        if ('error' in reply) {
          if (!sending) return fail(reply.error, true, data);
          loseOp();
          continue;
        }

        if (reply.status >= 200 && reply.status < 300 && reply.body?.ok !== false) {
          const row = reply.body?.save;
          adoptWorkingRow(row?.id, row?.revision);
          // Сервер старой сборки поле операции не читает и отвечает без неё — значит, не провёл.
          const applied = sending !== null && reply.body?.vaultOp?.id === sending.id;
          patchSaveSession({
            vaultSeq: asVaultSeq(reply.body?.vaultSeq) ?? s.vaultSeq,
            takeover: false,
            lastSavedAt: Date.now(),
            failingSince: null,
            lastError: null,
            authLost: false,
          });
          settleOp(applied);
          onPersisted?.();
          // Снимок, сделанный уже ПОСЛЕ отправки (вкладку закрывают), новее записанного — оставляем.
          if (snapshotAt <= collectedAt) dropSnapshot(getSaveSession().userId, slotId);
          const written = getSaveSession().saveId;
          if (written !== null && (written !== s.saveId || reason === 'replace')) deps.onRowChanged?.(written);
          if (op && !applied) return { ok: false, error: sending ? 'VAULT_UNSUPPORTED' : 'VAULT_OP_LOST' };
          return { ok: true };
        }

        const failure = await resolveUnknown(classifySaveFailure(reply.status, reply.body, writerId), slotId, writerId);
        switch (failure.kind) {
          case 'own': {
            if (!knowsVault(s.vaultSeq, failure.vaultSeq)) {
              // Операция, о которой спрашивали мгновением раньше, дошла только что.
              if (waiting?.lost && attempt < MAX_ATTEMPTS) continue;
              return refuse(halt({ ...failure, kind: 'foreign', updatedAt: null }));
            }
            adoptWorkingRow(failure.saveId, failure.revision);
            if (attempt < MAX_ATTEMPTS) continue;
            if (sending) settleOp(false);
            return fail('SAVE_OUTDATED', true, data);
          }
          case 'foreign':
          case 'slot-gone':
          case 'old-client':
            return refuse(halt(failure));
          case 'auth':
            if (sending) settleOp(false);
            return lostAuth(data);
          case 'retry':
            if (!sending) return fail(failure.error, true, data);
            // Лимит запросов отказывает до обработки. Остальное — перезапуск, срок, прокси — не говорит,
            // успел ли сервер записать.
            if (reply.status === 429) return refuse({ ok: false, error: failure.error });
            loseOp();
            continue;
          case 'rejected':
            // Отказ в операции — не беда сейва: он уйдёт обычным порядком.
            if (sending) return refuse({ ok: false, error: failure.error, message: reply.body?.message });
            // Один раз на причину: автосейв упрётся в неё снова через полминуты.
            if (s.lastError !== failure.error) deps.onRejected?.(failure.error);
            return fail(failure.error, false, data);
          case 'unknown-revision':
            if (sending) settleOp(false);
            return fail('REVISION_REQUIRED', true, data);
        }
      }
    } finally {
      patchSaveSession({ saving: false });
    }
  };

  const queue = createSerialWriter<SaveResult>((reason) => write(reason));

  return {
    flush: (reason: SaveReason): Promise<SaveResult> => queue.flush(reason),
    idle: queue.idle,
    snapshot: () => snapshot(),
    /** Провести операцию сейфа вместе с записью партии. Идущий автосейв она ждёт. */
    async transfer(op: VaultOp): Promise<VaultTransfer> {
      const result = await queue.exclusive(async () => {
        // Прежняя операция без исхода или неизвестный номер последней: сначала обычная запись,
        // она выяснит и то и другое.
        if (getSaveSession().vaultOp || getSaveSession().vaultSeq === null) {
          const settled = await write('action');
          if (!settled.ok) return settled;
          if (getSaveSession().vaultSeq === null) return { ok: false, error: 'VAULT_UNSUPPORTED' };
        }
        return write('action', op);
      });
      if (result.ok) return { state: 'applied' };
      const waiting = getSaveSession().vaultOp;
      if (waiting?.id !== op.id) return { state: 'refused', error: result.error, message: result.message };
      patchSaveSession({ vaultOp: { ...waiting, reported: true } });
      return { state: 'pending' };
    },
    /** Партия открыта из снимка, а в нём — операция без ответа: снова откладываем и спрашиваем. */
    resumeOp(op: VaultOp): void {
      const before = deps.vault.hold(op);
      if (before !== null) patchSaveSession({ vaultOp: { ...op, before, lost: true, reported: true } });
    },
  };
}

const bareOp = ({ id, kind, resource, amount }: VaultOp): VaultOp => ({ id, kind, resource, amount });

/** Остановить запись до решения игрока — или до перезагрузки, если решать нечего. */
function halt(failure: Extract<SaveFailure, { kind: 'foreign' | 'slot-gone' | 'old-client' }>): SaveResult {
  if (failure.kind === 'foreign') {
    const { kind, saveId, revision, vaultSeq, updatedAt } = failure;
    haltSaves({ kind, saveId, revision, updatedAt, mustLoad: !knowsVault(getSaveSession().vaultSeq, vaultSeq) });
  } else {
    haltSaves({ kind: failure.kind, saveId: null, revision: null, updatedAt: null });
  }
  return { ok: false, error: 'SAVE_HALTED' };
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
  const { saveId, revision, updatedAt = null, vaultSeq = null } = working;
  return working.writerId === writerId
    ? { kind: 'own', saveId, revision, vaultSeq }
    : { kind: 'foreign', saveId, revision, vaultSeq, updatedAt };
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
    if (!server || verdict === 'same') return true;
    // Своя запись с операцией сейфа, ответ на которую не дошёл: разберётся ближайшая запись.
    if (verdict === 'own' && mine.vaultOp) return true;
    const { saveId, revision, updatedAt = null, vaultSeq = null } = server;
    if (verdict === 'own' && knowsVault(mine.vaultSeq, vaultSeq)) {
      adoptWorkingRow(saveId, revision);
      return true;
    }
    halt({ kind: 'foreign', saveId, revision, vaultSeq, updatedAt });
    return false;
  } finally {
    patchSaveSession({ verifying: false });
  }
}
