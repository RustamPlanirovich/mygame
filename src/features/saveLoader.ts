/**
 * КАКУЮ БАЗУ ОТКРЫТЬ (аудит 12.2026, п. 10, 12, 17, 119, 120).
 *
 * Отвечает только «вот сейв», «слот пуст» или «не узнал». Различие между двумя последними и есть
 * разница между новой игрой и потерянной: раньше любой 404 (в том числе от прокси во время
 * выкатки) начинал партию заново, а любой другой отказ молча оставлял на экране стартовую базу.
 */
import { getCurrentServerSlotId, switchGameSlot } from '../utils/settingsApi';
import { openSlotForPlay } from '../utils/slotRecovery';
import { awayOnLoad, readSaveMarks, type LoadedAway } from './awayClock';
import { asFileRun, asVaultSeq, snapshotContinues, type FileRun, type VaultOp, type WorkingInfo } from './savePolicy';
import { getSaveSession } from './saveRevision';
import { getLatestSave, readSnapshot, readWorking } from './saveTransport';

export type SlotSave =
  | {
      kind: 'save';
      slotId: number | null;
      saveId: number | null;
      revision: number | null;
      /** Операции сейфа, учтённые в `data`; vaultOp — та, что ушла из этого снимка без ответа. */
      vaultSeq: number | null;
      vaultOp?: VaultOp;
      /** Партия из файла другой игры (savePolicy.FileRun). */
      fileRun?: FileRun | null;
      data: any;
      fromSnapshot: boolean;
      /** Сколько партия не жила — по часам сервера. */
      away: LoadedAway;
    }
  | { kind: 'empty'; slotId: number; vaultSeq: number | null }
  | { kind: 'failed'; error: string };

const failed = (error: string): SlotSave => ({ kind: 'failed', error });

