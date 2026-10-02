/**
 * Ссылка для контакта поддержки (SUPPORT_CONTACT на сервере, bigplan 55). Администратор
 * пишет его как удобно: адрес сайта, @ник в Telegram или e-mail. Всё остальное («Discord:
 * Ivan#1234») показывается текстом без ссылки.
 */
export function supportContactHref(contact: string): string | null {
  const value = contact.trim();
  if (/^https?:\/\/\S+$/i.test(value)) return value;
  if (/^@[A-Za-z0-9_]{4,32}$/.test(value)) return `https://t.me/${value.slice(1)}`;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  return null;
}
