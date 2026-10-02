// Типы для auth-policy.js: его импортирует клиентский тест src/core/auth/auth.test.ts,
// чтобы сверить правила пароля клиента и сервера.
export const PASSWORD_MIN_LENGTH: number;
export const PASSWORD_MAX_LENGTH: number;
export const EMAIL_MAX_LENGTH: number;
export function normalizeEmail(raw: unknown): string;
export function isPlausibleEmail(email: unknown): boolean;
export function validateNewPassword(
  password: unknown,
  context?: { email?: string },
): null | 'PASSWORD_REQUIRED' | 'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_LONG' | 'PASSWORD_SAME_AS_EMAIL';
export function maskEmail(email: unknown): string;
