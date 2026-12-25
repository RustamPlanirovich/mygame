/** Предложения и займы. Денежные операции выполняет общий серверный сервис. */
import { isUuid, isBusyError, isUnavailableError } from './market-vault.js';
import { initNoticeTables } from './notices.js';
import { playerNameSql } from './player-names.js';
import { initP2PSettlement, p2pTransaction, createLoanOffer, closeLoanOffer, borrowLoan,
  payLoan, payLoanFromCollateral, maintainLoans, creditProfile, fundLoanRequest } from './p2p-service.js';

export async function initP2PLendingTables(pool) {
  // Расчёт займа пишет уведомления своей транзакцией: без таблицы не прошёл бы сам расчёт (bigplan 77).
  await initNoticeTables(pool);
  // Таблица офферов (предложений кредитов)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS p2p_loan_offers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      lender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount DECIMAL NOT NULL CHECK (amount >= 1000 AND amount <= 10000000),
      interest_rate DECIMAL NOT NULL CHECK (interest_rate >= 0.01 AND interest_rate <= 0.50),
      term_days INTEGER NOT NULL CHECK (term_days >= 1 AND term_days <= 365),
      min_credit_score INTEGER DEFAULT 300 CHECK (min_credit_score >= 300 AND min_credit_score <= 850),
      requires_collateral BOOLEAN DEFAULT false,
      status VARCHAR(20) DEFAULT 'open' CHECK (status IN ('open', 'active', 'cancelled', 'expired')),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL
    );
  `);

  // Таблица активных P2P кредитов
  await pool.query(`
    CREATE TABLE IF NOT EXISTS p2p_loans (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      offer_id UUID REFERENCES p2p_loan_offers(id),
      lender_id INTEGER NOT NULL REFERENCES users(id),
      borrower_id INTEGER NOT NULL REFERENCES users(id),
      principal DECIMAL NOT NULL,
      interest_rate DECIMAL NOT NULL,
      term_days INTEGER NOT NULL,
      remaining_balance DECIMAL NOT NULL,
      status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'paid', 'defaulted')),
      start_date TIMESTAMPTZ DEFAULT NOW(),
      due_date TIMESTAMPTZ NOT NULL,
      interest_paid DECIMAL DEFAULT 0,
      last_payment_date TIMESTAMPTZ,
      days_overdue INTEGER DEFAULT 0
    );
  `);

  // Таблица платежей по P2P кредитам
  await pool.query(`
    CREATE TABLE IF NOT EXISTS p2p_loan_payments (
      id SERIAL PRIMARY KEY,
      loan_id UUID NOT NULL REFERENCES p2p_loans(id) ON DELETE CASCADE,
      amount DECIMAL NOT NULL,
      principal_part DECIMAL NOT NULL,
      interest_part DECIMAL NOT NULL,
      paid_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Индексы
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_p2p_offers_status ON p2p_loan_offers(status);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_p2p_offers_lender ON p2p_loan_offers(lender_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_p2p_loans_lender ON p2p_loans(lender_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_p2p_loans_borrower ON p2p_loans(borrower_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_p2p_loans_status ON p2p_loans(status);`);
  await initP2PSettlement(pool);
}

export function offerDTO(row) {
  return { id: row.id, lenderId: String(row.lender_id), lenderName: row.lender_name,
    amount: String(row.amount), interestRate: Number(row.interest_rate), termDays: row.term_days,
    minCreditScore: row.min_credit_score, requiresCollateral: row.requires_collateral,
    status: row.status, createdAt: new Date(row.created_at).getTime(), expiresAt: new Date(row.expires_at).getTime() };
}

export function loanDTO(row) {
  return { id: row.id, offerId: row.offer_id, lenderId: String(row.lender_id), borrowerId: String(row.borrower_id),
    lenderName: row.lender_name, borrowerName: row.borrower_name, principal: String(row.principal),
    interestRate: Number(row.interest_rate), termDays: row.term_days, remainingBalance: String(row.remaining_balance),
    status: row.status, startDate: new Date(row.start_date).getTime(), dueDate: new Date(row.due_date).getTime(),
    interestPaid: String(row.interest_paid), daysOverdue: row.days_overdue,
    collateralCredits: String(row.collateral_credits), repaymentFeeMode: row.fee_mode };
}

export function createP2PLendingRoutes(app, pool, authMiddleware) {
  // Старый интерфейс сам начисляет деньги. Он обязан обновиться до любой новой мутации.
  app.use('/api/p2p', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.get('X-P2P-Version') !== '2') {
      return res.status(426).json({ ok: false, error: 'Обновите страницу: расчёты кредитов перенесены в сейф биржи.' });
    }
    next();
  });
  const failure = (res, error) => {
    // Очередь биржи полна или лок не дождались — это «повторите», а не поломка (аудит 12.2026, п. 115).
    if (isBusyError(error) || isUnavailableError(error)) {
      return res.status(503).json({ ok: false, error: 'Биржа сейчас занята. Повторите через несколько секунд.' });
    }
    // Класс 22 у PostgreSQL — «негодные данные»: виноват запрос, а не сервер (п. 179).
    if (/^22/.test(error.code ?? '')) {
      return res.status(400).json({ ok: false, error: 'Некорректные данные запроса.' });
    }
    if (!error.status) console.error('[p2p]', error.message);
    res.status(error.status ?? 500).json({ ok: false, error: error.status ? error.message : 'Не удалось выполнить кредитную операцию.' });
  };
  const read = fn => async (req, res) => { try { res.json({ ok: true, ...await fn(req) }); } catch (e) { failure(res, e); } };
  const mutate = fn => async (req, res) => {
    const key = req.get('Idempotency-Key');
    if (!isUuid(key) || Object.values(req.params).some(id => !isUuid(id))) {
      return res.status(400).json({ ok: false, error: 'Некорректный идентификатор запроса.' });
    }
    try {
      if (JSON.stringify(req.body ?? {}).length > 4096) throw Object.assign(new Error('Слишком большой запрос.'), { status: 400 });
      const output = await p2pTransaction(pool, async client => {
        const operation = `${req.method}:${req.path}`;
        const payload = req.body ?? {};
        const existing = await client.query('SELECT * FROM p2p_operations WHERE player_id = $1 AND key = $2', [req.userId, key]);
        if (existing.rowCount) {
          const old = existing.rows[0];
          const same = await client.query('SELECT $1::jsonb = $2::jsonb AS same', [JSON.stringify(payload), JSON.stringify(old.payload)]);
          if (old.operation !== operation || !same.rows[0].same) throw Object.assign(new Error('Идентификатор уже использован для другой операции.'), { status: 409 });
          return old.result;
        }
        const result = { ok: true, ...await fn(client, req) };
        await client.query('INSERT INTO p2p_operations (player_id, key, operation, payload, result) VALUES ($1,$2,$3,$4,$5)',
          [req.userId, key, operation, JSON.stringify(payload), JSON.stringify(result)]);
        return result;
      });
      res.json(output);
    } catch (error) { failure(res, error); }
  };

  app.get('/api/p2p/offers', read(async req => {
    const params = [];
    let where = "o.status = 'open' AND o.expires_at > NOW() AND o.settlement_version = 2";
    for (const [field, column, comparison] of [
      ['minAmount','amount','>='], ['maxAmount','amount','<='], ['maxRate','interest_rate','<='],
      ['minTerm','term_days','>='], ['maxTerm','term_days','<='], ['minCreditScore','min_credit_score','<='],
    ]) {
      if (req.query[field] === undefined) continue;
      const value = Number(req.query[field]);
      if (!Number.isFinite(value)) throw Object.assign(new Error('Некорректный фильтр.'), { status: 400 });
      // ::numeric — иначе тип берётся от столбца, и дробь в целочисленном фильтре роняет запрос.
      params.push(value); where += ` AND o.${column} ${comparison} $${params.length}::numeric`;
    }
    const result = await pool.query(`SELECT o.*, ${playerNameSql('u')} AS lender_name
      FROM p2p_loan_offers o JOIN users u ON u.id = o.lender_id WHERE ${where}
      ORDER BY o.interest_rate, o.created_at LIMIT 100`, params);
    return { offers: result.rows.map(offerDTO) };
  }));
  app.get('/api/p2p/my/profile', authMiddleware, read(async req => ({ profile: await creditProfile(pool, req.userId) })));
  app.get('/api/p2p/my/offers', authMiddleware, read(async req => ({ offers: (await pool.query(
    'SELECT * FROM p2p_loan_offers WHERE lender_id = $1 ORDER BY created_at DESC LIMIT 200', [req.userId])).rows.map(offerDTO) })));
  for (const side of ['lender', 'borrower']) {
    app.get(`/api/p2p/my/loans-as-${side}`, authMiddleware, read(async req => ({ loans: (await pool.query(
      `SELECT l.*, ${playerNameSql('a')} AS lender_name, ${playerNameSql('b')} AS borrower_name
       FROM p2p_loans l JOIN users a ON a.id = l.lender_id JOIN users b ON b.id = l.borrower_id
       WHERE l.${side}_id = $1 ORDER BY l.start_date DESC LIMIT 200`, [req.userId])).rows.map(loanDTO) })));
  }
  app.post('/api/p2p/offers', authMiddleware, mutate(async (client, req) => ({ offer: offerDTO(await createLoanOffer(client, req.userId, req.body ?? {})) })));
  app.delete('/api/p2p/offers/:id', authMiddleware, mutate(async (client, req) => {
    await closeLoanOffer(client, req.params.id, req.userId); return {};
  }));
  app.post('/api/p2p/borrow/:id', authMiddleware, mutate(async (client, req) => {
    const result = await borrowLoan(client, req.params.id, req.userId);
    return { loan: loanDTO(result.loan), amountReceived: result.amountReceived };
  }));
  app.post('/api/p2p/loans/:id/pay', authMiddleware, mutate(async (client, req) => ({ payment: await payLoan(client, req.params.id, req.userId, req.body?.amount) })));
  app.post('/api/p2p/loans/:id/pay-collateral', authMiddleware, mutate(async (client, req) => ({ payment: await payLoanFromCollateral(client, req.params.id, req.userId) })));

  app.get('/api/p2p/requests', read(async () => {
    const rows = await pool.query(`SELECT r.*, ${playerNameSql('u')} AS borrower_name
      FROM p2p_loan_requests r JOIN users u ON u.id = r.borrower_id
      WHERE r.status = 'open' AND r.expires_at > NOW() ORDER BY r.created_at LIMIT 100`);
    return { requests: rows.rows.map(r => ({ id: r.id, borrowerName: r.borrower_name, amount: String(r.amount),
      interestRate: Number(r.interest_rate), termDays: r.term_days, purpose: r.purpose, expiresAt: new Date(r.expires_at).getTime() })) };
  }));
  app.post('/api/p2p/requests/:id/fund', authMiddleware, mutate(async (client, req) => {
    const result = await fundLoanRequest(client, req.params.id, req.userId);
    return { loan: loanDTO(result.loan) };
  }));
  app.get('/api/p2p/stats', read(async () => {
    const offers = (await pool.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(amount),0)::text AS amount,
      COALESCE(AVG(interest_rate),0)::text AS rate FROM p2p_loan_offers WHERE status = 'open' AND expires_at > NOW()`)).rows[0];
    const loans = (await pool.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(principal),0)::text AS volume,
      COUNT(*) FILTER(WHERE status='active')::int AS active, COUNT(*) FILTER(WHERE status='paid')::int AS paid,
      COUNT(*) FILTER(WHERE status='defaulted')::int AS defaults FROM p2p_loans`)).rows[0];
    return { stats: { openOffers: offers.n, availableAmount: offers.amount, averageRate: Number(offers.rate),
      totalLoans: loans.n, activeLoans: loans.active, paidLoans: loans.paid, defaultedLoans: loans.defaults, totalVolume: loans.volume } };
  }));
}

let timer;
let running;
export async function startP2PMaintenance(pool) {
  const tick = () => {
    if (running) return running;
    running = p2pTransaction(pool, client => maintainLoans(client)).catch(error => console.error('[p2p] обслуживание:', error.message))
      .finally(() => { running = null; });
    return running;
  };
  await tick();
  clearInterval(timer);
  timer = setInterval(tick, 60_000);
  timer.unref();
}
export async function stopP2PMaintenance() { clearInterval(timer); await running; }
