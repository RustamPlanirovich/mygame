/**
 * ДЕЙСТВИЯ НАД ПАРТИЕЙ, которым мало одной записи: уйти в другую игру, открыть копию, решить спор
 * двух вкладок, вернуться из фона (аудит 12.2026, «Единый порядок записи», шаги 4–8).
 *
 * Порядок у всех один: дождаться записи → закрыть сессию → только потом переход. В обратном порядке
 * автосейв успевал записать прежнюю базу уже в новую игру.
 */
import { deleteGameSlot, getCurrentServerSlotId, switchGameSlot } from '../utils/settingsApi';
import { awayClock, canSettle, noteGap, settleGap } from './awayClock';
import { SAVE_VERSION } from './gameSave';
import { buildSavePayload, useGameStore, writeSaveCopy } from './gameStore';
import { useMarketStore } from './marketStore';
import { clockText, fileCopyName, tabCopyName, versionCopyName } from '../core/i18n/saveTexts';
import { agoText, knowsVault, parseSaveFile, saveProblemText, vaultSeqOfFile, type SaveResult } from './savePolicy';
import { adoptWorkingRow, closeSaveSession, getSaveSession, isPartyOnScreen, patchSaveSession } from './saveRevision';
import { dropSnapshot, getWorkingSave, restoreSaveVersion, type SaveVersion } from './saveTransport';
import { verifyWorkingSave } from './saveWriter';
import { vaultRollbackText, vaultShortText } from './vaultBridge';

type Confirm = (options: {
  title: string;
  message: string;
  type?: 'warning';
  confirmText: string;
  cancelText?: string;
}) => Promise<boolean>;

type KeptCopy = { ok: true; saveId: number; name: string; save: any } | { ok: false; error: string };

/** Копия под этим именем, а если оно занято — с номером: спасённая партия не должна пропасть из-за названия. */
async function writeNamedCopy(name: string, copy: Omit<Parameters<typeof writeSaveCopy>[0], 'name'> = {}): Promise<KeptCopy> {
  for (let n = 1; ; n++) {
    const tried = n === 1 ? name : `${name} (${n})`;
    const result = await writeSaveCopy({ ...copy, name: tried });
    if (result.ok) return { ok: true, saveId: Number(result.save?.id), name: tried, save: result.save };
    if (result.error !== 'SAVE_NAME_EXISTS' || n === 9) return { ok: false, error: result.error ?? 'NETWORK' };
  }
}

/**
 * Партия этой вкладки — отдельной копией. Нужна, когда рабочую строку ведёт другая вкладка: записаться в неё нельзя, а
 * сделанное здесь терялось без единого слова (bigplan 77).
 */
export const keepPartyAsCopy = (): Promise<KeptCopy> => writeNamedCopy(tabCopyName(Date.now()));

/** С какого времени сделанное здесь не записано. Пустая строка — эта вкладка ещё ничего не записывала. */
export const unsavedSinceText = (now: number): string => {
  const { lastSavedAt } = getSaveSession();
  return lastSavedAt === null ? '' : ` с ${clockText(lastSavedAt, now)}`;
};

/**
 * Записать партию перед уходом из неё. false — игрок решил остаться.
 *
 * Создание игры и старт карты дня раньше уходили без записи и без предупреждения, а переключение
 * предупреждало о потере, но тоже не сохраняло (п. 22).
 */
