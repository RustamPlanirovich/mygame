import { describe, expect, it } from 'vitest';
import { createErrorMeter } from './admin-server.js';

/** Ответ сервера в миниатюре: middleware слушает только его окончание. */
function reply(meter, url, statusCode) {
  let finish;
  meter.middleware({ method: 'GET', originalUrl: url }, { statusCode, on: (_event, fn) => { finish = fn; } }, () => {});
  finish();
}

describe('счётчик сбоев', () => {
  it('считает ответы 5xx, а отказы игроку и проверку здоровья — нет', () => {
    const meter = createErrorMeter();
    reply(meter, '/api/saves', 500);
    reply(meter, '/api/market/orders', 503);
    reply(meter, '/api/saves', 409);
    reply(meter, '/api/health', 503);
    expect(meter.read().day).toBe(2);
  });

  it('адрес пишется без параметров запроса: в них бывает личное', () => {
    const meter = createErrorMeter();
    reply(meter, '/api/admin/players?search=ann@test.invalid', 500);
    expect(meter.read().recent[0].route).toBe('GET /api/admin/players');
  });

  it('через сутки сбой забывается, последние — сверху', () => {
    let now = 1e12;
    const meter = createErrorMeter(() => now);
    reply(meter, '/a', 500);
    now += 23 * 3_600_000;
    reply(meter, '/b', 500);
    expect(meter.read()).toMatchObject({ day: 2, recent: [{ route: 'GET /b' }, { route: 'GET /a' }] });
    now += 2 * 3_600_000;
    expect(meter.read()).toMatchObject({ day: 1, recent: [{ route: 'GET /b' }] });
  });
});
