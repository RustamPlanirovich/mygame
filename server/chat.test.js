/**
 * Чат: нормализация сообщений (bigplan.md, пункты 12, 24). Имя игрока — player-names.test.js.
 *
 * Ключевое здесь — управляющие символы. Перевод строки в сообщении ломает не только вёрстку,
 * но и САМ ФОРМАТ SSE: там пустая строка означает конец события, и одно такое сообщение
 * разорвало бы поток всем подключённым. Поэтому тест на это, а не на «красиво выглядит».
 */

import { describe, expect, it } from 'vitest';
import { MAX_MESSAGE_LENGTH, checkRateLimit, normalizeMessage } from './chat.js';

it('частая отправка: отказ говорит, сколько ждать, и после этого срока пускает (bigplan 77)', () => {
  const user = 'частый';
  let now = 1_000_000;
  for (let i = 0; i < 10; i += 1, now += 1500) expect(checkRateLimit(user, now)).toEqual({ ok: true });
  // Десять за окно в 30 с, первое — 15 с назад: ждать ещё 15.
  const refused = checkRateLimit(user, now);
  expect(refused).toEqual({ ok: false, error: 'TOO_MANY_MESSAGES', retryAfterMs: 15_000 });
  expect(checkRateLimit(user, now + refused.retryAfterMs - 1).ok).toBe(false);
  expect(checkRateLimit(user, now + refused.retryAfterMs)).toEqual({ ok: true });
  expect(checkRateLimit(user, now + refused.retryAfterMs + 400)).toEqual({ ok: false, error: 'TOO_FAST', retryAfterMs: 600 });
});

describe('normalizeMessage', () => {
  it('оставляет обычный текст, обрезая пробелы по краям', () => {
    expect(normalizeMessage('  привет  ')).toBe('привет');
  });

  it('вырезает перевод строки — иначе сообщение разорвало бы SSE-поток', () => {
    expect(normalizeMessage('первая\nвторая')).toBe('первая вторая');
    // \r\n\r\n — это ровно тот разделитель, которым SSE отмечает конец события.
    expect(normalizeMessage('a\r\n\r\nb')).toBe('a    b');
  });

  it('вырезает прочие управляющие символы', () => {
    expect(normalizeMessage('текст\u0000конец')).toBe('текст конец');
    expect(normalizeMessage('текст\tконец')).toBe('текст конец');
    expect(normalizeMessage('текст\u007fконец')).toBe('текст конец');
  });

  it('пустое и пробельное сообщение отклоняет', () => {
    expect(normalizeMessage('')).toBeNull();
    expect(normalizeMessage('   ')).toBeNull();
    expect(normalizeMessage('\n\n\n')).toBeNull();
  });

  it('слишком длинное отклоняет, а ровно по границе принимает', () => {
    expect(normalizeMessage('x'.repeat(MAX_MESSAGE_LENGTH))).toHaveLength(MAX_MESSAGE_LENGTH);
    expect(normalizeMessage('x'.repeat(MAX_MESSAGE_LENGTH + 1))).toBeNull();
  });

  it('не падает на не-строке', () => {
    expect(normalizeMessage(null)).toBeNull();
    expect(normalizeMessage(undefined)).toBeNull();
    expect(normalizeMessage(42)).toBeNull();
    expect(normalizeMessage({})).toBeNull();
  });
});
