/**
 * Правила для нового пароля на клиенте (bigplan 55). Источник истины — сервер
 * (`server/auth-policy.js`): здесь те же числа, чтобы форма подсказывала до отправки, а не
 * после круга до сервера. Расхождение ловит `auth.test.ts`.
 *
 * Отдельного параметра в «Редакторе игры» нет намеренно: границу держит сервер, и правка
 * только клиентской копии разрешила бы форме то, что сервер всё равно отвергнет.
 */

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 512;

export type PasswordProblem =
  | 'PASSWORD_REQUIRED'
  | 'PASSWORD_TOO_SHORT'
  | 'PASSWORD_TOO_LONG'
  | 'PASSWORD_SAME_AS_EMAIL';

/** Тот же порядок проверок, что у validateNewPassword на сервере. */
export function validateNewPassword(password: string, email?: string): PasswordProblem | null {
  if (password.length === 0) return 'PASSWORD_REQUIRED';
  if (password.length < PASSWORD_MIN_LENGTH) return 'PASSWORD_TOO_SHORT';
  if (password.length > PASSWORD_MAX_LENGTH) return 'PASSWORD_TOO_LONG';
  if (email && password.trim().toLowerCase() === email.trim().toLowerCase()) {
    return 'PASSWORD_SAME_AS_EMAIL';
  }
  return null;
}