export async function keepProgressBeforeLeaving(confirm: Confirm): Promise<boolean> {
  const { loaded, lastSavedAt } = getSaveSession();
  // База не открылась — в памяти стартовая заглушка, терять нечего.
  if (!loaded) return true;
  const result = await useGameStore.getState().saveGame('leave');
  if (result.ok) return true;
  if (getSaveSession().halt) {
    // Запись держит другая вкладка: «сохранить и уйти» невозможно, зато можно отложить (bigplan 77).
    const agreed = await confirm({
      title: 'Партия открыта в другом месте',
      message:
        `Сделанное в этой вкладке${unsavedSinceText(Date.now())} не записано: партию ведёт другая вкладка или устройство.\n\n` +
        'Отложите его копией: она останется в «Сохранениях» → «Мои копии».',
      type: 'warning',
      confirmText: 'Отложить копией и уйти',
      cancelText: 'Остаться',
    });
    if (!agreed) return false;
    const copy = await keepPartyAsCopy();
    if (copy.ok) return true;
    result.error = copy.error;
  }
  const last = lastSavedAt === null ? '' : `\nПоследняя запись: ${agoText(Date.now() - lastSavedAt)}.`;
  return confirm({
    title: 'Партия не сохранена',
    message: `${saveProblemText(result.error)}${last}\n\nЕсли уйти сейчас, сделанное с тех пор может пропасть.`,
    type: 'warning',
    confirmText: 'Уйти без сохранения',
    cancelText: 'Остаться',
  });
}

/** Перейти в другую игру: партия этой вкладки уже записана, дальше её заменит перезагрузка страницы. */
export function leaveForAnotherGame(): void {
  closeSaveSession();
  window.location.reload();
}

/** Удалить игру. Если это партия этой вкладки — страница откроет ту, на которую переключил сервер. */
export async function deleteGame(slotId: number): Promise<{ ok: boolean; error?: string }> {
  const { slotId: mine, userId, loading } = getSaveSession();
  const isMine = mine === slotId;
  // Пока запрос идёт, писать в удаляемую игру нельзя: отказ «слота нет» выглядел бы поломкой.
  if (isMine) patchSaveSession({ loading: true });
  const result = await deleteGameSlot(slotId);
  if (!result.ok) {
    if (isMine) patchSaveSession({ loading });
    return result;
  }
  dropSnapshot(userId, slotId);
  if (isMine) leaveForAnotherGame();
  return result;
}

/** `partyKeptAs` — нынешняя партия не записалась и отложена этой копией; `keptAs` — копией осталась сама версия. */
type OpenResult =
  | { ok: true; partyKeptAs?: string }
  | { ok: false; error: string; message?: string; keptAs?: string };

/**
 * Открыть сохранённую копию и сделать её текущей партией.
 *
 * Копия остаётся нетронутой: сервер переносит её содержимое в рабочую строку, а прежнюю партию — в
 * историю. Вместе с ней к моменту копии возвращается сейф биржи: если он при этом меняется, сначала
 * спрашиваем игрока (аудит 12.2026, п. 205).
 *
 * @returns message — что сказать игроку, если кода ошибки мало; CANCELLED — он передумал.
 */
