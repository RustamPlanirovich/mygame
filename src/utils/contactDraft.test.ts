/** Черновик «Связи»: переживает перезагрузку, но не уходит другому игроку (bigplan 77). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setSaveUser } from '../features/saveRevision';
import { goalDraft, keepContactDraft, recallContactDraft } from './contactDraft';

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
  setSaveUser(3);
});
afterEach(() => {
  setSaveUser(null);
  vi.unstubAllGlobals();
});

it('письмо в несколько строк возвращается целиком; отправленное — нет', () => {
  keepContactDraft('Завод стоит\n1) энергия есть');
  expect(recallContactDraft()).toBe('Завод стоит\n1) энергия есть');
  keepContactDraft('');
  expect(recallContactDraft()).toBe('');
});

it('вошёл другой игрок — чужого письма он не видит', () => {
  keepContactDraft('личное');
  setSaveUser(4);
  expect(recallContactDraft()).toBe('');
  setSaveUser(null);
  expect(recallContactDraft()).toBe('');
});

it('хранилища нет — не падаем', () => {
  vi.stubGlobal('sessionStorage', undefined);
  expect(() => keepContactDraft('текст')).not.toThrow();
  expect(recallContactDraft()).toBe('');
});

it('«Спросить» у цели подписывает вопрос и не трогает начатое письмо', () => {
  const first = goalDraft('', 'Поставьте «Библиотеку»');
  expect(first).toBe('Цель „Поставьте «Библиотеку»“: ');
  expect(goalDraft(first, 'Накопите 100 руды')).toBe('Цель „Накопите 100 руды“: ');
  expect(goalDraft(`${first}где её взять?`, 'Накопите 100 руды')).toBe(`${first}где её взять?`);
});
