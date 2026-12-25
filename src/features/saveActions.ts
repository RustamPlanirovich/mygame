/**
 * ДЕЙСТВИЯ НАД ПАРТИЕЙ, которым мало одной записи: уйти в другую игру, открыть копию, решить спор
 * двух вкладок, вернуться из фона (аудит 12.2026, «Единый порядок записи», шаги 4–8).
 *
 * Порядок у всех один: дождаться записи → закрыть сессию → только потом переход. В обратном порядке
 * автосейв успевал записать прежнюю базу уже в новую игру.
 */
import { deleteGameSlot, getCurrentServerSlotId, switchGameSlot } from '../utils/settingsApi';
import { SAVE_VERSION } from './gameSave';
import { buildSavePayload, useGameStore, writeSaveCopy } from './gameStore';
import { useMarketStore } from './marketStore';
import { agoText, parseSaveFile, saveProblemText, vaultSeqOfFile } from './savePolicy';
import { adoptWorkingRow, closeSaveSession, getSaveSession, isPartyOnScreen, patchSaveSession } from './saveRevision';
import { dropSnapshot, getWorkingSave, restoreSaveVersion } from './saveTransport';
import { verifyWorkingSave } from './saveWriter';
import { vaultRollbackText, vaultShortText } from './vaultBridge';

type Confirm = (options: {
  title: string;
  message: string;
  type?: 'warning';
  confirmText?: string;
  cancelText?: string;
}) => Promise<boolean>;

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
): Promise<{ ok: true } | { ok: false; error: string; message?: string }> {
  const { loadGameFromSave, saveGame } = useGameStore.getState();
  const { loaded, halt } = getSaveSession();
  // Кнопки у этой строки нет, но список копий мог устареть: открытие вернуло бы то же, что на экране (bigplan 73).
  if (isPartyOnScreen(getSaveSession(), saveId)) return { ok: false, error: 'SAVE_ON_SCREEN' };
  // В историю уйдёт записанное, поэтому дописываем последние секунды. Заодно выясняется исход операции
  // сейфа без ответа: она относится к прежней партии, и узнать его надо, пока та открыта.
  if (loaded && !halt) await saveGame('leave');
  if (getSaveSession().vaultOp) return { ok: false, error: 'VAULT_OP_PENDING' };

  let result = await loadGameFromSave(saveId);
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
    if (!agreed) return { ok: false, error: 'CANCELLED' };
    result = await loadGameFromSave(saveId, changes);
  }
  if (result.ok) {
    if (hasChanges) void useMarketStore.getState().fetchVault();
    return { ok: true };
  }
  const { error, changes } = result;
  return { ok: false, error, ...(error === 'VAULT_ROLLBACK_SHORT' && changes ? { message: vaultShortText(changes) } : {}) };
}

/**
 * Открыть прежнюю версию партии. Сервер умеет только «версию — в копию» и «копию — в партию»; оба шага здесь, а
 * копия между ними — служебная: открылась — её убираем, иначе каждый возврат назад оставлял бы в «Моих копиях» по
 * строке, которой игрок не создавал. Не открылась — остаётся, и её имя возвращаем: доставать версию второй раз незачем.
 */
export async function openSaveVersion(
  historyId: number,
  confirm: Confirm,
): Promise<{ ok: true } | { ok: false; error: string; message?: string; keptAs?: string }> {
  const copy = await restoreSaveVersion(historyId);
  if (!copy.ok) return copy;
  const result = await openSaveCopy(copy.saveId, confirm);
  if (!result.ok) return { ...result, keptAs: copy.name };
  // Партию на экране не удаляем ни при каком ответе сервера.
  if (!isPartyOnScreen(getSaveSession(), copy.saveId)) await useGameStore.getState().deleteSave(copy.saveId);
  return { ok: true };
}

/**
 * Игрок попросил сохранить: облако в шапке или F5. Раньше на экране не менялось ничего, и шли проверять в «Сохранения»
 * (bigplan 77). О неудаче говорит сам индикатор.
 */
