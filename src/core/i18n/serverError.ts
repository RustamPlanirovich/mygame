/**
 * Отказ сервера → текст для игрока (bigplan 73).
 *
 * Сервер отвечает кодом (`RATE_LIMITED`) и, не всегда, пояснением. Каждый экран разбирал это сам, и где-нибудь код
 * попадал игроку как есть: «Ошибка: RATE_LIMITED» в чате, `SLOT_NOT_FOUND` в «Моих играх», `TypeError: Failed to fetch`
 * в займах. Здесь одно правило на всех: код и служебная строка на экран не выходят никогда.
 */

export interface ServerRefusal {
  error?: string;
  message?: string;
}

/** Что одинаково в любом разделе. Свои коды раздел передаёт в `own`. */
const COMMON: Record<string, string> = {
  RATE_LIMITED: 'Слишком много запросов подряд. Подождите минуту.',
  NOT_AUTHENTICATED: 'Вход устарел. Войдите снова.',
  INVALID_TOKEN: 'Вход устарел. Войдите снова.',
  ACCOUNT_BANNED: 'Аккаунт заблокирован.',
  INTERNAL_ERROR: 'На сервере сбой. Попробуйте через минуту.',
  REQUEST_TIMEOUT: 'Сервер не ответил вовремя. Попробуйте ещё раз.',
  NETWORK: 'Нет связи с сервером.',
};

/** Текст для игрока у нас всегда по-русски; код, исключение и ответ прокси — нет. */
const isForPlayer = (text: unknown): text is string => typeof text === 'string' && /[а-яё]/i.test(text);

/**
 * @param fallback что не получилось: «Не удалось взять заём» — для кода, которого мы не знаем
 * @param own тексты раздела: они точнее общих и пояснения сервера
 */
export function serverErrorText(
  refusal: ServerRefusal | string | null | undefined,
  fallback: string,
  own: Record<string, string> = {},
): string {
  const { error, message } = typeof refusal === 'string' ? { error: refusal, message: undefined } : refusal ?? {};
  if (error && Object.hasOwn(own, error)) return own[error];
  // Сервер знает больше кода: через сколько секунд повторить, сколько не хватает.
  if (isForPlayer(message)) return message;
  if (error && Object.hasOwn(COMMON, error)) return COMMON[error];
  // Часть ручек (займы) кладёт готовый текст прямо в error.
  return isForPlayer(error) ? error : fallback;
}

/** Игры (слоты): «Мои игры» и «Карта дня» заводят и открывают их одними и теми же запросами. */
export const SLOT_ERROR_TEXT: Record<string, string> = {
  SLOT_NAME_EXISTS: 'Игра с таким названием уже есть.',
  SLOT_NOT_FOUND: 'Этой игры больше нет: её удалили в другой вкладке.',
  NAME_REQUIRED: 'Введите название игры.',
  INVALID_NAME: 'Такое название не подходит.',
};
