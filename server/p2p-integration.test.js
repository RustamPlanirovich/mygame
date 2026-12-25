/** Реальные расчёты в отдельной схеме явно указанной тестовой PostgreSQL. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import express from 'express';
import crypto from 'node:crypto';
import { initMarketTables } from './market.js';
import { initP2PLendingTables, createP2PLendingRoutes } from './p2p-lending.js';
import { p2pTransaction, createLoanOffer, closeLoanOffer, borrowLoan, payLoan,
  maintainLoans, initP2PSettlement, fundLoanRequest, creditProfile } from './p2p-service.js';
import { acquireMarketLock, lockVaultRows, vaultCredit, dbUnits, VAULT_CREDITS } from './market-vault.js';
import { initTradingGuild, stepTradingGuild } from './trading-guild/index.js';
import { STEP_MS } from './trading-guild/engine.js';
import { createTradingGuildMetrics } from './trading-guild/metrics.js';
import { createRoleGuard } from './admin.js';
import { realtimeHub } from './realtime.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
describe.skipIf(!url)('Серверное кредитование — PostgreSQL', () => {
  let admin, pool, server, base, lender, borrower;
  const schema = `p2p_test_${process.pid}_${Date.now()}`;
  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 8 });
    await pool.query("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'player')");
    await initMarketTables(pool);
    await initP2PLendingTables(pool);
    await pool.query('CREATE TABLE market_sim_resource_quotes (resource TEXT PRIMARY KEY, price NUMERIC)');
    await initTradingGuild(pool);
    const app = express(); app.use(express.json());
    const auth = (req, _res, next) => { req.userId = Number(req.get('Test-User')); next(); };
    createP2PLendingRoutes(app, pool, auth);
    createTradingGuildMetrics(app, pool, auth, createRoleGuard(pool));
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}/api/p2p`;
  }, 30000);
  afterAll(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE users, market_vault_ledger RESTART IDENTITY CASCADE');
    lender = (await pool.query("INSERT INTO users (email,password) VALUES ('lender@test.invalid','') RETURNING id")).rows[0].id;
    borrower = (await pool.query("INSERT INTO users (email,password) VALUES ('borrower@test.invalid','') RETURNING id")).rows[0].id;
    await fund(lender, '100000');
  });
  const tx = fn => p2pTransaction(pool, fn);
  async function fund(playerId, amount) {
    await tx(async c => { await lockVaultRows(c, [{ playerId, resource: VAULT_CREDITS }]);
      await vaultCredit(c, playerId, VAULT_CREDITS, dbUnits(amount), 'test_deposit'); });
  }
  async function balance(playerId, field = 'available') {
    const r = (await pool.query(`SELECT ${field}::text AS value FROM market_vault WHERE player_id=$1 AND resource=$2`, [playerId, VAULT_CREDITS])).rows[0];
    return dbUnits(r?.value ?? '0');
  }
  async function offer(extra = {}) {
    return tx(c => createLoanOffer(c, lender, { amount: '1000', interestRate: '0.1', termDays: 365, ...extra }));
  }
  async function api(path, user, body, key = crypto.randomUUID(), version = '2', method = 'POST') {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'Test-User': String(user), 'X-P2P-Version': version, 'Idempotency-Key': key },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  }
  async function ledger() {
    const rows = await pool.query(`SELECT v.* FROM market_vault v LEFT JOIN
      (SELECT player_id,resource,SUM(delta) AS total FROM market_vault_ledger GROUP BY player_id,resource) l
      USING(player_id,resource) WHERE v.available + v.locked <> COALESCE(l.total,0) OR v.available < 0 OR v.locked < 0`);
    expect(rows.rows).toEqual([]);
  }

  it('резервирует предложение, выдаёт деньги и возвращает долг кредитору без его браузера', async () => {
    const o = await offer();
    expect(await balance(lender, 'locked')).toBe(dbUnits('1000'));
    const { loan } = await tx(c => borrowLoan(c, o.id, borrower));
    expect(await balance(borrower)).toBe(dbUnits('990'));
    await fund(borrower, '110');
    await tx(c => payLoan(c, loan.id, borrower, '1100'));
    expect(await balance(lender)).toBe(dbUnits('100099'));
    expect(await balance(lender, 'locked')).toBe(0n);
    expect(await balance(borrower)).toBe(0n);
    await ledger();
  });
  it('отмена и истечение возвращают обеспечение ровно один раз', async () => {
    const o = await offer();
    await tx(c => closeLoanOffer(c, o.id, lender));
    await tx(c => closeLoanOffer(c, o.id, lender));
    const expired = await offer();
    await tx(c => maintainLoans(c, new Date(expired.expires_at).getTime() + 1));
    expect(await balance(lender)).toBe(dbUnits('100000'));
    await ledger();
  });
  it('два заёмщика не получают один и тот же капитал', async () => {
    const o = await offer();
    const second = (await pool.query("INSERT INTO users(email,password) VALUES ('second@test.invalid','') RETURNING id")).rows[0].id;
    const outcomes = await Promise.allSettled([borrower, second].map(id => tx(c => borrowLoan(c, o.id, id))));
    expect(outcomes.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect((await pool.query('SELECT * FROM p2p_loans')).rowCount).toBe(1);
    await ledger();
  });
  it('повтор HTTP с тем же ключом не создаёт второй оффер; старый клиент отклоняется', async () => {
    const key = crypto.randomUUID();
    const data = { amount: '1000', interestRate: 0.1, termDays: 7 };
    const first = await api('/offers', lender, data, key);
    const repeat = await api('/offers', lender, data, key);
    expect(first.body.ok, JSON.stringify(first.body)).toBe(true);
    expect(repeat.body).toEqual(first.body);
    expect(await balance(lender, 'locked')).toBe(dbUnits('1000'));
    expect((await api('/offers', lender, { ...data, amount: '2000' }, key)).status).toBe(409);
    expect((await api('/offers', lender, data, crypto.randomUUID(), '1')).status).toBe(426);
  });
  it('платёж не доверяет рейтингу клиента, отрицательной сумме и повтору запроса', async () => {
    const strict = await offer({ minCreditScore: 800 });
    expect((await api(`/borrow/${strict.id}`, borrower, { creditScore: 850 })).status).toBe(400);
    const o = await offer();
    const { loan } = await tx(c => borrowLoan(c, o.id, borrower));
    expect((await api(`/loans/${loan.id}/pay`, borrower, { amount: '-100' })).status).toBe(400);
    const key = crypto.randomUUID();
    const response = await api(`/loans/${loan.id}/pay`, borrower, { amount: '100' }, key);
    expect(response.body.ok).toBe(true);
    expect((await api(`/loans/${loan.id}/pay`, borrower, { amount: '100' }, key)).body).toEqual(response.body);
    expect(await balance(borrower)).toBe(dbUnits('890'));
    await ledger();
  });
  it('залог блокируется по-настоящему и погашает долг в срок', async () => {
    const o = await offer({ requiresCollateral: true });
    await expect(tx(c => borrowLoan(c, o.id, borrower))).rejects.toThrow('Залог');
    await fund(borrower, '1100');
    const { loan } = await tx(c => borrowLoan(c, o.id, borrower));
    expect(await balance(borrower, 'locked')).toBe(dbUnits('1100'));
    await tx(c => maintainLoans(c, new Date(loan.due_date).getTime() + 1));
    expect(await balance(borrower, 'locked')).toBe(0n);
    expect(await balance(lender)).toBe(dbUnits('100099'));
    await ledger();
  });
  it('дробление платежей не меняет комиссию и не оставляет долг', async () => {
    const { loan } = await tx(async c => borrowLoan(c, (await createLoanOffer(c, lender,
      { amount: '1000', interestRate: '0.1', termDays: 365 })).id, borrower));
    await fund(borrower, '110');
    for (let i = 0; i < 10; i++) await tx(c => payLoan(c, loan.id, borrower, '110'));
    expect(await balance(lender)).toBe(dbUnits('100099'));
    expect((await creditProfile(pool, borrower)).score).toBe(510);
    await ledger();
  });
  it('перенос старых офферов и платежей возвращает средства однократно', async () => {
    for (const table of ['p2p_loan_offers', 'p2p_loans', 'p2p_loan_payments']) await pool.query(`ALTER TABLE ${table} DROP CONSTRAINT ${table}_server_settlement`);
    const old = (await pool.query(`INSERT INTO p2p_loan_offers (lender_id,amount,interest_rate,term_days,expires_at)
      VALUES ($1,1000,0.1,365,NOW()+INTERVAL '1 day') RETURNING id`, [lender])).rows[0];
    const loan = (await pool.query(`INSERT INTO p2p_loans (lender_id,borrower_id,principal,interest_rate,term_days,remaining_balance,due_date)
      VALUES ($1,$2,1000,0.1,365,1000,NOW()+INTERVAL '1 year') RETURNING id`, [lender, borrower])).rows[0];
    await pool.query('INSERT INTO p2p_loan_payments (loan_id,amount,principal_part,interest_part) VALUES ($1,100,90,10)', [loan.id]);
    await initP2PSettlement(pool);
    await initP2PSettlement(pool);
    expect(await balance(lender)).toBe(dbUnits('101099'));
    expect((await pool.query('SELECT status FROM p2p_loan_offers WHERE id=$1', [old.id])).rows[0].status).toBe('cancelled');
    // Старый процесс тоже не обходит защиту прямой записью в БД.
    await expect(pool.query(`INSERT INTO p2p_loan_offers (lender_id,amount,interest_rate,term_days,expires_at)
      VALUES ($1,1000,0.1,7,NOW())`, [lender])).rejects.toThrow();
    await ledger();
  });
  it('гильдия выдаёт заём и публикует запрос с покрытым возвратом', async () => {
    const now = Date.now();
    const guildId = await initTradingGuild(pool, now);
    await stepTradingGuild(pool, { now, lendingEnabled: true });
    const guild = (await pool.query('SELECT * FROM trading_guild_state WHERE guild_id=$1', [guildId])).rows[0];
    const secured = (await guildOffers(guild.player_id)).find(o => o.requires_collateral);
    await fund(borrower, '5000');
    await tx(c => borrowLoan(c, secured.id, borrower, now));
    const later = now + 4 * 3600000;
    await stepTradingGuild(pool, { now: later, lendingEnabled: true });
    const request = (await pool.query("SELECT * FROM p2p_loan_requests WHERE status='open'")).rows[0];
    expect(request).toBeDefined();
    await expect(tx(c => fundLoanRequest(c, request.id, borrower, later))).rejects.toThrow();
    const results = await Promise.allSettled([1,2].map(() => tx(c => fundLoanRequest(c, request.id, lender, later))));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const funded = results.find(r => r.status === 'fulfilled').value.loan;
    expect(dbUnits(funded.guarantee_credits)).toBe(dbUnits(funded.remaining_balance));
    await stepTradingGuild(pool, { now: later + STEP_MS, enabled: false, lendingEnabled: false });
    const before = await balance(lender);
    await tx(c => maintainLoans(c, new Date(funded.due_date).getTime() + 1));
    expect(await balance(lender)).toBeGreaterThan(before + dbUnits('2000'));
    expect((await pool.query('SELECT remaining_balance::text AS amount FROM p2p_loans WHERE id=$1',[funded.id])).rows[0].amount).toBe('0');
    await ledger();
  });

  async function guildOffers(playerId) {
    return (await pool.query("SELECT * FROM p2p_loan_offers WHERE lender_id=$1 AND status='open' ORDER BY requires_collateral", [playerId])).rows;
  }
  async function guildPlayer() { return (await pool.query('SELECT player_id FROM trading_guild_state')).rows[0].player_id; }

  it('новый аккаунт не получает деньги гильдии без залога, но может заработать рейтинг (аудит, п. 39)', async () => {
    let now = Date.now();
    await initTradingGuild(pool, now);
    await stepTradingGuild(pool, { now, lendingEnabled: true });
    const guild = await guildPlayer();
    const [unsecured, secured] = await guildOffers(guild);
    expect(secured.requires_collateral).toBe(true);
    await expect(tx(c => borrowLoan(c, unsecured.id, borrower, now))).rejects.toThrow('Требуется рейтинг');
    await expect(tx(c => borrowLoan(c, secured.id, borrower, now))).rejects.toThrow('Залог');
    expect(await balance(borrower)).toBe(0n);

    // Три погашенных займа под залог открывают заём без залога.
    await fund(borrower, '5000');
    for (let i = 0; i < 3; i++) {
      const offerNow = (await guildOffers(guild)).find(o => o.requires_collateral);
      const { loan } = await tx(c => borrowLoan(c, offerNow.id, borrower, now));
      await tx(c => payLoan(c, loan.id, borrower, '3000'));
      now += STEP_MS;
      await stepTradingGuild(pool, { now, lendingEnabled: true });
    }
    const open = (await guildOffers(guild)).find(o => !o.requires_collateral);
    await expect(tx(c => borrowLoan(c, open.id, borrower, now))).resolves.toBeTruthy();
    await ledger();
  });

  it('старое предложение гильдии без порога закрывается на ближайшем шаге (аудит, п. 39)', async () => {
    const now = Date.now();
    await initTradingGuild(pool, now);
    const guild = await guildPlayer();
    const old = await tx(c => createLoanOffer(c, guild, { amount: '2000', interestRate: '0.24', termDays: 7, minCreditScore: 500 }, now));
    await stepTradingGuild(pool, { now, lendingEnabled: true });
    const offers = await guildOffers(guild);
    expect(offers.map(o => o.id)).not.toContain(old.id);
    expect(offers).toHaveLength(2);
    // Повторный шаг не плодит и не пересоздаёт предложения.
    await stepTradingGuild(pool, { now: now + STEP_MS, lendingEnabled: true });
    expect((await guildOffers(guild)).map(o => o.id)).toEqual(offers.map(o => o.id));
    await ledger();
  });

  it('шесть одновременных платежей не списывают больше долга, сумма кредитов сходится', async () => {
    const o = await offer();
    const { loan } = await tx(c => borrowLoan(c, o.id, borrower));
    await fund(borrower, '5000');
    const all = async () => {
      const r = (await pool.query(`SELECT (SELECT SUM(available + locked) FROM market_vault WHERE resource = $1)::text AS held,
        (SELECT COALESCE(-SUM(delta), 0) FROM market_vault_ledger WHERE reason = 'p2p_fee')::text AS fees`, [VAULT_CREDITS])).rows[0];
      return dbUnits(r.held) + dbUnits(r.fees);
    };
    const before = await all();
    const had = await balance(borrower);
    const answers = await Promise.all(Array.from({ length: 6 }, () => api(`/loans/${loan.id}/pay`, borrower, { amount: '300.333333' })));
    expect(answers.map(a => a.status)).toEqual(Array(6).fill(200));
    expect(had - await balance(borrower)).toBe(dbUnits(loan.remaining_balance));
    expect((await pool.query('SELECT status, remaining_balance::text AS left FROM p2p_loans WHERE id = $1', [loan.id])).rows[0]).toEqual({ status: 'paid', left: '0' });
    expect(await all()).toBe(before);
    await ledger();
  });

  it('повторный старт на готовой базе не ждёт чужого долгого чтения таблиц займов (аудит, п. 178)', async () => {
    // Ровно то, что держит ночной pg_dump: ACCESS SHARE до конца своей транзакции.
    const dump = new pg.Client({ connectionString: url, options: `-c search_path=${schema}` });
    await dump.connect();
    let start;
    try {
      await dump.query('BEGIN');
      await dump.query('LOCK TABLE p2p_loan_offers, p2p_loans, p2p_loan_payments IN ACCESS SHARE MODE');
      start = initP2PLendingTables(pool);
      start.catch(() => {});
      const outcome = await Promise.race([
        start.then(() => 'запустился'),
        new Promise(resolve => setTimeout(() => resolve('ждёт'), 1500)),
      ]);
      expect(outcome).toBe('запустился');
    } finally {
      await dump.end();
      await start?.catch(() => {});
    }
  }, 20000);

  it('пропавшее ограничение — признак незавершённого переноса: старт выполняет его заново (аудит, п. 178)', async () => {
    await pool.query('ALTER TABLE p2p_loan_payments DROP CONSTRAINT p2p_loan_payments_server_settlement');
    await initP2PSettlement(pool);
    const names = (await pool.query(`SELECT conname FROM pg_constraint WHERE conrelid = 'p2p_loan_payments'::regclass
      AND conname = 'p2p_loan_payments_server_settlement'`)).rows;
    expect(names).toHaveLength(1);
  });

  it('занятая биржа отвечает 503 и по-русски, а кривой запрос — 400 (аудит, пп. 115 и 179)', async () => {
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await acquireMarketLock(holder);
      const busy = await api('/offers', lender, { amount: '1000', interestRate: '0.1', termDays: 30 });
      expect(busy.status).toBe(503);
      expect(busy.body.error).toMatch(/занят/i);
    } finally { await holder.query('ROLLBACK'); holder.release(); }
    expect((await api('/offers', lender, undefined)).status).toBe(400);
    for (const query of ['minTerm=1.5', 'minCreditScore=1e30', 'minAmount=abc', 'maxAmount=1&maxAmount=2']) {
      const response = await fetch(`${base}/offers?${query}`);
      expect([query, response.status < 500]).toEqual([query, true]);
    }
  }, 15000);

  /** Уведомления игрока: заголовок, текст и куда ведёт. */
  const notices = async (playerId) => (await pool.query(
    'SELECT tone, title, message, link FROM player_notices WHERE player_id = $1 ORDER BY id', [playerId])).rows;

  it('кредитор узнаёт, что заём взяли, вернули часть и закрыли; мелочь его не тревожит (bigplan 77)', async () => {
    const o = await offer({ amount: '20000', termDays: 7 });
    const pushed = [];
    const real = realtimeHub.sendToUser;
    realtimeHub.sendToUser = (id, event, data) => { pushed.push([id, event, data.title]); };
    try {
      const { loan } = await tx(c => borrowLoan(c, o.id, borrower));
      await fund(borrower, '1000');
      await tx(c => payLoan(c, loan.id, borrower, '0.5'));
      await tx(c => payLoan(c, loan.id, borrower, '5000'));
      await tx(c => payLoan(c, loan.id, borrower, '100000')).catch(() => {});
      await fund(borrower, '20000');
      await tx(c => payLoan(c, loan.id, borrower, '100000'));
    } finally { realtimeHub.sendToUser = real; }
    const told = await notices(lender);
    expect(told.map(n => n.title)).toEqual(['Ваш заём взяли: 20.00K ₡', 'Часть займа вернули: 5.00K ₡', 'Заём вернули: 15.04K ₡']);
    expect(told[0].message).toBe('Заёмщик — Игрок. Вернёт 20.04K ₡ за 7 дней, залога нет.');
    expect(told[0].link).toEqual({ to: 'finance', tab: 'loans', loans: 'lent' });
    // Почта, даже её начало, другим игрокам не уходит.
    expect(JSON.stringify(told)).not.toMatch(/borrower|test\.invalid/);
    expect(pushed).toEqual(told.map(n => [lender, 'player.notice', n.title]));
    expect(await notices(borrower)).toEqual([]);
  });

  it('уведомление откатившейся сделки не остаётся и не уходит с чужой сделкой (bigplan 77)', async () => {
    const first = await offer({ termDays: 7 });
    const second = await offer({ termDays: 7 });
    const pushed = [];
    const real = realtimeHub.sendToUser;
    realtimeHub.sendToUser = (_id, _event, data) => { pushed.push(data.title); };
    try {
      await expect(tx(async c => { await borrowLoan(c, first.id, borrower); throw new Error('сорвалось'); })).rejects.toThrow('сорвалось');
      expect(pushed).toEqual([]);
      // Соединение вернулось в пул: следующая сделка, скорее всего, пойдёт по нему же.
      for (let i = 0; i < 8; i++) await tx(c => c.query('SELECT 1'));
      await tx(c => borrowLoan(c, second.id, borrower));
    } finally { realtimeHub.sendToUser = real; }
    expect(pushed).toHaveLength(1);
    expect(await notices(lender)).toHaveLength(1);
  });

  it('о сроке и просрочке говорят по одному разу, обеим сторонам (bigplan 77)', async () => {
    const o = await offer({ termDays: 7 });
    const { loan } = await tx(c => borrowLoan(c, o.id, borrower));
    const due = new Date(loan.due_date).getTime();
    const HOUR = 3600000;
    await tx(c => maintainLoans(c, due - 25 * HOUR));
    expect(await notices(borrower)).toEqual([]);
    for (const at of [due - 23 * HOUR, due - 22 * HOUR]) await tx(c => maintainLoans(c, at));
    expect((await notices(borrower)).map(n => n.title)).toEqual(['Скоро срок займа: 1.00K ₡']);
    for (const at of [due + 1, due + HOUR, due + 40 * 24 * HOUR]) await tx(c => maintainLoans(c, at));
    const told = await notices(borrower);
    expect(told.map(n => n.title)).toEqual(['Скоро срок займа: 1.00K ₡', 'Заём просрочен: 1.00K ₡']);
    expect(told[1]).toMatchObject({ tone: 'warning', link: { to: 'finance', tab: 'loans', loans: 'players' } });
    expect((await notices(lender)).map(n => n.title)).toEqual(['Ваш заём взяли: 1.00K ₡', 'Вам не вернули заём в срок: 1.00K ₡']);
  });

  it('заём на день не пугает сроком в минуту выдачи (bigplan 77)', async () => {
    const o = await offer({ termDays: 1 });
    const { loan } = await tx(c => borrowLoan(c, o.id, borrower));
    const due = new Date(loan.due_date).getTime();
    await tx(c => maintainLoans(c, due - 20 * 3600000));
    expect(await notices(borrower)).toEqual([]);
    await tx(c => maintainLoans(c, due - 11 * 3600000));
    expect(await notices(borrower)).toHaveLength(1);
  });

  it('взыскание залога в срок и закрытое по сроку предложение не молчат (bigplan 77)', async () => {
    const o = await offer({ requiresCollateral: true });
    await fund(borrower, '1100');
    const { loan } = await tx(c => borrowLoan(c, o.id, borrower));
    const stale = await offer();
    await tx(c => maintainLoans(c, new Date(loan.due_date).getTime() + 1));
    expect((await notices(borrower)).map(n => n.title)).toEqual(['Заём закрыт из залога: 1.10K ₡']);
    const lent = await notices(lender);
    expect(lent.map(n => n.title)).toEqual(['Ваш заём взяли: 1.00K ₡', 'Ваш заём никто не взял: 1.00K ₡', 'Заём вернули: 1.10K ₡']);
    expect(lent[2].message).toContain('списан из залога');
    expect((await pool.query('SELECT status FROM p2p_loan_offers WHERE id = $1', [stale.id])).rows[0].status).toBe('expired');
  });

  it('отмена уже взятого предложения — отказ, а не «деньги вернулись» (bigplan 77)', async () => {
    const o = await offer();
    await tx(c => borrowLoan(c, o.id, borrower));
    const answer = await api(`/offers/${o.id}`, lender, undefined, undefined, '2', 'DELETE');
    expect(answer.status).toBe(400);
    expect(answer.body.error).toContain('уже взяли');
    expect(await balance(lender)).toBe(dbUnits('99000'));
    await ledger();
  });

  it('долг закрывается из своего залога до срока; без полного залога — отказ (bigplan 77)', async () => {
    const o = await offer({ requiresCollateral: true });
    await fund(borrower, '1100');
    const { loan } = await tx(c => borrowLoan(c, o.id, borrower));
    await tx(c => payLoan(c, loan.id, borrower, '100'));
    const free = await balance(borrower);
    expect((await api(`/loans/${loan.id}/pay-collateral`, lender, {})).status).toBe(400);
    const answer = await api(`/loans/${loan.id}/pay-collateral`, borrower, {});
    expect(answer.body).toMatchObject({ ok: true, payment: { isFullyPaid: true, amount: '1000' } });
    // Из залога 1100 ушло 1000, остальное снова свободно; со счёта сейфа не взято ничего.
    expect(await balance(borrower)).toBe(free + dbUnits('100'));
    expect(await balance(borrower, 'locked')).toBe(0n);
    expect((await api(`/loans/${loan.id}/pay-collateral`, borrower, {})).status).toBe(400);

    const bare = await offer();
    const { loan: second } = await tx(c => borrowLoan(c, bare.id, borrower));
    expect((await api(`/loans/${second.id}/pay-collateral`, borrower, {})).body.error).toContain('Залога не хватает');
    await ledger();
  });

  it('кредитный выключатель срабатывает сразу и сохраняет торговые ордеры', async () => {
    const now = Date.now();
    await initTradingGuild(pool, now);
    await stepTradingGuild(pool, { now, lendingEnabled: true });
    const before = (await pool.query("SELECT id FROM market_orders WHERE status = 'open' ORDER BY id")).rows;
    await stepTradingGuild(pool, { now: now + 1000, lendingEnabled: false });
    expect((await pool.query("SELECT id FROM market_orders WHERE status = 'open' ORDER BY id")).rows).toEqual(before);
    expect((await pool.query("SELECT * FROM p2p_loan_offers WHERE status = 'open'")).rows).toEqual([]);
    expect((await pool.query('SELECT unallocated::text AS amount FROM p2p_guarantee_funds')).rows[0].amount).toBe('0');
    await ledger();
  });

  it('гильдия сама принимает подходящий оффер игрока, дорогой остаётся открытым', async () => {
    const now = Date.now();
    await initTradingGuild(pool, now);
    await stepTradingGuild(pool, { now, lendingEnabled: true });
    const expensive = await offer({ interestRate: '0.4', termDays: 7 });
    const affordable = await offer({ interestRate: '0.1', termDays: 7 });
    await stepTradingGuild(pool, { now: now + 4 * 3600000, lendingEnabled: true });
    const statuses = (await pool.query('SELECT id,status FROM p2p_loan_offers WHERE id=ANY($1::uuid[])', [[expensive.id, affordable.id]])).rows;
    expect(statuses.find(r => r.id === expensive.id).status).toBe('open');
    expect(statuses.find(r => r.id === affordable.id).status).toBe('active');
    await ledger();
  });

  it('метрики гильдии доступны только сотрудникам', async () => {
    await initTradingGuild(pool);
    const endpoint = base.replace('/api/p2p', '/api/admin/trading-guild');
    expect((await fetch(endpoint, { headers: { 'Test-User': String(lender) } })).status).toBe(403);
    await pool.query("UPDATE users SET role='admin' WHERE id=$1", [lender]);
    const result = await (await fetch(endpoint, { headers: { 'Test-User': String(lender) } })).json();
    expect(result.ok).toBe(true);
    expect(result.guild.balances).toHaveLength(5);
    expect(result.guild.loans.debt).toBe('0');
  });
});
