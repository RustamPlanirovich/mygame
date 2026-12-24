/**
 * Профиль торговца у новичка (bigplan 71). Строка в `traders` появляется с первой сделкой, а форма
 * ордера спрашивает профиль сразу — и у каждого нового игрока в консоли стояла ошибка 404. «Ещё не
 * торговал» — обычный ответ, а не ошибка. База не нужна: проверяется только решение маршрута.
 */

import { describe, expect, it } from 'vitest';
import { createMarketRoutes } from './market.js';

/** Маршрут `GET /api/traders/:id`, собранный на поддельных express и pg. */
function traderRoute(rows) {
  const routes = new Map();
  const add = (method) => (path, ...handlers) => routes.set(`${method} ${path}`, handlers.at(-1));
  const app = { get: add('GET'), post: add('POST'), put: add('PUT'), patch: add('PATCH'), delete: add('DELETE'), use: () => {} };
  createMarketRoutes(app, { query: async () => ({ rowCount: rows.length, rows }) }, (_req, _res, next) => next?.());
  return async (id) => {
    const answer = { status: 200, body: null };
    const res = {
      status(code) { answer.status = code; return res; },
      json(body) { answer.body = body; return res; },
    };
    await routes.get('GET /api/traders/:id')({ params: { id }, query: {} }, res);
    return answer;
  };
}

describe('GET /api/traders/:id', () => {
  it('новичок без сделок — 200 и пустой профиль', async () => {
    expect(await traderRoute([])('7')).toEqual({ status: 200, body: { ok: true, trader: null } });
  });

  it('торговавший — профиль, кривой номер — отказ', async () => {
    const row = {
      player_id: 7, player_name: 'Игрок', total_trades: 2, successful_trades: 2,
      total_volume: '10', vip_volume: '5', member_since: 0, guild_id: null, leader_id: null,
    };
    expect(await traderRoute([row])('7')).toMatchObject({ status: 200, body: { ok: true, trader: { playerId: '7', vipVolume: '5' } } });
    expect((await traderRoute([row])('abc')).status).toBe(400);
  });
});