export async function saveByRequest(): Promise<void> {
  const result = await useGameStore.getState().saveGame();
  if (result.ok) patchSaveSession({ answeredAt: Date.now() });
}

/** «Играть здесь»: пишем поверх чужой версии, сервер складывает её в историю. */
export async function playHere(): Promise<void> {
  const { halt, slotId } = getSaveSession();
  if (halt?.kind !== 'foreign' || slotId === null) return;
  // Пока игрок думал, та вкладка могла записаться ещё раз: по версии из вопроса запись снова
  // получила бы отказ, и ответ «Играть здесь» приводил бы к тому же вопросу.
  const now = await getWorkingSave(slotId);
  adoptWorkingRow(now?.saveId ?? halt.saveId, now?.revision ?? halt.revision);
  patchSaveSession({ halt: null, takeover: true });
  await useGameStore.getState().saveGame();
}

/**
 * «Загрузить ту»: перезагрузка страницы, а не loadGame на месте, — вместе с базой меняются финансы,
 * биржа и планы, а после выкатки заодно приезжает и новая сборка.
 */
export async function loadOtherVersion(): Promise<void> {
  const { userId, slotId } = getSaveSession();
  dropSnapshot(userId, slotId);
  closeSaveSession();
  // Аккаунт мог тем временем открыть другую игру — а спор был про эту.
  if (slotId !== null && (await getCurrentServerSlotId()) !== slotId) await switchGameSlot(slotId);
  window.location.reload();
}

/**
 * Вкладка не считалась `awayMs`: вернулась из фона или проснулась вместе с ноутбуком.
 *
 * Сначала сверка версии, потом доход: если партию продолжили на телефоне, офлайн уже оплачен там,
 * и начислять его здесь — платить дважды за одно отсутствие (п. 13).
 */
export async function resumeAfterAway(awayMs: number): Promise<void> {
  const store = useGameStore.getState();
  // Начислять нечего, но выдача могла прийти, пока вкладка была скрыта: там она ждала возвращения.
  if (!(awayMs > 0)) return void store.drainPendingGrants();
  if (!(await verifyWorkingSave())) return;
  // Второе отсутствие под непринятым отчётом: первый забираем за игрока, как это делает крестик.
  if (useGameStore.getState().offlineMining) store.claimOfflineMining();
  // Отсчёт от «сейчас», а не от момента возврата: пока шла сверка, база уже считалась тиком.
  store.creditOfflineMining(Date.now() - awayMs);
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
  const { loaded, slotId, vaultSeq } = getSaveSession();
  if (!loaded) return null;
  // Файл открывают и через месяц: по отметке сервер узнает, что внесли в сейф биржи с тех пор (п. 205).
  const vaultMark = slotId !== null && vaultSeq !== null ? { slotId, seq: vaultSeq } : undefined;
  return JSON.stringify({ ...buildSavePayload(), vaultMark });
}

/** Положить сохранение из файла отдельной копией. Открывать её или нет, игрок решает после. */
export async function importSaveText(text: string): Promise<{ ok: true; saveId: number; name: string } | { ok: false; error: string }> {
  const parsed = parseSaveFile(text, SAVE_VERSION);
  if (!parsed.ok) return parsed;
  const name = `Импорт ${new Date().toLocaleString('ru-RU')}`;
  const result = await writeSaveCopy({ name, data: parsed.data, vaultSeq: vaultSeqOfFile(parsed.vault, getSaveSession().slotId) });
  if (!result.ok) return { ok: false, error: result.error ?? 'NETWORK' };
  // При входе открывается самое свежее сохранение слота. Обновляем рабочее, иначе после «Позже» и F5
  // вместо своей партии открылась бы импортированная.
  await useGameStore.getState().saveGame();
  return { ok: true, saveId: Number(result.save?.id), name };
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