export async function openSaveCopy(
  saveId: number,
  confirm: Confirm,
  /** Подпись версии, в которую уйдёт нынешняя партия. Без неё сервер назовёт имя копии. */
  detail?: string,
): Promise<OpenResult> {
  const { loadGameFromSave, saveGame } = useGameStore.getState();
  const { loaded } = getSaveSession();
  // Кнопки у этой строки нет, но список копий мог устареть: открытие вернуло бы то же, что на экране (bigplan 73).
  if (isPartyOnScreen(getSaveSession(), saveId)) return { ok: false, error: 'SAVE_ON_SCREEN' };
  // В историю уйдёт записанное, поэтому дописываем последние секунды. Заодно выясняется исход операции
  // сейфа без ответа: она относится к прежней партии, и узнать его надо, пока та открыта.
  const written = loaded ? await saveGame('leave') : null;
  if (getSaveSession().vaultOp) return { ok: false, error: 'VAULT_OP_PENDING' };
  /*
   * Партия не записалась — чаще всего её строку держит другая вкладка. «Нынешняя останется» было бы обещанием впустую: в
   * историю ушла бы запись той вкладки, а сделанное здесь пропало бы (bigplan 77). Кладём копией, не вышло — спрашиваем.
   */
  let kept: Extract<KeptCopy, { ok: true }> | null = null;
  if (written && !written.ok) {
    const copy = await keepPartyAsCopy();
    if (copy.ok) kept = copy;
    else if (copy.error === 'NETWORK' || copy.error === 'TIMEOUT') return { ok: false, error: copy.error };
    else {
      const agreed = await confirm({
        title: 'Нынешняя партия не записана',
        message: `${saveProblemText(copy.error)}\n\nЕсли открыть другую сейчас, сделанное здесь${unsavedSinceText(Date.now())} пропадёт.`,
        type: 'warning',
        confirmText: 'Открыть всё равно',
        cancelText: 'Остаться',
      });
      if (!agreed) return { ok: false, error: 'CANCELLED' };
    }
  }

  let result = await loadGameFromSave(saveId, undefined, detail);
  const hasChanges = !result.ok && result.error === 'VAULT_ROLLBACK_CONFIRM' && !!result.changes;
  if (!result.ok && hasChanges) {
    const changes = result.changes!;
    const agreed = await confirm({
      title: 'Сейф биржи тоже вернётся назад',
      message: vaultRollbackText(changes),
      type: 'warning',
      confirmText: 'Открыть',
      cancelText: 'Отмена',
    });
    if (!agreed) {
      // Остались при своей партии — и спасать её больше незачем.
      if (kept) await useGameStore.getState().deleteSave(kept.saveId);
      return { ok: false, error: 'CANCELLED' };
    }
    result = await loadGameFromSave(saveId, changes, detail);
  }
  if (result.ok) {
    if (hasChanges) void useMarketStore.getState().fetchVault();
    return { ok: true, ...(kept ? { partyKeptAs: kept.name } : {}) };
  }
  const { error, changes } = result;
  return { ok: false, error, ...(error === 'VAULT_ROLLBACK_SHORT' && changes ? { message: vaultShortText(changes) } : {}) };
}

/**
 * Открыть прежнюю версию партии. Сервер умеет только «версию — в копию» и «копию — в партию»; оба шага здесь, а
 * копия между ними — служебная: открылась — её убираем, иначе каждый возврат назад оставлял бы в «Моих копиях» по
 * строке, которой игрок не создавал. Не открылась — остаётся, и её имя возвращаем: доставать версию второй раз незачем.
 * Передумал сам игрок — тоже убираем: он ничего не просил оставить (bigplan 77).
 */
export async function openSaveVersion(version: Pick<SaveVersion, 'id' | 'savedAt'>, confirm: Confirm): Promise<OpenResult> {
  const name = versionCopyName(version.savedAt);
  const copy = await restoreSaveVersion(version.id, name);
  if (!copy.ok) return copy;
  const result = await openSaveCopy(copy.saveId, confirm, name.replace('Версия', 'версии'));
  if (!result.ok && result.error !== 'CANCELLED') return { ...result, keptAs: copy.name };
  // Партию на экране не удаляем ни при каком ответе сервера.
  if (!isPartyOnScreen(getSaveSession(), copy.saveId)) await useGameStore.getState().deleteSave(copy.saveId);
  return result;
}

let restarting = false;
/** Дольше ждать незачем: записи нет — сервер отложит ту, что прошла полминуты назад. */
const RESTART_WAIT_MS = 4000;

/**
 * Престиж, вознесение, песочница: станция стирается целиком, а последней версией «назад» была часовой давности (bigplan 77).
 * Теперь она записывается перед самым сбросом, а новый забег — сразу после: по смене забега сервер откладывает прежнюю
 * запись в «Вернуться назад» сам (save-history.js, restartReason).
 */
