/**
 * Ссылка на сброс пароля: `https://игра/#reset=<токен>` (bigplan 55).
 *
 * Токен во фрагменте, а не в пути: фрагмент не уходит на сервер, значит не оседает в
 * access-логе nginx и в Referer. Собирает ссылку сервер (`resetPathFor` в
 * `server/account-security.js`), разбирает — эта функция.
 */

/** Токен из `location.hash` или null. Пустой и явно обрезанный токен — не токен. */
export function parseResetToken(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(raw);
  const token = params.get('reset')?.trim() ?? '';
  return /^[A-Za-z0-9_-]{20,200}$/.test(token) ? token : null;
}
