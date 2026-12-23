/** Биржа через HTTP на настоящей PostgreSQL: очередь, деньги, цены, списки (аудит 12.2026, пп. 90, 115, 137, 160, 179, 180). */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import express from 'express';
import { initMarketTables, createMarketRoutes } from './market.js';
import { beginTx, acquireMarketLock, createVaultRoutes, lockVaultRows, vaultCredit, dbUnits, VAULT_CREDITS } from './market-vault.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
describe.skipIf(!url)('Биржа — PostgreSQL', () => {
  let admin, pool, server, base, players;
  const schema = `exchange_test_${process.pid}_${Date.now()}`;
  const POOL_SIZE = 12;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: POOL_SIZE, connectionTimeoutMillis: 3000 });
    await pool.query("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'player')");
    await initMarketTables(pool);
    await pool.query('CREATE TABLE market_sim_resource_quotes (resource TEXT PRIMARY KEY, price NUMERIC, change_pct NUMERIC)');
    server = await listen();
    base = `http://127.0.0.1:${server.address().port}`;
  }, 30000);

  /** Новое приложение — новый кэш цен: он живёт внутри маршрутов 15 секунд. */
  async function listen() {
    const app = express();
    app.use(express.json());
    const auth = (req, _res, next) => { req.userId = Number(req.get('Test-User')); next(); };
    createMarketRoutes(app, pool, auth);
    createVaultRoutes(app, pool, auth);
    return new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  }

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE users, market_vault_ledger, market_price_history, market_sim_resource_quotes RESTART IDENTITY CASCADE');
    players = (await pool.query("INSERT INTO users (email) SELECT 'p' || n || '@test.invalid' FROM generate_series(1, 30) n RETURNING id")).rows.map((r) => r.id);
  });

  async function call(path, user, body, method = body === undefined ? 'GET' : 'POST') {
    const response = await fetch(base + path, {
      method,
      headers: { 'Test-User': String(user), 'Content-Type': 'application/json' },
      ...(body === undefined || method === 'GET' ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  }
  async function fund(playerId, resource, amount) {
    const client = await beginTx(pool);
    try {
      await acquireMarketLock(client);
      await lockVaultRows(client, [{ playerId, resource }]);
      await vaultCredit(client, playerId, resource, dbUnits(amount), 'test_deposit');
      await client.query('COMMIT');
    } finally { client.release(); }
  }
  /** Чужое соединение держит лок биржи. Снимается в afterEach, даже если тест упал на полпути. */
  let release = async () => {};
  async function occupyMarket() {
    const holder = new pg.Client({ connectionString: url, options: `-c search_path=${schema}` });
    await holder.connect();
    await holder.query('BEGIN');
    await acquireMarketLock(holder);
    release = async () => { release = async () => {}; await holder.end(); };
  }
  afterEach(() => release());

  const total = async (resource) => (await pool.query(
    'SELECT COALESCE(SUM(available + locked), 0)::text AS n FROM market_vault WHERE resource = $1', [resource])).rows[0].n;
  /** Каждый баланс равен сумме своих движений и не отрицателен. */
  async function ledgerMatches() {
    const broken = await pool.query(`SELECT v.player_id, v.resource FROM market_vault v LEFT JOIN
      (SELECT player_id, resource, SUM(delta) AS moved FROM market_vault_ledger GROUP BY 1, 2) l USING (player_id, resource)
      WHERE v.available + v.locked <> COALESCE(l.moved, 0) OR v.available < 0 OR v.locked < 0`);
    expect(broken.rows).toEqual([]);
  }

  it('занятая биржа не забирает соединения у остальной игры (п. 115)', async () => {
    for (const id of players.slice(0, 20)) await fund(id, VAULT_CREDITS, '1000');
    await occupyMarket();
    const orders = players.slice(0, 20).flatMap((id) => [1, 2, 3].map(() =>
      call('/api/market/orders', id, { type: 'buy', resource: 'steel', quantity: '10', pricePerUnit: '1' })));
    await new Promise((resolve) => setTimeout(resolve, 300));

    // Пока шестьдесят ордеров ждут лока, сейвы и вход должны получать соединение сразу.
    const waits = [];
    for (let i = 0; i < 10; i += 1) {
      const startedAt = Date.now();
      await pool.query('SELECT 1');
      waits.push(Date.now() - startedAt);
    }
    expect(Math.max(...waits)).toBeLessThan(250);

    await release();
    const answers = await Promise.all(orders);
    expect(answers.filter((a) => a.status >= 500 && a.status !== 503)).toEqual([]);
    expect(answers.filter((a) => a.body.ok).length).toBeGreaterThanOrEqual(20);
    await ledgerMatches();
  }, 20000);

  it('перегруженная биржа отвечает 503 с понятным текстом, а потом снова работает (п. 115)', async () => {
    await fund(players[0], VAULT_CREDITS, '1000');
    await occupyMarket();
    const body = { type: 'buy', resource: 'steel', quantity: '10', pricePerUnit: '1' };
    const late = await call('/api/market/orders', players[0], body);
    expect(late).toMatchObject({ status: 503, body: { ok: false, error: 'MARKET_BUSY' } });
    await release();
    expect((await call('/api/market/orders', players[0], body)).body.ok).toBe(true);
    expect(pool.waitingCount).toBe(0);
  }, 20000);

  it('деньги и товар не появляются и не пропадают при встречных ордерах (деньги − комиссия)', async () => {
    const sellers = players.slice(0, 6);
    const buyers = players.slice(6, 12);
    for (const id of sellers) await fund(id, 'steel', '100');
    for (const id of buyers) await fund(id, VAULT_CREDITS, '1000');
    const answers = await Promise.all([
      ...sellers.map((id, i) => call('/api/market/orders', id, { type: 'sell', resource: 'steel', quantity: '33.333333', pricePerUnit: `${1 + i * 0.1}` })),
      ...buyers.map((id, i) => call('/api/market/orders', id, { type: 'buy', resource: 'steel', quantity: '27.1', pricePerUnit: `${2 - i * 0.1}` })),
    ]);
    expect(answers.map((a) => a.status)).toEqual(Array(12).fill(200));
    const fees = (await pool.query('SELECT COALESCE(SUM(buyer_fee + seller_fee), 0)::text AS n, COUNT(*)::int AS trades FROM market_trades')).rows[0];
    expect(fees.trades).toBeGreaterThan(5);
    expect(dbUnits(await total('steel'))).toBe(dbUnits('600'));
    expect(dbUnits(await total(VAULT_CREDITS)) + dbUnits(fees.n)).toBe(dbUnits('6000'));

    // Снятие остатков возвращает резерв целиком: заблокированного не остаётся.
    const open = (await pool.query("SELECT id, player_id FROM market_orders WHERE status IN ('open', 'partial')")).rows;
    await Promise.all(open.flatMap((o) => [1, 2].map(() => call(`/api/market/orders/${o.id}`, o.player_id, {}, 'DELETE'))));
    expect((await pool.query('SELECT COALESCE(SUM(locked), 0)::int AS n FROM market_vault')).rows[0].n).toBe(0);
    expect(dbUnits(await total(VAULT_CREDITS)) + dbUnits(fees.n)).toBe(dbUnits('6000'));
    await ledgerMatches();
  }, 20000);

  it('старые триггеры снимаются: сделка считается в обороте один раз (п. 137)', async () => {
    await pool.query(`CREATE FUNCTION ${schema}.bump() RETURNS TRIGGER AS $$ BEGIN
      INSERT INTO traders (player_id, player_name, total_trades, total_volume) VALUES (NEW.buyer_id, '', 1, NEW.total_amount)
        ON CONFLICT (player_id) DO UPDATE SET total_trades = traders.total_trades + 1, total_volume = traders.total_volume + NEW.total_amount;
      RETURN NEW; END; $$ LANGUAGE plpgsql`);
    await pool.query(`CREATE TRIGGER trigger_update_trader_stats AFTER INSERT ON market_trades FOR EACH ROW EXECUTE FUNCTION ${schema}.bump()`);
    await pool.query("INSERT INTO traders (player_id, player_name) VALUES ($1, '')", [players[5]]);
    await initMarketTables(pool);
    expect((await pool.query("SELECT tgname FROM pg_trigger WHERE tgrelid = 'market_trades'::regclass AND NOT tgisinternal")).rows).toEqual([]);
    expect((await pool.query('SELECT player_name FROM traders WHERE player_id = $1', [players[5]])).rows[0].player_name).not.toBe('');

    await fund(players[0], 'steel', '100');
    await fund(players[1], VAULT_CREDITS, '1000');
    await call('/api/market/orders', players[0], { type: 'sell', resource: 'steel', quantity: '10', pricePerUnit: '2' });
    await call('/api/market/orders', players[1], { type: 'buy', resource: 'steel', quantity: '10', pricePerUnit: '2' });
    const buyer = (await pool.query('SELECT total_trades AS n, total_volume::int AS volume FROM traders WHERE player_id = $1', [players[1]])).rows[0];
    expect(buyer).toEqual({ n: 1, volume: 20 });
  });

  it('цена: сделка сорокадневной давности не заслоняет котировку, свежая — важнее неё (п. 160)', async () => {
    await pool.query("INSERT INTO market_sim_resource_quotes VALUES ('steel', 22.8, 4), ('copper', 10, -2)");
    await pool.query(`INSERT INTO market_price_history (resource, price, volume, recorded_at) VALUES
      ('steel', 500, 1, NOW() - INTERVAL '40 days'),
      ('copper', 8, 5, NOW() - INTERVAL '30 hours'), ('copper', 12, 5, NOW() - INTERVAL '1 hour')`);
    const fresh = await listen();
    try {
      const { prices } = await (await fetch(`http://127.0.0.1:${fresh.address().port}/api/market/prices`)).json();
      const [steel, wire] = ['steel', 'copper'].map((id) => prices.find((p) => p.resource === id));
      expect(steel).toMatchObject({ lastPrice: '22.8', priceChange24h: 4, hasRealTrades: false, volume24h: '0' });
      expect(wire).toMatchObject({ lastPrice: '12', priceChange24h: 50, hasRealTrades: true, volume24h: '5' });
    } finally { await new Promise((resolve) => fresh.close(resolve)); }
  });

  it('список своих ордеров ограничен, но живые в нём всегда (п. 90)', async () => {
    await pool.query(`INSERT INTO market_orders (player_id, order_type, resource, quantity, price_per_unit, status, created_at, expires_at)
      SELECT $1, 'buy', 'steel', 10, 1, 'cancelled', NOW() - n * INTERVAL '1 minute', NOW() FROM generate_series(1, 400) n`, [players[0]]);
    const alive = (await pool.query(`INSERT INTO market_orders (player_id, order_type, resource, quantity, price_per_unit, status, created_at, expires_at)
      VALUES ($1, 'buy', 'steel', 10, 1, 'open', NOW() - INTERVAL '40 hours', NOW() + INTERVAL '8 hours') RETURNING id`, [players[0]])).rows[0].id;
    const { body } = await call('/api/market/my-orders', players[0]);
    expect(body.orders).toHaveLength(200);
    expect(body.orders[0].id).toBe(alive);
  });

  it('история сделок: страницы не теряют и не повторяют строк, общее число верное (п. 90)', async () => {
    await pool.query(`INSERT INTO market_trades (buyer_id, seller_id, resource, quantity, price_per_unit, total_amount, fee, executed_at)
      SELECT CASE WHEN n % 3 = 0 THEN $1::int ELSE $2::int END, CASE WHEN n % 3 = 0 THEN $2::int WHEN n % 3 = 1 THEN $1::int ELSE $3::int END,
             'steel', 10, 1, 10, 0, NOW() - (n / 2) * INTERVAL '1 minute' FROM generate_series(1, 90) n`, [players[0], players[1], players[2]]);
    const seen = [];
    for (let offset = 0; offset < 80; offset += 20) {
      const { body } = await call(`/api/market/history?limit=20&offset=${offset}`, players[0]);
      expect(body.total).toBe(60);
      seen.push(...body.trades);
    }
    expect(seen).toHaveLength(60);
    expect(new Set(seen.map((t) => t.id)).size).toBe(60);
    expect(seen.every((t) => [t.buyerId, t.sellerId].includes(String(players[0])))).toBe(true);
    const times = seen.map((t) => t.executedAt);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('лимит в 50 предложений не обходится одновременными запросами (п. 180)', async () => {
    const [seller, twin] = players;
    await fund(seller, 'steel', '1000');
    await pool.query(`INSERT INTO market_direct_offers (seller_id, offer_resource, offer_amount, want_credits, expires_at)
      SELECT $1, 'steel', 1, 1, NOW() + INTERVAL '1 day' FROM generate_series(1, 47)`, [seller]);
    await Promise.all(Array.from({ length: POOL_SIZE }, () => pool.query('SELECT pg_sleep(0.05)')));
    const answers = await Promise.all(Array.from({ length: 8 }, () =>
      call('/api/market/offers', seller, { offerResource: 'steel', offerAmount: '1', wantCredits: '5' })));
    expect(answers.filter((a) => a.body.ok)).toHaveLength(3);
    expect((await pool.query("SELECT COUNT(*)::int AS n FROM market_direct_offers WHERE seller_id = $1 AND status = 'open'", [seller])).rows[0].n).toBe(50);
    expect((await call('/api/market/offers', twin, { offerResource: 'steel', offerAmount: '1', wantCredits: '5' })).body.error).toBe('INSUFFICIENT_VAULT_BALANCE');
    await ledgerMatches();
  });

  it('одно предложение, принятое пятью покупателями сразу, достаётся одному', async () => {
    const [seller, ...rest] = players;
    const buyers = rest.slice(0, 5);
    await fund(seller, 'steel', '100');
    for (const id of buyers) await fund(id, VAULT_CREDITS, '1000');
    const { body } = await call('/api/market/offers', seller, { offerResource: 'steel', offerAmount: '100', wantCredits: '700.55', message: 'при\u0000вет' });
    expect(body.offer.message).toBe('привет');
    const answers = await Promise.all(buyers.map((id) => call(`/api/market/offers/${body.offer.id}/accept`, id, {})));
    expect(answers.filter((a) => a.body.ok)).toHaveLength(1);
    expect(dbUnits(await total('steel'))).toBe(dbUnits('100'));
    const burned = (await pool.query("SELECT COALESCE(-SUM(delta), 0)::text AS n FROM market_vault_ledger WHERE reason LIKE '%fee%'")).rows[0].n;
    expect(dbUnits(await total(VAULT_CREDITS)) + dbUnits(burned)).toBe(dbUnits('5000'));
    await ledgerMatches();
  });

  it('одновременные выводы и пополнения: из сейфа не выходит больше, чем в нём было', async () => {
    const id = players[0];
    await fund(id, 'steel', '100');
    const answers = await Promise.all([
      ...Array.from({ length: 5 }, () => call('/api/market/vault/withdraw', id, { resource: 'steel', amount: '40.5' })),
      ...Array.from({ length: 2 }, () => call('/api/market/vault/deposit', id, { resource: 'steel', amount: '10.25' })),
    ]);
    const withdrawn = answers.slice(0, 5).filter((a) => a.body.ok);
    const deposited = answers.slice(5).filter((a) => a.body.ok);
    expect(deposited).toHaveLength(2);
    expect(withdrawn).toHaveLength(2);
    expect(dbUnits(await total('steel'))).toBe(dbUnits('100') + 2n * dbUnits('10.25') - 2n * dbUnits('40.5'));
    // Подтверждение одного вывода пятью запросами засчитывается один раз.
    const confirms = await Promise.all(Array.from({ length: 5 }, () =>
      call(`/api/market/vault/withdraw/${withdrawn[0].body.withdrawal.id}/confirm`, id, {})));
    expect(confirms.filter((a) => a.body.alreadyApplied === false)).toHaveLength(1);
    await ledgerMatches();
  });

  it('кривые параметры — отказ 4xx по-русски, а не «внутренняя ошибка» (п. 179)', async () => {
    const paths = [
      '/api/market/orders?type=foo', '/api/market/orders?status=zzz', '/api/market/orders?resource=nope',
      '/api/market/orders?type=buy&type=sell', '/api/market/my-orders?status=zzz', '/api/market/my-orders?status=open&status=x',
      '/api/market/orderbook/nope', '/api/market/prices/nope/history', '/api/traders/abc', '/api/traders/99999999999',
      '/api/market/vault/ledger?resource=nope',
    ];
    for (const path of paths) {
      const answer = await call(path, players[0]);
      expect([path, answer.status >= 400 && answer.status < 500, /[а-яё]/i.test(answer.body.message ?? '')]).toEqual([path, true, true]);
    }
    for (const query of ['limit=abc', 'limit=-5', 'limit=1.5', 'offset=-1', 'offset=1e30', 'limit=5&limit=6']) {
      expect([query, (await call(`/api/market/history?${query}`, players[0])).status < 500]).toEqual([query, true]);
      expect([query, (await call(`/api/market/vault/ledger?${query}`, players[0])).status < 500]).toEqual([query, true]);
    }
    const order = { type: 'buy', resource: 'steel', quantity: '10', pricePerUnit: '1' };
    for (const bad of [{ quantity: {} }, { quantity: 'NaN' }, { pricePerUnit: '1e999' }, { pricePerUnit: -1 }, { resource: ['steel'] }, { type: null }]) {
      expect([bad, (await call('/api/market/orders', players[0], { ...order, ...bad })).status]).toEqual([bad, 400]);
    }
    expect((await call('/api/market/orders/not-a-uuid', players[0], {}, 'DELETE')).status).toBe(400);
  });
});
