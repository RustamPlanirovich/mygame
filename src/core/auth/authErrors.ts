import { serverErrorText } from '../i18n/serverError';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './passwordPolicy';
import { NAME_MAX_LENGTH, NAME_MIN_LENGTH, nextChangeLabel } from './playerName';

/**
 * Коды ошибок /api/auth/* → текст для игрока (bigplan 55).
 *
 * Раньше форма входа показывала неизвестный код как есть («RATE_LIMITED», «INTERNAL…»),
 * а на 429 и вовсе падала в «Ошибка подключения к серверу» — игрок решал, что сервер лежит.
 */
const AUTH_ERROR_TEXT: Record<string, string> = {
  EMAIL_AND_PASSWORD_REQUIRED: 'Введите e-mail и пароль',
  INVALID_EMAIL: 'Похоже, в адресе e-mail опечатка',
  USER_EXISTS: 'Аккаунт с таким e-mail уже есть. Войдите или восстановите пароль',
  INVALID_CREDENTIALS: 'Неверный e-mail или пароль',
  PASSWORD_REQUIRED: 'Введите пароль',
  PASSWORD_TOO_SHORT: `Пароль должен быть не короче ${PASSWORD_MIN_LENGTH} символов`,
  PASSWORD_TOO_LONG: `Пароль должен быть не длиннее ${PASSWORD_MAX_LENGTH} символов`,
  PASSWORD_SAME_AS_EMAIL: 'Пароль не должен совпадать с e-mail',
  PASSWORD_UNCHANGED: 'Новый пароль совпадает с текущим',
  PASSWORDS_DIFFER: 'Пароли не совпадают',
  CURRENT_PASSWORD_WRONG: 'Текущий пароль введён неверно',
  RESET_TOKEN_INVALID: 'Ссылка для сброса пароля недействительна. Запросите новую',
  RESET_TOKEN_EXPIRED: 'Срок действия ссылки истёк. Запросите новую',
  RESET_TOKEN_USED: 'Эта ссылка уже использована. Войдите с новым паролем или запросите ссылку ещё раз',
  RECOVERY_EMAIL_DISABLED: 'Этот сервер писем не отправляет. Что делать — в разделе «Забыли пароль?»',
  ACCOUNT_BANNED: 'Аккаунт заблокирован',
  RATE_LIMITED: 'Слишком много попыток. Подождите несколько минут',
  NETWORK: 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз',
  // «Имя в игре»: коды — из server/player-names.js. Каждый отвечает «что поправить», а не «неверно».
  NAME_REQUIRED: 'Введите имя',
  NAME_IS_EMAIL: 'Почту именем не ставьте: имя видят все игроки',
  NAME_BAD_CHARS: 'В имени можно буквы, цифры, пробел и дефис',
  NAME_TOO_SHORT: `Имя — не короче ${NAME_MIN_LENGTH} знаков`,
  NAME_TOO_LONG: `Имя — не длиннее ${NAME_MAX_LENGTH} знаков`,
  NAME_NO_LETTERS: 'Добавьте в имя хотя бы две буквы',
  NAME_RESERVED: 'Это имя похоже на имя станции или администрации. Выберите другое',
  NAME_REFUSED: 'Это имя убрал модератор. Выберите другое',
  NAME_TAKEN: 'Такое имя уже есть. Выберите другое',
  NAME_TOO_SOON: 'Имя вы уже меняли недавно',
};

export interface AuthErrorPayload {
  error?: string;
  message?: string;
  reason?: string | null;
  permanent?: boolean;
  until?: string | null;
  /** Когда имя можно будет сменить снова (NAME_TOO_SOON). */
  nextChangeAt?: number | null;
}

/** Текст ошибки для игрока. Неизвестный код не показывается сырым. */
export function authErrorMessage(payload: AuthErrorPayload | string | null | undefined): string {
  const data: AuthErrorPayload = typeof payload === 'string' ? { error: payload } : payload ?? {};
  const code = data.error ?? '';

  if (code === 'ACCOUNT_BANNED') {
    const parts = [AUTH_ERROR_TEXT.ACCOUNT_BANNED];
    if (data.reason) parts.push(`причина: ${data.reason}`);
    if (data.permanent) parts.push('навсегда');
    else if (data.until) parts.push(`до ${new Date(data.until).toLocaleString('ru-RU')}`);
    return parts.join(', ');
  }
  if (code === 'NAME_TOO_SOON' && data.nextChangeAt) {
    return `${AUTH_ERROR_TEXT.NAME_TOO_SOON}. Снова можно ${nextChangeLabel(data.nextChangeAt)}`;
  }
  // Лимитер сам пишет, через сколько секунд повторить — это точнее общей фразы.
  if (code === 'RATE_LIMITED' && data.message) return data.message;

  return serverErrorText(data, 'Не получилось. Попробуйте ещё раз чуть позже', AUTH_ERROR_TEXT);
}
