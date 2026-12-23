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
import { agoText, parseSaveFile, saveProblemText } from './savePolicy';
import { adoptWorkingRow, closeSaveSession, getSaveSession, markSaveLoaded, noteWorkingRow, patchSaveSession } from './saveRevision';
import { dropSnapshot, getWorkingSave } from './saveTransport';
import { verifyWorkingSave } from './saveWriter';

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
 * Копия остаётся нетронутой: её содержимое сразу уходит в рабочую строку (без этого F5 до
 * автосейва возвращал прежнюю базу), а прежняя партия — в историю на сервере.
 */
export async function openSaveCopy(saveId: number): Promise<{ ok: boolean; error?: string }> {
  // Операция сейфа без ответа относится к прежней партии: её исход надо узнать, пока она открыта.
  if (getSaveSession().vaultOp) {
    await useGameStore.getState().saveGame();
    if (getSaveSession().vaultOp) return { ok: false, error: 'VAULT_OP_PENDING' };
  }
  const { takeover } = getSaveSession();
  // До загрузки, а не после: автосейв, успевший между ними, записал бы копию, не сложив прежнюю
  // партию в историю.
  patchSaveSession({ takeover: true });
  const result = await useGameStore.getState().loadGameFromSave(saveId);
  if (!result.ok) {
    patchSaveSession({ takeover });
    return result;
  }
  const { loaded, slotId } = getSaveSession();
  if (!loaded) {
    // Открывают копию с экрана «база не открылась»: слот известен, значит теперь есть что писать.
    // Версию рабочей строки вкладка не знает — та самая, которая не прочиталась.
    if (slotId === null) return { ok: false, error: 'NOT_LOADED' };
    const working = await getWorkingSave(slotId);
    noteWorkingRow({ slotId, saveId: working?.saveId, revision: working?.revision, vaultSeq: working?.vaultSeq });
    markSaveLoaded();
  }
  const saved = await useGameStore.getState().saveGame('replace');
  if (!saved.ok) console.warn('[save] копия открыта, но рабочая запись отложена:', saved.error);
  return { ok: true };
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
  return getSaveSession().loaded ? JSON.stringify(buildSavePayload()) : null;
}

/** Положить сохранение из файла отдельной копией. Открывать её или нет, игрок решает после. */
export async function importSaveText(text: string): Promise<{ ok: true; saveId: number; name: string } | { ok: false; error: string }> {
  const parsed = parseSaveFile(text, SAVE_VERSION);
  if (!parsed.ok) return parsed;
  const name = `Импорт ${new Date().toLocaleString('ru-RU')}`;
  const result = await writeSaveCopy({ name, data: parsed.data });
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
