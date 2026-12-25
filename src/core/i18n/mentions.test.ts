/** Обращение по имени в чате (bigplan 77). */
import { expect, it } from 'vitest';
import { mentionsName } from './mentions';

it('имя находится целиком, без оглядки на регистр, «ё» и знаки вокруг', () => {
  for (const line of ['Ветер, продам пластик', 'спасибо, ВЕТЕР!', '@ветер привет', 'это Ветер']) expect([line, mentionsName(line, 'Ветер')]).toEqual([line, true]);
  expect(mentionsName('привет, Елка', 'Ёлка')).toBe(true);
  expect(mentionsName('Очень длинное имя, вам ответили', 'Очень длинное имя')).toBe(true);
  // Первое вхождение — часть чужого слова, второе — обращение.
  expect(mentionsName('ветерок и ветер', 'Ветер')).toBe(true);
});

it('часть чужого слова и чужой номер — не обращение; без имени не отмечаем ничего', () => {
  expect(mentionsName('ветерок с моря', 'Ветер')).toBe(false);
  expect(mentionsName('Игрок-48213, привет', 'Игрок-4821')).toBe(false);
  expect(mentionsName('любой текст', '')).toBe(false);
  expect(mentionsName('любой текст', undefined)).toBe(false);
});
