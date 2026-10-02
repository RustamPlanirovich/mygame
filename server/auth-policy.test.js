/**
 * Правила e-mail и пароля (bigplan 55). Регрессия, ради которой это написано: вход сравнивал
 * адрес с учётом регистра, и «Ivan@mail.ru» при регистрации против «ivan@mail.ru» при входе
 * давали «неверный пароль».
 */
import { describe, expect, it } from 'vitest';
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  isPlausibleEmail,
  maskEmail,
  normalizeEmail,
  validateNewPassword,
} from './auth-policy.js';

describe('normalizeEmail', () => {
  it('сводит регистр и пробелы автозаполнения к одному адресу', () => {
    expect(normalizeEmail('  Ivan@Mail.RU ')).toBe('ivan@mail.ru');
    expect(normalizeEmail('ivan@mail.ru')).toBe(normalizeEmail('IVAN@MAIL.RU'));
  });

  it('не строка — пустая строка, а не исключение', () => {
    expect(normalizeEmail(undefined)).toBe('');
    expect(normalizeEmail(42)).toBe('');
  });
});

describe('isPlausibleEmail', () => {
  it('пропускает обычные адреса и отвергает явный мусор', () => {
    expect(isPlausibleEmail('ivan@mail.ru')).toBe(true);
    expect(isPlausibleEmail('a.b+game@sub.example.com')).toBe(true);
    expect(isPlausibleEmail('ivan')).toBe(false);
    expect(isPlausibleEmail('ivan@mail')).toBe(false);
    expect(isPlausibleEmail('iv an@mail.ru')).toBe(false);
    expect(isPlausibleEmail(`${'a'.repeat(250)}@x.ru`)).toBe(false);
  });
});

describe('validateNewPassword', () => {
  it('граница длины — ровно PASSWORD_MIN_LENGTH', () => {
    expect(validateNewPassword('a'.repeat(PASSWORD_MIN_LENGTH - 1))).toBe('PASSWORD_TOO_SHORT');
    expect(validateNewPassword('a'.repeat(PASSWORD_MIN_LENGTH))).toBeNull();
    expect(validateNewPassword('a'.repeat(PASSWORD_MAX_LENGTH + 1))).toBe('PASSWORD_TOO_LONG');
  });

  it('пустой и не-строковый пароль — PASSWORD_REQUIRED', () => {
    expect(validateNewPassword('')).toBe('PASSWORD_REQUIRED');
    expect(validateNewPassword(undefined)).toBe('PASSWORD_REQUIRED');
  });

  it('пароль, равный адресу, отвергается без учёта регистра — и только он', () => {
    expect(validateNewPassword('Ivan@Mail.ru', { email: 'ivan@mail.ru' })).toBe('PASSWORD_SAME_AS_EMAIL');
    expect(validateNewPassword('ivan@mail.ru1', { email: 'ivan@mail.ru' })).toBeNull();
  });
});

describe('maskEmail', () => {
  it('оставляет первую и последнюю букву имени и домен целиком', () => {
    expect(maskEmail('ivan@mail.ru')).toBe('i***n@mail.ru');
    expect(maskEmail('ab@mail.ru')).toBe('a***@mail.ru');
  });

  it('не раскрывает строку без @', () => {
    expect(maskEmail('ivan')).toBe('***');
  });
});
