/**
 * Загрузка файлов разделов: повтор, распознавание отказа и сброс упавших.
 *
 * ЗАЧЕМ (аудит 12.2026, п. 8). Разделы и окна подгружаются отдельными файлами, и имя файла
 * содержит хеш сборки. После выкатки новой версии старых файлов на сервере уже нет: у игрока с
 * открытой вкладкой первый же клик по незагруженному разделу давал отказ загрузки, а границы
 * ошибок вокруг панелей не было — вместо игры на весь экран вставало «Сбой: Приложение».
 *
 * Здесь чистая часть, без React: её держат тесты. Компонент — components/ui/lazyWithRetry.tsx.
 */

/** Паузы перед повторами. Короткий обрыв связи переживаем сами, не показывая игроку ошибку. */
export const CHUNK_RETRY_DELAYS_MS: readonly number[] = [400, 1200];

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Загрузить с повторами; после последней неудачи отдаёт ПОСЛЕДНЮЮ ошибку. */
export async function loadWithRetry<T>(
  load: () => Promise<T>,
  delays: readonly number[] = CHUNK_RETRY_DELAYS_MS,
  sleep: (ms: number) => Promise<void> = wait,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load();
    } catch (error) {
      if (attempt >= delays.length) throw error;
      await sleep(delays[attempt]);
    }
  }
}

/** Ошибки, о которых сам Vite сообщил событием `vite:preloadError`. */
const preloadErrors = new WeakSet<object>();

/** Как о пропавшем файле модуля или стилей говорят Chrome, Firefox, Safari и сам Vite. */
const CHUNK_ERROR_TEXT =
  /dynamically imported module|importing a module script failed|unable to preload css|is not a valid javascript mime type/i;

export function markPreloadError(error: unknown): void {
  if (typeof error === 'object' && error !== null) preloadErrors.add(error);
}

/**
 * Это пропавший файл раздела, а не ошибка в самом разделе?
 *
 * Различать обязательно: в первом случае помогает только обновление страницы, во втором оно не
 * поможет, а совет «вышла новая версия» обманет игрока.
 */
export function isChunkLoadError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if (preloadErrors.has(error)) return true;
  return CHUNK_ERROR_TEXT.test(String((error as { message?: unknown }).message ?? ''));
}

/** Сбросы упавших загрузок: их зовёт «Попробовать снова» в границе ошибок. */
const failedChunks = new Set<() => void>();

export function registerFailedChunk(renew: () => void): void {
  failedChunks.add(renew);
}

/** Разрешить упавшим файлам загрузиться заново. Успешно загруженные не трогает. */
export function retryFailedChunks(): void {
  const pending = [...failedChunks];
  failedChunks.clear();
  for (const renew of pending) renew();
}

/*
 * `preventDefault` намеренно не зовём: тогда Vite проглотил бы ошибку, `import()` вернул бы
 * undefined, и вместо понятного «раздел не загрузился» упало бы чтение поля у undefined.
 */
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    markPreloadError((event as Event & { payload?: unknown }).payload);
  });
}