export async function restartRun(restart: () => void): Promise<void> {
  // Пока пишется, кнопка ещё на экране: второе нажатие стоило бы второго сброса.
  if (restarting) return;
  restarting = true;
  try {
    const { saveGame } = useGameStore.getState();
    // Сбой записи — не повод не нажаться кнопке: сервер отложит прошлую запись, ей полминуты.
    await Promise.race([saveGame('leave').catch(() => undefined), new Promise((resolve) => setTimeout(resolve, RESTART_WAIT_MS))]);
    restart();
    void useGameStore.getState().saveGame();
  } finally {
    restarting = false;
  }
}

/**
 * Перечитать, что лежит «там», пока вопрос на экране. За это время та вкладка могла записаться ещё раз и провести операцию
 * с сейфом: тогда «Играть здесь» обещать уже нельзя (bigplan 77). Нет связи — остаётся прежнее.
 */
export async function refreshHalt(): Promise<void> {
  const { halt, slotId } = getSaveSession();
  if (halt?.kind !== 'foreign' || slotId === null) return;
  const there = await getWorkingSave(slotId);
  const now = getSaveSession();
  if (!there || now.halt?.kind !== 'foreign' || now.slotId !== slotId) return;
  const mustLoad = !knowsVault(now.vaultSeq, there.vaultSeq ?? null);
  const { saveId, revision, updatedAt = null } = there;
  if (saveId === now.halt.saveId && revision === now.halt.revision && mustLoad === !!now.halt.mustLoad) return;
  patchSaveSession({ halt: { kind: 'foreign', saveId, revision, updatedAt, mustLoad } });
}

/**
 * Игрок попросил сохранить: облако в шапке или F5. Раньше на экране не менялось ничего, и шли проверять в «Сохранения»
 * (bigplan 77). О неудаче говорит сам индикатор.
 */
export async function saveByRequest(): Promise<SaveResult> {
  const result = await useGameStore.getState().saveGame();
  if (result.ok) patchSaveSession({ answeredAt: Date.now() });
  return result;
}

/** «Играть здесь»: пишем поверх чужой версии, сервер складывает её в историю. */
export async function playHere(): Promise<void> {
  // Пока игрок думал, та вкладка могла записаться ещё раз: по версии из вопроса запись снова
  // получила бы отказ, и ответ «Играть здесь» приводил бы к тому же вопросу.
  await refreshHalt();
  const { halt } = getSaveSession();
  // Там провели операцию с сейфом: вопрос покажется снова, уже без этого ответа.
  if (halt?.kind !== 'foreign' || halt.mustLoad) return;
  adoptWorkingRow(halt.saveId, halt.revision);
  patchSaveSession({ halt: null, takeover: true });
  await useGameStore.getState().saveGame();
}

/**
 * «Открыть ту»: перезагрузка страницы, а не loadGame на месте, — вместе с базой меняются финансы,
 * биржа и планы, а после выкатки заодно приезжает и новая сборка.
 *
 * `keep` — здесь после последней записи что-то делали: партия этой вкладки сначала ложится копией. Не легла — ничего не
 * закрываем, возвращаем причину.
 */
export async function loadOtherVersion({ keep }: { keep: boolean }): Promise<{ ok: true } | { ok: false; error: string }> {
  if (keep) {
    const copy = await keepPartyAsCopy();
    if (!copy.ok) return copy;
  }
  const { userId, slotId } = getSaveSession();
  dropSnapshot(userId, slotId);
  closeSaveSession();
  // Аккаунт мог тем временем открыть другую игру — а спор был про эту.
  if (slotId !== null && (await getCurrentServerSlotId()) !== slotId) await switchGameSlot(slotId);
  window.location.reload();
  return { ok: true };
}

/**
 * Вкладка не считалась `gapMs` по своим часам: вернулась из фона, проснулась вместе с ноутбуком — или часы перевели.
 * База замирает до ответа сервера: сколько прошло на самом деле, знает он (awayClock.ts).
 */
export function resumeAfterAway(gapMs: number): Promise<void> {
  if (gapMs !== 0) {
    noteGap(awayClock, gapMs);
    useGameStore.getState().freezeTimers(gapMs);
  }
  return settleAway();
}