export async function fetchSlotSave(options: {
  /** Слот уже открытой партии: повторная загрузка не должна увести вкладку в соседнюю игру. */
  expectSlotId: number | null;
  /** Версия схемы сейва этой сборки. */
  clientVersion: number;
}): Promise<SlotSave> {
  const { expectSlotId, clientVersion } = options;
  const { userId } = getSaveSession();
  let orphan: unknown | null = null;
  let recovered = false;
  let switchedBack = false;

  for (;;) {
    const reply = await getLatestSave(expectSlotId);
    if ('error' in reply) return failed(reply.error);
    const { status, body } = reply;
    if (status === 401) return failed('NOT_AUTHENTICATED');

    if (body?.error === 'NO_CURRENT_SLOT') {
      if (recovered) return failed('NO_CURRENT_SLOT');
      recovered = true;
      const opened = await openSlotForPlay();
      if (!opened.ok) return failed(opened.error);
      orphan = opened.orphan;
      continue;
    }

    if (body?.error === 'NO_SAVES_FOR_SLOT') {
      const slotId = Number(body.slotId) || expectSlotId || (await getCurrentServerSlotId());
      // Без номера слота первая запись ушла бы неизвестно куда — это не «новая игра», а сбой.
      if (!slotId) return failed('NO_CURRENT_SLOT');
      const vaultSeq = asVaultSeq(body.vaultSeq);
      // Партии на сервере ещё не было: времени её записи он не знает, остаются часы компьютера.
      const awayOf = (data: unknown) => awayOnLoad({ idleMs: null, row: null, snapshot: readSaveMarks(data), now: Date.now() });
      if (orphan) {
        return { kind: 'save', slotId, saveId: null, revision: null, vaultSeq, data: orphan, fromSnapshot: false, away: awayOf(orphan) };
      }
      // Новичок закрыл вкладку до первого автосейва: на сервере пусто, а база есть.
      const snapshot = readSnapshot(userId, slotId);
      if (snapshotContinues(snapshot, { userId, slotId, working: null, writtenAt: 0 })) {
        const { data, vaultOp } = snapshot!;
        return { kind: 'save', slotId, saveId: null, revision: null, vaultSeq, vaultOp, data, fromSnapshot: true, away: awayOf(data) };
      }
      return { kind: 'empty', slotId, vaultSeq };
    }

    if (status !== 200 || !body?.ok) return failed(typeof body?.error === 'string' ? body.error : `HTTP ${status}`);
    const row = body.save;
    if (!row?.data || typeof row.data !== 'object') return failed('SAVE_BROKEN');

    const slotId = Number(body.slotId ?? row.slot_id) || null;
    if (expectSlotId !== null && slotId !== null && slotId !== expectSlotId) {
      if (switchedBack) return failed('SLOT_CHANGED');
      switchedBack = true;
      const switched = await switchGameSlot(expectSlotId);
      if (!switched.ok) return failed(switched.error ?? 'SLOT_CHANGED');
      continue;
    }

    /*
     * Сейв записан более новой сборкой: эта страница открыта до выкатки. Прочитать его она
     * сможет, а записать — уже без новых полей, то есть вырезав их (п. 120).
     */
    if (Number(row.data.saveVersion) > clientVersion) return failed('CLIENT_OUTDATED');

    /*
     * Открываем последнее по времени сохранение слота, а ПИШЕМ всегда в рабочую строку: у старых
     * партий последним бывает ручное сохранение, и автосейв поверх него стёр бы контрольную
     * точку. `working` не прислан — сервер старше клиента, у него строка одна на всё.
     */
    const reported = readWorking(body.working);
    const working: WorkingInfo | null =
      reported === undefined
        ? { saveId: Number(row.id), revision: Number(row.revision), writerId: null }
        : reported;

    const snapshot = readSnapshot(userId, slotId);
    const useSnapshot = snapshotContinues(snapshot, {
      userId,
      slotId,
      working,
      writtenAt: Number(row.data.writtenAt) || 0,
    });
    return {
      kind: 'save',
      slotId,
      saveId: working?.saveId ?? null,
      revision: working?.revision ?? null,
      vaultSeq: useSnapshot ? (snapshot!.vaultSeq ?? null) : (working?.vaultSeq ?? asVaultSeq(body.vaultSeq)),
      vaultOp: useSnapshot ? snapshot!.vaultOp : undefined,
      fileRun: working ? working.fileRun : asFileRun(row.fileRun),
      data: useSnapshot ? snapshot!.data : row.data,
      fromSnapshot: useSnapshot,
      away: awayOnLoad({
        idleMs: typeof body.idleMs === 'number' ? body.idleMs : null,
        row: readSaveMarks(row.data),
        snapshot: useSnapshot ? readSaveMarks(snapshot!.data) : null,
        now: Date.now(),
      }),
    };
  }
}

/** Повтор не поможет: нужен игрок. Остальное (обрыв, 5xx, перезапуск при выкатке) пройдёт само. */
const NEEDS_PLAYER = new Set(['CLIENT_OUTDATED', 'SAVE_BROKEN', 'SLOT_CHANGED', 'SLOT_NOT_FOUND', 'ACCOUNT_BANNED', 'NOT_AUTHENTICATED']);
export const isTemporaryLoadError = (error: string): boolean => !NEEDS_PLAYER.has(error);

/** Причина для экрана «база не открылась». */
export function loadProblemText(error: string): string {
  switch (error) {
    case 'NETWORK':
      return 'Нет связи с сервером. База цела: она хранится там.';
    case 'TIMEOUT':
      return 'Сервер не ответил вовремя. База цела: она хранится там.';
    case 'CLIENT_OUTDATED':
      return 'Игра обновилась, а эта страница открыта в старой версии. Обновите страницу.';
    case 'SAVE_BROKEN':
      return 'Сохранение не удалось прочитать. Оно не изменено: попробуйте ещё раз или откройте прежнюю версию в «Сохранениях».';
    case 'SLOT_CHANGED':
    case 'SLOT_NOT_FOUND':
      return 'Эту игру удалили или закрыли в другом месте.';
    case 'NO_SAVES_FOR_SLOT':
      return 'У этой игры ещё нет сохранений.';
    case 'NOT_AUTHENTICATED':
      return 'Вход устарел. Войдите снова.';
    default:
      return 'Сервер не отдал сохранение. База цела: ничего не перезаписано.';
  }
}
