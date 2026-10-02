/**
 * Правила для e-mail и нового пароля (bigplan 55). Чистые функции без БД — их проверяет
 * auth-policy.test.js, а клиент держит те же числа в src/core/auth/passwordPolicy.ts
 * (совпадение сторожит тест там же).
 *
 * ПОЧЕМУ E-MAIL НОРМАЛИЗУЕТСЯ. До bigplan 55 адрес сравнивался как есть (`WHERE email = $1`):
 * игрок, зарегистрированный как «Ivan@mail.ru» (мобильная клавиатура сама ставит заглавную),
 * при входе с «ivan@mail.ru» получал «неверный email или пароль» — и кнопки «забыли пароль»
 * не было. В базе к этому моменту набралось три адреса с заглавными и одна пара аккаунтов,
 * отличающихся только регистром. Новые адреса пишутся в нижнем регистре, поиск идёт по
 * LOWER(email), старые строки не переписываются (у пары-дубля упёрлись бы в UNIQUE).
 */

/** Минимум для нового пароля. Старые пароли короче продолжают работать — правило только для новых. */
export const PASSWORD_MIN_LENGTH = 8;
/** Верхняя граница — защита scrypt от мегабайтного «пароля», а не требование к игроку. */
export const PASSWORD_MAX_LENGTH = 512;
/** RFC 5321: адрес длиннее 254 символов не доставить. */
export const EMAIL_MAX_LENGTH = 254;

/** Обрезка пробелов (автозаполнение их добавляет) и нижний регистр. Не строка — пустая строка. */
export function normalizeEmail(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

/**
 * Достаточно похоже на адрес, чтобы на него можно было отправить письмо. Строгая проверка по
 * RFC здесь не нужна: настоящая проверка — дошло ли письмо со ссылкой.
 */
export function isPlausibleEmail(email) {
  return (
    typeof email === 'string' &&
    email.length <= EMAIL_MAX_LENGTH &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

/**
 * Код ошибки для нового пароля или null, если пароль годится.
 * @param {unknown} password
 * @param {{ email?: string }} [context] e-mail владельца — пароль, равный адресу, подбирается первым
 * @returns {null | 'PASSWORD_REQUIRED' | 'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_LONG' | 'PASSWORD_SAME_AS_EMAIL'}
 */
export function validateNewPassword(password, context = {}) {
  if (typeof password !== 'string' || password.length === 0) return 'PASSWORD_REQUIRED';
  if (password.length < PASSWORD_MIN_LENGTH) return 'PASSWORD_TOO_SHORT';
  if (password.length > PASSWORD_MAX_LENGTH) return 'PASSWORD_TOO_LONG';
  if (context.email && password.trim().toLowerCase() === normalizeEmail(context.email)) {
    return 'PASSWORD_SAME_AS_EMAIL';
  }
  return null;
}

/**
 * «ivan@mail.ru» → «i***n@mail.ru». Показывается на странице сброса: игрок видит, от какого
 * аккаунта ссылка, а случайный обладатель ссылки не узнаёт адрес целиком.
 */
export function maskEmail(email) {
  if (typeof email !== 'string') return '';
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  const local = email.slice(0, at);
  const domain = email.slice(at);
  if (local.length <= 2) return `${local[0]}***${domain}`;
  return `${local[0]}***${local[local.length - 1]}${domain}`;
}
