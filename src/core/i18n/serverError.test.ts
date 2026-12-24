/** Коды сервера игроку не показываем (bigplan 73). */
import { describe, expect, it } from 'vitest';
import { serverErrorText } from './serverError';

const fallback = 'Не удалось взять заём';

describe('serverErrorText', () => {
  it('пояснение сервера точнее общего текста, а текст раздела — точнее их обоих', () => {
    const refusal = { error: 'RATE_LIMITED', message: 'Слишком много запросов. Повторите через 12 с.' };
    expect(serverErrorText(refusal, fallback)).toBe(refusal.message);
    expect(serverErrorText('RATE_LIMITED', fallback)).toContain('Подождите');
    expect(serverErrorText(refusal, fallback, { RATE_LIMITED: 'Не частите.' })).toBe('Не частите.');
  });

  it('готовый русский текст в error проходит как есть', () => {
    expect(serverErrorText({ error: 'Недостаточно кредитов в сейфе.' }, fallback)).toBe('Недостаточно кредитов в сейфе.');
  });

  it('код, исключение, ответ прокси и чужие ключи объекта на экран не выходят', () => {
    for (const error of ['SOME_NEW_CODE', 'HTTP_502', 'TypeError: Failed to fetch', 'Bad Gateway', 'toString', '']) {
      expect(serverErrorText({ error, message: 'Something went wrong' }, fallback), error).toBe(fallback);
    }
    for (const nothing of [null, undefined, {}]) expect(serverErrorText(nothing, fallback)).toBe(fallback);
  });
});