let settling: Promise<void> | null = null;

/**
 * Рассчитаться за отсутствие. Сначала сверка версии, потом доход: если партию продолжили на телефоне, время уже
 * оплачено там (п. 13). Связи нет — долг ждёт: позовут ещё раз игровой цикл и автосейв.
 */
export function settleAway(): Promise<void> {
  settling ??= settleOnce().finally(() => {
    settling = null;
  });
  return settling;
}

async function settleOnce(): Promise<void> {
  const store = useGameStore.getState();
  if (awayClock.owedMs !== 0) {
    if (!(await verifyWorkingSave())) return;
    if (!canSettle(awayClock)) return;
    const awayMs = settleGap(awayClock);
    if (awayMs > 0) store.passAway(awayMs);
  }
  // Выдача могла прийти, пока вкладка была скрыта: там она ждала возвращения.
  void store.drainPendingGrants();
}

// ============================================================================
// Файл и ручные копии (настройки, раздел «Сохранения»; п. 23)
//
// Эти кнопки читали и чистили ключ `gameState` в localStorage, куда игра давно ничего не пишет:
// импорт и удаление сообщали об успехе и не делали ничего.
// ============================================================================

/** Текущая партия одним JSON. null — база ещё не загружена. */
export function exportSaveText(): string | null {
  const { loaded, slotId, vaultSeq, fileRun } = getSaveSession();
  if (!loaded) return null;
  // Файл открывают и через месяц: по отметке сервер узнает, что внесли в сейф биржи с тех пор (п. 205).
  const vaultMark = slotId !== null && vaultSeq !== null ? { slotId, seq: vaultSeq, ...(fileRun ? { fileRun } : {}) } : undefined;
  return JSON.stringify({ ...buildSavePayload(), vaultMark });
}

/**
 * Положить сохранение из файла отдельной копией. Открывать её или нет, игрок решает после.
 *
 * `fromOther` — файл другой игры: сервер запретил партии вносить в сейф биржи до первого престижа (file-run.js).
 */
export async function importSaveText(
  text: string,
  /** Игра, в которую кладём, когда своего слота у вкладки ещё нет: база не открылась. */
  ofSlot: number | null = null,
): Promise<{ ok: true; saveId: number; name: string; fromOther: boolean } | { ok: false; error: string }> {
  const parsed = parseSaveFile(text, SAVE_VERSION);
  if (!parsed.ok) return parsed;
  const slotId = getSaveSession().slotId ?? ofSlot;
  const result = await writeNamedCopy(fileCopyName(Date.now()), {
    data: parsed.data,
    vaultSeq: vaultSeqOfFile(parsed.vault, slotId),
    fileMark: parsed.vault,
    ...(slotId !== null ? { slotId } : {}),
  });
  if (!result.ok) return result;
  // При входе открывается самое свежее сохранение слота. Обновляем рабочее, иначе после «Позже» и F5
  // вместо своей партии открылась бы импортированная.
  await useGameStore.getState().saveGame();
  return { ...result, fromOther: result.save?.fileRun != null };
}

/** Удалить ручные копии этой игры. Рабочую партию не трогает: для неё есть «Мои игры». */
export async function deleteManualCopies(): Promise<{ ok: boolean; deleted: number; error?: string }> {
  const { getSavesList, deleteSave } = useGameStore.getState();
  const list = await getSavesList();
  if (!list.ok || !list.saves) return { ok: false, deleted: 0, error: list.error ?? 'NETWORK' };
  let deleted = 0;
  for (const save of list.saves) {
    if (save.save_type !== 'manual') continue;
    const result = await deleteSave(save.id);
    if (!result.ok) return { ok: false, deleted, error: result.error ?? 'NETWORK' };
    deleted++;
  }
  return { ok: true, deleted };
}
