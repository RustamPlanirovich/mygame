/** Подключение к нейросети: адрес, шифрование ключа и понятные ошибки провайдера. */
import { describe, expect, it } from 'vitest';
import { decryptKey, encryptKey, normalizeBaseUrl, requestCompletion } from './ai-connection.js';

const connection = { baseUrl: 'https://ai.example.com/v1', model: 'm', apiKey: 'sk-secret-1234' };
const ask = (fetchImpl) => requestCompletion(connection, { messages: [], maxTokens: 5 }, fetchImpl);
const reply = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

describe('normalizeBaseUrl', () => {
  it('убирает хвост, который копируют из примера', () => {
    for (const raw of ['https://ai.example.com/v1', ' https://ai.example.com/v1/ ', 'https://ai.example.com/v1/chat/completions/']) {
      expect(normalizeBaseUrl(raw)).toBe('https://ai.example.com/v1');
    }
    expect(normalizeBaseUrl('https://ai.example.com:8443')).toBe('https://ai.example.com:8443');
  });

  it('не принимает открытый http, адреса внутри сервера и мусор', () => {
    for (const raw of [
      'http://ai.example.com/v1', 'https://127.0.0.1/v1', 'https://[::1]/v1', 'https://localhost/v1', 'https://2130706433/v1',
      'https://db.internal/v1', 'https://user:pass@ai.example.com/v1', 'https://ai.example.com/v1?key=1', 'ai.example.com', '', null, 5,
    ]) expect(normalizeBaseUrl(raw), String(raw)).toBeNull();
  });
});

describe('ключ в базе', () => {
  const password = Buffer.alloc(32, 7);

  it('возвращается тем же паролем и не читается другим', () => {
    const stored = encryptKey('sk-secret', password);
    expect(Buffer.from(stored, 'base64').toString('latin1')).not.toContain('sk-secret');
    expect(decryptKey(stored, password)).toBe('sk-secret');
    expect(decryptKey(stored, Buffer.alloc(32, 8))).toBeNull();
    expect(decryptKey('мусор', password)).toBeNull();
    expect(encryptKey('sk-secret', password)).not.toBe(stored);
  });
});

describe('requestCompletion', () => {
  it('отправляет запрос по адресу провайдера и отдаёт текст', async () => {
    let seen;
    const answer = await ask(async (url, init) => {
      seen = { url, init };
      return new Response(JSON.stringify({ choices: [{ message: { content: 'есть' } }], usage: { total_tokens: 9 } }));
    });
    expect(answer).toMatchObject({ content: 'есть', tokens: 9 });
    expect(seen.url).toBe('https://ai.example.com/v1/chat/completions');
    expect(seen.init.headers.Authorization).toBe('Bearer sk-secret-1234');
    expect(seen.init.redirect).toBe('error');
  });

  it('объясняет отказ и не показывает ключ, даже если провайдер повторил его в ответе', async () => {
    const error = await ask(reply(401, 'bad key sk-secret-1234')).catch((e) => e);
    expect(error.message).toContain('ключ не подошёл');
    expect(error.message).not.toContain('sk-secret-1234');
    await expect(ask(reply(200, '<html>'))).rejects.toThrow('/v1');
    await expect(ask(reply(200, { choices: [] }))).rejects.toThrow('без текста');
    await expect(ask(async () => { throw new TypeError('fetch failed'); })).rejects.toThrow('проверьте адрес');
    await expect(ask(async () => { throw new DOMException('t', 'TimeoutError'); })).rejects.toThrow('не ответил');
  });
});
