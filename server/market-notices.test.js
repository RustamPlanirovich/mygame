/**
 * Биржа сообщает сама (bigplan 77) — через HTTP на настоящей PostgreSQL: заявка исполнена целиком, частью, истекла;
 * предложение пришло, принято, отклонено. И чего быть не должно: письма о каждой мелкой сделке, письма себе и станции.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import express from 'express';
import { setServerTuning } from './game-params.js';
import { createMarketRoutes, initMarketTables, placeMarketOrder, runMarketMaintenance } from './market.js';
import { VAULT_CREDITS, acquireMarketLock, beginTx, createVaultRoutes, dbUnits, lockVaultRows, vaultCredit } from './market-vault.js';
import { orderNotice } from './market-notices.js';
import { nameKey } from './player-names.js';

describe('текст о заявке', () => {
  const base = { order_type: 'sell', resource: 'steel', quantity: '100', filled: '30', sum: '882.13' };
  it('исполнена, исполнена частью, истекла — разные слова; товар и числа — знаками подстановки', () => {
    expect(orderNotice({ ...base, status: 'filled', filled: '100' }).message).toBe('Продажа «{steel}»: {100} за {882.13} ₡. Кредиты в сейфе биржи.');
    expect(orderNotice({ ...base, status: 'partial' }).message).toBe('Продажа «{steel}»: продано {30} из {100} за {882.13} ₡. Остальное ждёт.');
    expect(orderNotice({ ...base, status: 'expired' }).message).toBe('Продажа «{steel}»: продано {30} из {100} за {882.13} ₡, остальное не успели: товар вернулся в сейф биржи.');
    expect(orderNotice({ ...base, status: 'expired', filled: '0', order_type: 'buy' }).message).toBe('Покупка «{steel}», {100}: никто не откликнулся, кредиты вернулись в сейф биржи.');
  });
});

const url = process.env.TEST_GUILD_DATABASE_URL;
describe.skipIf(!url)('уведомления биржи — PostgreSQL', () => {
  let admin, pool, server, base, seller, buyer, other, station;
  const schema = `market_notices_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 6 });
    await pool.query("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'player')");
    await initMarketTables(pool);
    await pool.query('CREATE TABLE market_sim_resource_quotes (resource TEXT PRIMARY KEY, price NUMERIC, change_pct NUMERIC)');
    const app = express();
    app.use(express.json());
    const auth = (req, _res, next) => { req.userId = Number(req.get('Test-User')); next(); };
    createMarketRoutes(app, pool, auth);
    createVaultRoutes(app, pool, auth);
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 30000);

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    setServerTuning({});
    await pool.query('TRUNCATE users, market_vault_ledger, market_price_history RESTART IDENTITY CASCADE');
    [seller, buyer, other, station] = (await pool.query(
      `INSERT INTO users (email, game_name, service_account) VALUES ('ivan.petrov@test.invalid', 'Кузнец', FALSE), ('b@test.invalid', 'Мира{steel}', FALSE),
         ('c@test.invalid', 'Третий', FALSE), ('Станция@station', NULL, TRUE) RETURNING id`)).rows.map((r) => r.id);
    await pool.query('UPDATE users SET game_name_key = $2 WHERE id = $1', [seller, nameKey('Кузнец')]);
    for (const id of [seller, buyer, other, station]) {
      await fund(id, VAULT_CREDITS, '1000000');
      await fund(id, 'steel', '10000');
    }
  });

  async function call(path, user, body, method = body === undefined ? 'GET' : 'POST') {
    const response = await fetch(base + path, {
      method,
      headers: { 'Test-User': String(user), 'Content-Type': 'application/json' },
      ...(body === undefined || method === 'GET' ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  }
  async function tx(action) {
    const client = await beginTx(pool);
    try {
      await acquireMarketLock(client);
      const result = await action(client);
      await client.query('COMMIT');
      return result;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally { client.release(); }
  }
  const fund = (playerId, resource, amount) => tx(async (client) => {
    await lockVaultRows(client, [{ playerId, resource }]);
    await vaultCredit(client, playerId, resource, dbUnits(amount), 'test_deposit');
  });
  const place = async (user, type, quantity, price = '10') => {
    await pool.query('UPDATE traders SET last_order_time = NULL');
    const { body } = await call('/api/market/orders', user, { type, resource: 'steel', quantity: String(quantity), pricePerUnit: price });
    expect(body.ok, JSON.stringify(body)).toBe(true);
    return body.order.id;
  };
  const notices = async (user) => (await pool.query(
    'SELECT title, message, tone, link FROM player_notices WHERE player_id = $1 ORDER BY id', [user])).rows;
  const titles = async (user) => (await notices(user)).map((n) => n.title);
  const later = (minutes) => pool.query('UPDATE market_orders SET told_at = told_at - make_interval(mins => $1)', [minutes]);

  it('заявку исполнили целиком: хозяин узнаёт сумму без комиссии и дорогу в сейф, исполнивший — ничего', async () => {
    await place(seller, 'sell', 100);
    await place(buyer, 'buy', 100);
    expect(await notices(seller)).toEqual([{
      title: 'Ваша заявка исполнена', message: 'Продажа «{steel}»: {100} за {980} ₡. Кредиты в сейфе биржи.', tone: 'success',
      link: { to: 'market', tab: 'global', players: 'vault', good: 'steel' },
    }]);
    expect(await notices(buyer)).toEqual([]);
    // Столько и пришло на самом деле.
    const { rows: [vault] } = await pool.query('SELECT available::text AS n FROM market_vault WHERE player_id = $1 AND resource = $2', [seller, VAULT_CREDITS]);
    expect(Number(vault.n)).toBe(1_000_980);
  });

  it('десять мелких сделок подряд — одно письмо; накопленное досылает зачистка, заменяя непрочитанное', async () => {
    await place(seller, 'sell', 100);
    for (let i = 0; i < 9; i += 1) await place(i % 2 ? buyer : other, 'buy', 10);
    expect((await notices(seller)).map((n) => n.message)).toEqual(['Продажа «{steel}»: продано {10} из {100} за {98} ₡. Остальное ждёт.']);
    await runMarketMaintenance(pool);
    expect(await notices(seller)).toHaveLength(1);

    await later(11);
    await runMarketMaintenance(pool);
    expect((await notices(seller)).map((n) => n.message)).toEqual(['Продажа «{steel}»: продано {90} из {100} за {882} ₡. Остальное ждёт.']);
    await later(11);
    await runMarketMaintenance(pool);
    expect(await notices(seller)).toHaveLength(1);

    // Прочитанное остаётся, а итог приходит сразу, не дожидаясь паузы.
    await pool.query('UPDATE player_notices SET received = TRUE');
    await place(buyer, 'buy', 10);
    expect(await titles(seller)).toEqual(['Ваша заявка исполнена частью', 'Ваша заявка исполнена']);
    expect((await notices(seller))[1].message).toContain('{100} за {980} ₡');
  });

  it('исполненное сразу при постановке видно в форме — письма о нём нет, а о следующей сделке есть', async () => {
    await place(seller, 'sell', 40);
    await place(buyer, 'buy', 100);
    expect(await notices(buyer)).toEqual([]);
    await runMarketMaintenance(pool);
    expect(await notices(buyer)).toEqual([]);
    await place(other, 'sell', 20);
    expect((await notices(buyer)).map((n) => n.message)).toEqual(['Покупка «{steel}»: куплено {60} из {100} за {612} ₡. Остальное ждёт.']);
  });

  it('срок вышел — письмо с итогом; отменил сам — тишина', async () => {
    await place(seller, 'sell', 100);
    const cancelled = await place(other, 'buy', 10, '1');
    expect((await call(`/api/market/orders/${cancelled}`, other, {}, 'DELETE')).body.ok).toBe(true);
    await pool.query("UPDATE market_orders SET expires_at = NOW() - INTERVAL '1 second'");
    await runMarketMaintenance(pool);
    await runMarketMaintenance(pool);
    expect(await notices(seller)).toEqual([{
      title: 'Срок вашей заявки вышел', message: 'Продажа «{steel}», {100}: никто не откликнулся, товар вернулся в сейф биржи.', tone: 'info',
      link: { to: 'market', tab: 'global', players: 'orders', good: 'steel' },
    }]);
    expect(await notices(other)).toEqual([]);
  });

  it('станции не пишем, а игроку о сделке со станцией — да, и строки складываются для отправки', async () => {
    await tx((client) => placeMarketOrder(client, { playerId: station, type: 'sell', resource: 'steel', quantity: '10', pricePerUnit: '9', organization: true }));
    await place(buyer, 'buy', 10);
    expect(await notices(station)).toEqual([]);

    await place(seller, 'sell', 10);
    const written = [];
    await tx((client) => placeMarketOrder(client, {
      playerId: station, type: 'buy', resource: 'steel', quantity: '10', pricePerUnit: '10', organization: true, notices: written }));
    expect(written.map((row) => [row.player_id, row.title])).toEqual([[seller, 'Ваша заявка исполнена']]);
    expect(await titles(seller)).toEqual(['Ваша заявка исполнена']);
  });

  it('откатили сделку — нет и письма', async () => {
    await place(seller, 'sell', 10);
    await expect(tx(async (client) => {
      await placeMarketOrder(client, { playerId: buyer, type: 'buy', resource: 'steel', quantity: '10', pricePerUnit: '10' });
      throw new Error('сбой');
    })).rejects.toThrow('сбой');
    expect(await notices(seller)).toEqual([]);
  });

  describe('предложение одному игроку', () => {
    const offer = async (body = {}) => {
      const answer = await call('/api/market/offers', seller, { offerResource: 'steel', offerAmount: '100', wantCredits: '2000', buyerId: buyer, ...body });
      expect(answer.body.ok, JSON.stringify(answer.body)).toBe(true);
      return answer.body.offer.id;
    };

    it('адресат узнаёт, кто и что предлагает, — без почты и не о каждом из десятка подряд', async () => {
      await offer();
      await offer({ wantCredits: undefined, wantResource: 'titanium', wantAmount: '30' });
      expect(await notices(buyer)).toEqual([{
        title: 'Предложение от игрока Кузнец', message: 'Отдаёт «{steel}», {100} — просит {2000} ₡.', tone: 'info',
        link: { to: 'market', tab: 'global', players: 'offers' },
      }]);
      expect(await notices(seller)).toEqual([]);
      await offer({ buyerId: null });
      await offer({ buyerId: other });
      expect(await titles(other)).toEqual(['Предложение от игрока Кузнец']);
    });

    it('приняли — автор видит, сколько получил после комиссии; скобки в чужом имени ничего не подставят', async () => {
      const id = await offer();
      const answer = await call(`/api/market/offers/${id}/accept`, buyer, {});
      expect(answer.body.ok).toBe(true);
      const received = Number(answer.body.offer.payAmount) - Number(answer.body.offer.fee);
      expect(await notices(seller)).toEqual([{
        title: 'Ваше предложение принято', message: `Мираsteel: «{steel}», {100}. Получено {${received}} ₡ — уже в сейфе биржи.`, tone: 'success',
        link: { to: 'market', tab: 'global', players: 'vault' },
      }]);
      // Адресат уже ответил: «пришло предложение» ему больше ни к чему.
      expect(await notices(buyer)).toEqual([]);
    });

    it('отклонили, вышел срок — автор узнаёт; передумал сам — у адресата пропадает непрочитанное', async () => {
      const declined = await offer();
      await call(`/api/market/offers/${declined}/decline`, buyer, {});
      expect((await notices(seller)).map((n) => [n.title, n.message])).toEqual([
        ['Ваше предложение отклонено', 'Мираsteel: «{steel}», {100}. Товар вернулся в сейф биржи.'],
      ]);

      await offer({ buyerId: other });
      await pool.query("UPDATE market_direct_offers SET expires_at = NOW() - INTERVAL '1 second' WHERE status = 'open'");
      await runMarketMaintenance(pool);
      expect((await titles(seller)).at(-1)).toBe('Срок вашего предложения вышел');
      expect(await notices(other)).toEqual([]);

      await pool.query('UPDATE market_direct_offers SET notice_at = NULL');
      const mine = await offer({ buyerId: other });
      expect(await titles(other)).toHaveLength(1);
      const before = await titles(seller);
      await call(`/api/market/offers/${mine}`, seller, {}, 'DELETE');
      expect(await notices(other)).toEqual([]);
      expect(await titles(seller)).toEqual(before);
    });
  });

  it('сводка: товары с заявками и лучшие цены; пусто — пустой список', async () => {
    expect((await call('/api/market/orderbook', buyer)).body).toEqual({ ok: true, resources: [] });
    await place(seller, 'sell', 10, '5');
    await place(other, 'sell', 10, '4.2');
    await place(buyer, 'buy', 10, '2.65');
    expect((await call('/api/market/orderbook', buyer)).body.resources).toEqual([{ resource: 'steel', orders: 3, bid: '2.65', ask: '4.2' }]);
    await pool.query("UPDATE market_orders SET expires_at = NOW() - INTERVAL '1 second'");
    expect((await call('/api/market/orderbook', buyer)).body.resources).toEqual([]);
  });

  it('список трейдеров — только торговавшие; поиск — по имени в игре, а не по почте', async () => {
    await pool.query('INSERT INTO traders (player_id, player_name) VALUES ($1, $2)', [other, 'Третий']);
    await place(seller, 'sell', 10);
    await place(buyer, 'buy', 10);
    const find = async (query) => {
      const { body } = await call(`/api/traders/leaderboard${query}`, buyer);
      return [body.total, body.traders.map((t) => t.playerName).sort()];
    };
    expect(await find('')).toEqual([2, ['Кузнец', 'Мира{steel}']]);
    expect(await find(`?search=${encodeURIComponent('куз')}`)).toEqual([1, ['Кузнец']]);
    expect(await find('?search=petrov')).toEqual([0, []]);
    expect(await find('?search=%25')).toEqual([0, []]);
  });

  it('журнал сейфа называет, сколько заморожено и разморожено', async () => {
    const id = await place(seller, 'sell', 20, '99');
    await call(`/api/market/orders/${id}`, seller, {}, 'DELETE');
    const { body } = await call('/api/market/vault/ledger?resource=steel', seller);
    expect(body.entries.slice(0, 2).map((e) => [e.reason, e.delta, e.lockedDelta])).toEqual([
      ['escrow_release', '0', '-20'], ['escrow_lock', '0', '20'],
    ]);
  });
});
