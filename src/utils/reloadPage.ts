/**
 * Обновление страницы с сохранением (аудит 12.2026, п. 8).
 *
 * Когда файла раздела на сервере больше нет, помогает только обновление страницы. Просто
 * `location.reload()` выбросил бы всё, что игрок сделал с последнего автосохранения (до
 * 30 секунд), поэтому сначала пишем сейв и только потом обновляемся.
 *
 * Запись подключает App, а не импорт стора отсюда: границу ошибок тянут и примитивы интерфейса, и
 * через неё весь `gameStore` попал бы в каждый файл, которому нужна кнопка.
 */

type SaveResult = { ok: boolean; error?: string } | undefined;

/** Сколько ждём запись: на плохой связи игрок не должен смотреть на кнопку бесконечно. */
export const RELOAD_SAVE_TIMEOUT_MS = 8000;
/** Пауза, пока заканчивается уже идущее автосохранение. */
const IN_FLIGHT_PAUSE_MS = 400;

let saveBeforeReload: (() => Promise<SaveResult>) | null = null;

export function setReloadSave(save: () => Promise<SaveResult>): void {
  saveBeforeReload = save;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Записать игру и сказать, вышло ли. `false` — и отказ сервера, и обрыв, и слишком долго: обещать
 * «сохранено» можно только по прямому ответу `ok`.
 */
export async function trySave(
  save: () => Promise<SaveResult>,
  timeoutMs = RELOAD_SAVE_TIMEOUT_MS,
  sleep: (ms: number) => Promise<void> = wait,
): Promise<boolean> {
  let expired = false;
  const attempt = async (): Promise<boolean> => {
    while (!expired) {
      const result = await save().catch(() => undefined);
      if (result?.ok) return true;
      // Автосохранение уже идёт — оно могло начаться до последних действий, поэтому пишем ещё раз.
      if (result?.error !== 'SAVE_IN_FLIGHT') return false;
      await sleep(IN_FLIGHT_PAUSE_MS);
    }
    return false;
  };
  const deadline = wait(timeoutMs).then(() => {
    expired = true;
    return false;
  });
  return Promise.race([attempt(), deadline]);
}

/** Сохранить и обновить страницу. Вернёт `false`, если сохранить не вышло: тогда страница на месте. */
export async function saveAndReload(): Promise<boolean> {
  if (saveBeforeReload && !(await trySave(saveBeforeReload))) return false;
  window.location.reload();
  return true;
}
