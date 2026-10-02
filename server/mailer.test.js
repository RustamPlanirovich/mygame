/**
 * Настройка почты и текст письма сброса (bigplan 55).
 */
import { describe, expect, it } from 'vitest';
import { buildPasswordResetMail, createMailer, readMailConfig } from './mailer.js';

describe('readMailConfig', () => {
  it('без переменных почты нет — форма должна вести к администратору, а не обещать письмо', () => {
    expect(readMailConfig({})).toBeNull();
    expect(createMailer(readMailConfig({})).enabled).toBe(false);
  });

  it('SMTP без отправителя не включается: письмо без From режут почтовики', () => {
    expect(readMailConfig({ SMTP_URL: 'smtps://u:p@smtp.example.com:465' })).toBeNull();
    expect(
      readMailConfig({ SMTP_URL: 'smtps://u:p@smtp.example.com:465', MAIL_FROM: 'Игра <noreply@example.com>' })
    ).toEqual({ mode: 'smtp', url: 'smtps://u:p@smtp.example.com:465', from: 'Игра <noreply@example.com>' });
  });

  it('MAIL_TRANSPORT=log включается только явно', () => {
    expect(readMailConfig({ MAIL_TRANSPORT: 'log' })?.mode).toBe('log');
    expect(readMailConfig({ NODE_ENV: 'development' })).toBeNull();
  });
});

describe('buildPasswordResetMail', () => {
  const link = 'https://game.example.com/#reset=abcDEF123_-abcDEF123_-';

  it('ссылка есть в текстовой части — её можно скопировать, если HTML не показан', () => {
    const mail = buildPasswordResetMail({ link, ttlMinutes: 60, accountEmail: 'ivan@mail.ru' });
    expect(mail.text).toContain(link);
    expect(mail.text).toContain('60 мин');
    expect(mail.html).toContain(link);
  });

  it('адрес аккаунта экранируется в HTML', () => {
    const mail = buildPasswordResetMail({ link, ttlMinutes: 60, accountEmail: '<b>x</b>@mail.ru' });
    expect(mail.html).not.toContain('<b>x</b>');
    expect(mail.html).toContain('&lt;b&gt;x&lt;/b&gt;@mail.ru');
  });
});
