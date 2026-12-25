/**
 * Клиентская часть входа и восстановления (bigplan 55): разбор ссылки сброса, тексты ошибок,
 * совпадение правил пароля с сервером.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as server from '../../../server/auth-policy.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, validateNewPassword } from './passwordPolicy';
import { authErrorMessage } from './authErrors';
import { NAME_MAX_LENGTH, NAME_MIN_LENGTH, nameTooLong, renameRule, renameWait } from './playerName';
import { parseResetToken } from './resetLink';
import { supportContactHref } from './supportContact';
import { describeUserAgent } from './userAgent';

describe('правила пароля совпадают с сервером', () => {
  it('те же границы длины', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(server.PASSWORD_MIN_LENGTH);
    expect(PASSWORD_MAX_LENGTH).toBe(server.PASSWORD_MAX_LENGTH);
  });

  it('тот же вердикт на одинаковых входах', () => {
    const email = 'ivan@mail.ru';
    for (const password of ['', 'a', 'a'.repeat(7), 'a'.repeat(8), 'IVAN@mail.ru', 'a'.repeat(513)]) {
      expect(validateNewPassword(password, email)).toBe(server.validateNewPassword(password, { email }));
    }
  });
});

describe('имя в игре — то же, что на сервере (bigplan 73)', () => {
  const code = readFileSync(new URL('../../../server/player-names.js', import.meta.url), 'utf8');

  it('границы длины совпадают', () => {
    expect(code).toContain(`NAME_MIN_LENGTH = ${NAME_MIN_LENGTH};`);
    expect(code).toContain(`NAME_MAX_LENGTH = ${NAME_MAX_LENGTH};`);
  });

  it('длинное имя названо до отправки, а не обрезано; пробелы по краям и двойные не считаются', () => {
    expect(nameTooLong('Очень длинное имя игрока')).toBe('24 из 20 знаков — сократите');
    expect(nameTooLong('я'.repeat(NAME_MAX_LENGTH))).toBeNull();
    expect(nameTooLong(`  ${'я'.repeat(10)}   ${'я'.repeat(9)}  `)).toBeNull();
  });

  it('вопрос перед записью называет срок; без паузы вопроса нет', () => {
    expect(renameWait(7)).toBe('Сменить снова — через 7 дней.');
    expect(renameWait(1)).toBe('Сменить снова — через 1 день.');
    expect(renameWait(0)).toBeNull();
  });

  it('на каждый отказ сервера есть свой текст', () => {
    const refusals = [...new Set([...code.matchAll(/'(NAME_[A-Z_]+)'/g)].map((m) => m[1]))];
    expect(refusals.length).toBeGreaterThanOrEqual(9);
    const texts = refusals.map((error) => authErrorMessage({ error }));
    expect(texts).not.toContain(authErrorMessage({ error: 'SOME_INTERNAL_CODE' }));
    expect(new Set(texts).size).toBe(refusals.length);
  });

  it('частая смена — с датой, когда снова можно; правило — словами', () => {
    const at = new Date(2026, 11, 31, 14, 5).getTime();
    expect(authErrorMessage({ error: 'NAME_TOO_SOON', nextChangeAt: at })).toMatch(/Снова можно 31 декабря.*14:05/);
    expect(renameRule(7)).toBe('Менять имя можно раз в неделю.');
    expect(renameRule(0)).toContain('в любой момент');
    expect(renameRule(14)).toContain('14 дн.');
  });
});

describe('parseResetToken', () => {
  const token = 'Abc123_-Abc123_-Abc123_-Abc123_-Abc123_-xyz';

  it('достаёт токен из фрагмента с решёткой и без', () => {
    expect(parseResetToken(`#reset=${token}`)).toBe(token);
    expect(parseResetToken(`reset=${token}`)).toBe(token);
  });

  it('пустой, обрезанный и чужой фрагмент — не токен', () => {
    expect(parseResetToken('')).toBeNull();
    expect(parseResetToken('#reset=')).toBeNull();
    expect(parseResetToken('#reset=abc')).toBeNull();
    expect(parseResetToken('#tab=market')).toBeNull();
    expect(parseResetToken(`#reset=${token}<script>`)).toBeNull();
  });
});

describe('authErrorMessage', () => {
  it('известные коды — по-русски, неизвестный код сырым не показывается', () => {
    expect(authErrorMessage({ error: 'INVALID_CREDENTIALS' })).toBe('Неверный e-mail или пароль');
    const unknown = authErrorMessage({ error: 'SOME_INTERNAL_CODE' });
    expect(unknown).not.toContain('SOME_INTERNAL_CODE');
    expect(unknown.length).toBeGreaterThan(0);
  });

  it('у лимита — точное время от сервера, без него — общая фраза', () => {
    expect(authErrorMessage({ error: 'RATE_LIMITED', message: 'Повторите через 42 с.' })).toBe('Повторите через 42 с.');
    expect(authErrorMessage({ error: 'RATE_LIMITED' })).toContain('Подождите');
  });

  it('бан — с причиной и сроком', () => {
    expect(authErrorMessage({ error: 'ACCOUNT_BANNED', reason: 'читы', permanent: true })).toBe(
      'Аккаунт заблокирован, причина: читы, навсегда'
    );
  });

  it('текст о длине пароля называет действующую границу', () => {
    expect(authErrorMessage('PASSWORD_TOO_SHORT')).toContain(String(PASSWORD_MIN_LENGTH));
  });
});

describe('supportContactHref', () => {
  it('сайт, ник Telegram и e-mail становятся ссылками', () => {
    expect(supportContactHref('https://t.me/game_chat')).toBe('https://t.me/game_chat');
    expect(supportContactHref('@game_support')).toBe('https://t.me/game_support');
    expect(supportContactHref('help@game.ru')).toBe('mailto:help@game.ru');
  });

  it('произвольный текст ссылкой не становится — и javascript: тоже', () => {
    expect(supportContactHref('Discord: Ivan#1234')).toBeNull();
    expect(supportContactHref('javascript:alert(1)')).toBeNull();
  });
});

describe('describeUserAgent', () => {
  it('различает браузеры, которые притворяются друг другом', () => {
    const chromeWin =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';
    const edge = `${chromeWin} Edg/128.0`;
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    expect(describeUserAgent(chromeWin)).toBe('Chrome · Windows');
    expect(describeUserAgent(edge)).toBe('Edge · Windows');
    expect(describeUserAgent(iphone)).toBe('Safari · iOS');
    expect(describeUserAgent(null)).toBe('Неизвестное устройство');
  });
});
