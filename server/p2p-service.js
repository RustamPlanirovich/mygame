/** Серверный расчёт займов: деньги, долг и повтор запроса фиксируются одной транзакцией. */
import { beginTx, acquireMarketLock, lockVaultRows, vaultBalance, vaultLock, vaultUnlock,
  vaultSpendLocked, vaultCredit, vaultDebit, dbUnits, fromUnits, readPositiveAmount,
  feeUnits, VAULT_CREDITS } from './market-vault.js';
import { initLoanNotices, noteDueLoans, noteLoanPaid, noteLoanTaken, noteOfferExpired, pushLoanNotices } from './p2p-notices.js';

const U = dbUnits;
const DAY = 86400000;
const min = (a, b) => a < b ? a : b;
export const p2pError = message => Object.assign(new Error(message), { status: 400 });

export async function p2pTransaction(pool, action) {
  const client = await beginTx(pool);
  try {
    await acquireMarketLock(client);
    const result = await action(client);
    await client.query('COMMIT');
    await pushLoanNotices(client);
    return result;
  } catch (error) {
    // Сбой самого отката (соединение оборвалось) не должен подменить настоящую причину.
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

export function loanTerms(amount, interestRate, termDays) {
  const principal = readPositiveAmount(amount);
  const rate = readPositiveAmount(interestRate);
  if (principal === null || principal < U('1000') || principal > U('10000000')) throw p2pError('Сумма займа: от 1 000 до 10 000 000.');
  if (rate === null || rate < U('0.01') || rate > U('0.50')) throw p2pError('Годовая ставка: от 1% до 50%.');
  if (!Number.isInteger(termDays) || termDays < 1 || termDays > 365) throw p2pError('Срок: целое число от 1 до 365 дней.');
  // Проценты округляются вверх до миллионной кредита; выплата не оставляет недоступную пыль.
  const denominator = U('1') * 365n * 1000000n;
  const interest = ((principal * rate * BigInt(termDays) + denominator - 1n) / denominator) * 1000000n;
  return { principal, rate, interest, total: principal + interest };
}

export async function creditProfile(client, playerId) {
  const result = await client.query(`SELECT
    COUNT(*) FILTER (WHERE status = 'paid')::int AS paid,
    COUNT(*) FILTER (WHERE status = 'defaulted')::int AS defaults,
    COUNT(*) FILTER (WHERE remaining_balance > 0 AND (due_date < NOW() OR status = 'defaulted'))::int AS overdue,
    COUNT(*) FILTER (WHERE remaining_balance > 0 AND status IN ('active', 'defaulted'))::int AS active
    FROM p2p_loans WHERE borrower_id = $1`, [playerId]);
  const r = result.rows[0];
  return { score: Math.max(300, Math.min(850, 500 + r.paid * 10 - r.defaults * 100 - r.overdue * 75)),
    active: r.active, overdue: r.overdue };
}

/** Предложение живого игрока, которое подошло бы служебному заёмщику; null — такого нет. */
export async function findPlayerOffer(client, borrowerId, { maxAmount, maxRate, maxDays }, now = Date.now()) {
  const { score } = await creditProfile(client, borrowerId);
  const found = await client.query(`SELECT o.id, o.amount::text AS amount, o.interest_rate::text AS interest_rate, o.term_days
      FROM p2p_loan_offers o JOIN users u ON u.id = o.lender_id
    WHERE o.status = 'open' AND o.settlement_version = 2 AND NOT u.service_account AND o.expires_at > $1
      AND o.amount BETWEEN 1000 AND $4::numeric AND o.interest_rate <= $5::numeric AND o.term_days BETWEEN 1 AND $6
      AND o.min_credit_score <= $3
      AND NOT EXISTS (SELECT 1 FROM p2p_loans l WHERE l.lender_id = $2 AND l.borrower_id = o.lender_id AND l.remaining_balance > 0)
      AND (SELECT COUNT(*) FROM p2p_loans l WHERE l.lender_id = o.lender_id AND l.status = 'active') < 20
    ORDER BY o.interest_rate, o.created_at LIMIT 1`, [new Date(now), borrowerId, score, maxAmount, maxRate, maxDays]);
  return found.rows[0] ?? null;
}

async function cashRows(client, ids) {
  return lockVaultRows(client, ids.map(playerId => ({ playerId, resource: VAULT_CREDITS })));
}

export async function createLoanOffer(client, lenderId, input, now = Date.now()) {
  const terms = loanTerms(input.amount, input.interestRate, input.termDays);
  const score = input.minCreditScore ?? 300;
  if (!Number.isInteger(score) || score < 300 || score > 850) throw p2pError('Рейтинг: целое число от 300 до 850.');
  // Залог — реальные кредиты в сейфе, покрывающие полную сумму долга. Условия видны до принятия.
  if (input.requiresCollateral !== undefined && typeof input.requiresCollateral !== 'boolean') throw p2pError('Некорректное условие залога.');
  const count = await client.query("SELECT COUNT(*)::int AS n FROM p2p_loan_offers WHERE lender_id = $1 AND status = 'open'", [lenderId]);
  if (count.rows[0].n >= 10) throw p2pError('Достигнут лимит 10 открытых предложений.');
  const locked = await cashRows(client, [lenderId]);
  if (vaultBalance(locked, lenderId, VAULT_CREDITS).availableU < terms.principal) throw p2pError('Недостаточно кредитов в сейфе биржи.');
  const result = await client.query(`INSERT INTO p2p_loan_offers
    (lender_id, amount, interest_rate, term_days, min_credit_score, requires_collateral, expires_at, settlement_version, escrow_credits)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 2, $2) RETURNING *`,
    [lenderId, fromUnits(terms.principal), fromUnits(terms.rate), input.termDays, score, input.requiresCollateral ?? false, new Date(now + 7 * DAY)]);
  const offer = result.rows[0];
  await vaultLock(client, lenderId, VAULT_CREDITS, terms.principal, 'p2p_offer_reserve', offer.id);
  return offer;
}

export async function closeLoanOffer(client, id, lenderId, status = 'cancelled') {
  const result = await client.query("SELECT * FROM p2p_loan_offers WHERE id = $1 AND lender_id = $2 FOR UPDATE", [id, lenderId]);
  const offer = result.rows[0];
  if (!offer) throw p2pError('Предложение не найдено.');
  // «Отменено, деньги вернулись» о предложении, которое уже взяли, — неправда: деньги у заёмщика (bigplan 77).
  if (offer.status === 'active') throw p2pError('Этот заём уже взяли: он в списке «Вам должны», деньги у заёмщика.');
  if (offer.status !== 'open') return;
  await cashRows(client, [lenderId]);
  if (U(offer.escrow_credits) > 0n) await vaultUnlock(client, lenderId, VAULT_CREDITS, U(offer.escrow_credits), 'p2p_offer_release', id);
  await client.query('UPDATE p2p_loan_offers SET status = $2, escrow_credits = 0 WHERE id = $1', [id, status]);
  if (status === 'expired') await noteOfferExpired(client, offer);
}

/** @param {{ requested?: boolean }} [options] `requested` — кредитор сам ответил на просьбу: сообщать ему не о чем. */
export async function borrowLoan(client, offerId, borrowerId, now = Date.now(), { requested = false } = {}) {
  const result = await client.query("SELECT * FROM p2p_loan_offers WHERE id = $1 AND status = 'open' AND settlement_version = 2 AND expires_at > $2 FOR UPDATE", [offerId, new Date(now)]);
  const offer = result.rows[0];
  if (!offer) throw p2pError('Предложение уже закрыто или истекло.');
  if (offer.lender_id === borrowerId) throw p2pError('Нельзя взять кредит у себя.');
  const profile = await creditProfile(client, borrowerId);
  if (profile.overdue) throw p2pError('Сначала погасите просроченные займы.');
  if (profile.active >= 5) throw p2pError('Достигнут лимит пяти займов.');
  if (profile.score < offer.min_credit_score) throw p2pError(`Требуется рейтинг ${offer.min_credit_score}.`);
  const lenders = await client.query("SELECT COUNT(*)::int AS n FROM p2p_loans WHERE lender_id = $1 AND status = 'active'", [offer.lender_id]);
  if (lenders.rows[0].n >= 20) throw p2pError('У кредитора уже 20 активных займов.');
  const terms = loanTerms(offer.amount, offer.interest_rate, offer.term_days);
  if (U(offer.escrow_credits) !== terms.principal) throw p2pError('Предложение не обеспечено средствами.');
  const accounts = await client.query('SELECT id, service_account FROM users WHERE id = ANY($1::int[])', [[borrowerId, offer.lender_id]]);
  const borrowerService = accounts.rows.some(r => r.id === borrowerId && r.service_account);
  const lenderService = accounts.rows.some(r => r.id === offer.lender_id && r.service_account);
  // Запрет двустороннего круга с гильдией: заёмные средства не возвращаются ей в виде инвестиции.
  if (borrowerService || lenderService) {
    const reverse = await client.query(`SELECT 1 FROM p2p_loans WHERE lender_id = $1 AND borrower_id = $2
      AND remaining_balance > 0 AND status IN ('active', 'defaulted')`, [borrowerId, offer.lender_id]);
    if (reverse.rowCount) throw p2pError('Сначала завершите встречный заём с этой стороной.');
  }
  const locked = await cashRows(client, [borrowerId, offer.lender_id]);
  let collateral = 0n;
  let guarantee = 0n;
  if (borrowerService) {
    const reserve = await client.query('SELECT unallocated::text AS amount FROM p2p_guarantee_funds WHERE player_id = $1 FOR UPDATE', [borrowerId]);
    if (!reserve.rows[0] || U(reserve.rows[0].amount) < terms.total) throw p2pError('Лимит финансирования гильдии исчерпан.');
    guarantee = terms.total;
    await client.query('UPDATE p2p_guarantee_funds SET unallocated = unallocated - $2 WHERE player_id = $1', [borrowerId, fromUnits(guarantee)]);
  } else if (offer.requires_collateral) {
    collateral = terms.total;
    if (vaultBalance(locked, borrowerId, VAULT_CREDITS).availableU < collateral) throw p2pError(`Залог: ${fromUnits(collateral)} кредитов в сейфе.`);
  }
  const loan = (await client.query(`INSERT INTO p2p_loans
    (offer_id, lender_id, borrower_id, principal, interest_rate, term_days, remaining_balance, due_date,
     settlement_version, fee_mode, collateral_credits, guarantee_credits)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,2,'interest',$9,$10) RETURNING *`,
    [offer.id, offer.lender_id, borrowerId, fromUnits(terms.principal), offer.interest_rate, offer.term_days,
      fromUnits(terms.total), new Date(now + offer.term_days * DAY), fromUnits(collateral), fromUnits(guarantee)])).rows[0];
  if (collateral) await vaultLock(client, borrowerId, VAULT_CREDITS, collateral, 'p2p_collateral_reserve', loan.id);
  await vaultSpendLocked(client, offer.lender_id, VAULT_CREDITS, terms.principal, 'p2p_principal_out', loan.id);
  const fee = feeUnits(terms.principal, U('1'));
  await vaultCredit(client, borrowerId, VAULT_CREDITS, terms.principal, 'p2p_principal_in', loan.id);
  if (fee) await vaultDebit(client, borrowerId, VAULT_CREDITS, fee, 'p2p_fee', loan.id);
  await client.query("UPDATE p2p_loan_offers SET status = 'active', escrow_credits = 0 WHERE id = $1", [offer.id]);
  if (!requested) await noteLoanTaken(client, loan);
  return { loan, amountReceived: fromUnits(terms.principal - fee) };
}

/** @param {{ secured?: boolean, deadline?: boolean }} [options] `secured` — из залога, `deadline` — его списывает сама игра в срок. */
export async function payLoan(client, loanId, borrowerId, amount, { secured = false, deadline = false } = {}) {
  const payment = readPositiveAmount(amount);
  if (payment === null) throw p2pError('Платёж должен быть положительным числом с точностью до 6 знаков.');
  const loan = (await client.query('SELECT * FROM p2p_loans WHERE id = $1 AND borrower_id = $2 FOR UPDATE', [loanId, borrowerId])).rows[0];
  if (!loan || loan.settlement_version !== 2) throw p2pError('Заём не найден или требует проверки расчётов.');
  const remaining = U(loan.remaining_balance);
  if (remaining === 0n) return { amount: '0', remainingBalance: '0', isFullyPaid: true };
  const paid = min(payment, remaining);
  const locked = await cashRows(client, [borrowerId, loan.lender_id]);
  const guarantee = U(loan.guarantee_credits);
  const collateral = U(loan.collateral_credits);
  if (secured && guarantee + collateral < paid) throw p2pError('Недостаточно обеспеченного резерва.');
  if (!secured && vaultBalance(locked, borrowerId, VAULT_CREDITS).availableU < paid) throw p2pError('Недостаточно кредитов в сейфе для платежа.');
  const totalInterest = loanTerms(loan.principal, loan.interest_rate, loan.term_days).interest;
  // Сначала погашается остаток процентов; одинаковый результат при дроблении платежей.
  const interestLeft = totalInterest > U(loan.interest_paid) ? totalInterest - U(loan.interest_paid) : 0n;
  const interest = min(paid, interestLeft);
  const alreadyPaid = loan.fee_mode === 'payment'
    ? U(loan.principal) + totalInterest - remaining : U(loan.interest_paid);
  const feeBase = loan.fee_mode === 'payment' ? paid : interest;
  const fee = feeUnits(alreadyPaid + feeBase, U('1')) - feeUnits(alreadyPaid, U('1'));
  await (secured ? vaultSpendLocked : vaultDebit)(client, borrowerId, VAULT_CREDITS, paid, 'p2p_payment_out', loan.id);
  await vaultCredit(client, loan.lender_id, VAULT_CREDITS, paid, 'p2p_payment_in', loan.id);
  if (fee) await vaultDebit(client, loan.lender_id, VAULT_CREDITS, fee, 'p2p_fee', loan.id);
  const left = remaining - paid;
  let remainingGuarantee = guarantee;
  let remainingCollateral = collateral;
  if (secured) {
    const fromGuarantee = min(guarantee, paid);
    remainingGuarantee -= fromGuarantee;
    remainingCollateral -= paid - fromGuarantee;
  }
  if (left === 0n) {
    if (remainingCollateral) await vaultUnlock(client, borrowerId, VAULT_CREDITS, remainingCollateral, 'p2p_collateral_release', loan.id);
    if (remainingGuarantee) await client.query('UPDATE p2p_guarantee_funds SET unallocated = unallocated + $2 WHERE player_id = $1', [borrowerId, fromUnits(remainingGuarantee)]);
    remainingCollateral = 0n;
    remainingGuarantee = 0n;
  }
  await client.query(`UPDATE p2p_loans SET remaining_balance = $2, interest_paid = interest_paid + $3,
    status = CASE WHEN $2::numeric = 0 THEN 'paid' ELSE status END, last_payment_date = NOW(),
    collateral_credits = $4, guarantee_credits = $5 WHERE id = $1`,
    [loan.id, fromUnits(left), fromUnits(interest), fromUnits(remainingCollateral), fromUnits(remainingGuarantee)]);
  await client.query(`INSERT INTO p2p_loan_payments (loan_id, amount, principal_part, interest_part, settlement_version)
    VALUES ($1,$2,$3,$4,2)`, [loan.id, fromUnits(paid), fromUnits(paid - interest), fromUnits(interest)]);
  await noteLoanPaid(client, loan, { paidU: paid, leftU: left, deadline });
  return { amount: fromUnits(paid), remainingBalance: fromUnits(left), isFullyPaid: left === 0n };
}

/** Вернуть весь остаток из своего залога, не дожидаясь срока (bigplan 77): деньги уже лежат, а «Погасить» отвечало «не хватает». */
export async function payLoanFromCollateral(client, loanId, borrowerId) {
  const loan = (await client.query('SELECT remaining_balance::text AS debt, collateral_credits::text AS collateral FROM p2p_loans WHERE id = $1 AND borrower_id = $2 FOR UPDATE',
    [loanId, borrowerId])).rows[0];
  if (!loan) throw p2pError('Заём не найден.');
  if (U(loan.debt) === 0n) throw p2pError('Этот заём уже закрыт.');
  if (U(loan.collateral) < U(loan.debt)) throw p2pError('Залога не хватает на весь долг.');
  return payLoan(client, loanId, borrowerId, loan.debt, { secured: true });
}

export async function maintainLoans(client, now = Date.now()) {
  const expired = await client.query("SELECT id, lender_id FROM p2p_loan_offers WHERE status = 'open' AND expires_at <= $1", [new Date(now)]);
  for (const offer of expired.rows) await closeLoanOffer(client, offer.id, offer.lender_id, 'expired');
  // Гарантии гильдии и реальный залог работают даже при выключенной новой выдаче.
  const due = await client.query(`SELECT id, borrower_id, remaining_balance::text AS amount FROM p2p_loans
    WHERE status IN ('active','defaulted') AND remaining_balance > 0 AND due_date <= $1
    AND guarantee_credits + collateral_credits >= remaining_balance ORDER BY due_date, id`, [new Date(now)]);
  for (const loan of due.rows) await payLoan(client, loan.id, loan.borrower_id, loan.amount, { secured: true, deadline: true });
  await noteDueLoans(client, now);
  await client.query(`UPDATE p2p_loans SET days_overdue = FLOOR(EXTRACT(EPOCH FROM ($1::timestamptz - due_date)) / 86400),
    status = CASE WHEN due_date < $1::timestamptz - INTERVAL '30 days' THEN 'defaulted' ELSE status END
    WHERE remaining_balance > 0 AND due_date < $1 AND status IN ('active','defaulted')`, [new Date(now)]);
  await client.query("UPDATE p2p_loan_requests SET status = 'cancelled' WHERE status = 'open' AND expires_at <= $1", [new Date(now)]);
}

/** Однократное восстановление обязательств старой клиентской модели, без повторного списания. */
export async function migrateLegacyLending(client) {
  const offers = await client.query('SELECT * FROM p2p_loan_offers WHERE settlement_version = 1 FOR UPDATE');
  for (const offer of offers.rows) {
    if (['open', 'expired'].includes(offer.status)) {
      await cashRows(client, [offer.lender_id]);
      await vaultCredit(client, offer.lender_id, VAULT_CREDITS, U(offer.amount), 'p2p_legacy_offer_return', offer.id);
    }
    await client.query(`UPDATE p2p_loan_offers SET settlement_version = 2,
      status = CASE WHEN status = 'open' THEN 'cancelled' ELSE status END WHERE id = $1`, [offer.id]);
  }
  // Старый клиент кредитора нигде не применял amountToLender: платёж существовал только в БД.
  const payments = await client.query(`SELECT p.*, l.lender_id FROM p2p_loan_payments p
    JOIN p2p_loans l ON l.id = p.loan_id WHERE p.settlement_version = 1 FOR UPDATE OF p`);
  for (const payment of payments.rows) {
    if (U(payment.amount) > 0n) {
      await cashRows(client, [payment.lender_id]);
      const amount = U(payment.amount);
      await vaultCredit(client, payment.lender_id, VAULT_CREDITS, amount - feeUnits(amount, U('1')),
        'p2p_legacy_payment_return', String(payment.id));
    }
    await client.query('UPDATE p2p_loan_payments SET settlement_version = 2 WHERE id = $1', [payment.id]);
  }
  await client.query(`UPDATE p2p_loans SET settlement_version = 2, fee_mode = 'payment',
    remaining_balance = GREATEST(0, CEIL(remaining_balance * 1000000) / 1000000)
    WHERE settlement_version = 1`);
}

const SETTLEMENT_TABLES = ['p2p_loan_offers', 'p2p_loans', 'p2p_loan_payments'];

/**
 * Перенос на серверный расчёт уже выполнен? Ограничения ставятся последним шагом той же
 * транзакции, что и перенос, поэтому все три на месте — значит, и колонки, и строки готовы.
 *
 * Зачем проверять: и LOCK TABLE, и ALTER TABLE … ADD COLUMN IF NOT EXISTS берут ACCESS EXCLUSIVE,
 * даже когда менять нечего. Старт сервера ждал любое долгое чтение этих таблиц, например ночной
 * дамп (аудит 12.2026, п. 178). Новую колонку добавлять ДО этой проверки — отдельным шагом и
 * только если её нет.
 */
async function isSettlementReady(pool) {
  const found = await pool.query(`SELECT COUNT(*)::int AS n FROM unnest($1::text[]) AS t(name)
    JOIN pg_constraint c ON c.conrelid = to_regclass(t.name) AND c.conname = t.name || '_server_settlement'`,
  [SETTLEMENT_TABLES]);
  return found.rows[0].n === SETTLEMENT_TABLES.length;
}

export async function initP2PSettlement(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS p2p_operations (player_id INTEGER REFERENCES users(id), key UUID,
      operation TEXT NOT NULL, payload JSONB NOT NULL, result JSONB NOT NULL, PRIMARY KEY(player_id, key));
    CREATE TABLE IF NOT EXISTS p2p_guarantee_funds (player_id INTEGER PRIMARY KEY REFERENCES users(id),
      unallocated NUMERIC NOT NULL DEFAULT 0 CHECK (unallocated >= 0));
    CREATE TABLE IF NOT EXISTS p2p_loan_requests (id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      borrower_id INTEGER NOT NULL REFERENCES users(id), amount NUMERIC NOT NULL CHECK(amount >= 1000),
      interest_rate NUMERIC NOT NULL, term_days INTEGER NOT NULL, purpose TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','funded','cancelled')),
      expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      loan_id UUID REFERENCES p2p_loans(id));
    CREATE UNIQUE INDEX IF NOT EXISTS p2p_one_request ON p2p_loan_requests(borrower_id) WHERE status = 'open';`);
  await initLoanNotices(pool);
  if (await isSettlementReady(pool)) return;
  await pool.query(`ALTER TABLE p2p_loan_offers ADD COLUMN IF NOT EXISTS settlement_version INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE p2p_loan_offers ADD COLUMN IF NOT EXISTS escrow_credits NUMERIC NOT NULL DEFAULT 0;
    ALTER TABLE p2p_loans ADD COLUMN IF NOT EXISTS settlement_version INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE p2p_loans ADD COLUMN IF NOT EXISTS fee_mode TEXT NOT NULL DEFAULT 'payment';
    ALTER TABLE p2p_loans ADD COLUMN IF NOT EXISTS collateral_credits NUMERIC NOT NULL DEFAULT 0;
    ALTER TABLE p2p_loans ADD COLUMN IF NOT EXISTS guarantee_credits NUMERIC NOT NULL DEFAULT 0;
    ALTER TABLE p2p_loan_payments ADD COLUMN IF NOT EXISTS settlement_version INTEGER NOT NULL DEFAULT 1;`);
  await p2pTransaction(pool, async client => {
    await client.query('LOCK TABLE p2p_loan_offers, p2p_loans, p2p_loan_payments IN ACCESS EXCLUSIVE MODE');
    await migrateLegacyLending(client);
    // Старый процесс при rolling restart также не должен создавать необеспеченные записи.
    for (const table of SETTLEMENT_TABLES) {
      await client.query(`DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${table}_server_settlement' AND conrelid = '${table}'::regclass) THEN
          ALTER TABLE ${table} ADD CONSTRAINT ${table}_server_settlement CHECK (settlement_version = 2) NOT VALID;
        END IF;
      END $$`);
    }
  });
}

export async function fundLoanRequest(client, requestId, lenderId, now = Date.now()) {
  const row = (await client.query("SELECT * FROM p2p_loan_requests WHERE id = $1 AND status = 'open' AND expires_at > $2 FOR UPDATE", [requestId, new Date(now)])).rows[0];
  if (!row) throw p2pError('Запрос финансирования уже закрыт.');
  const offer = await createLoanOffer(client, lenderId, { amount: row.amount, interestRate: row.interest_rate, termDays: row.term_days }, now);
  const result = await borrowLoan(client, offer.id, row.borrower_id, now, { requested: true });
  await client.query("UPDATE p2p_loan_requests SET status = 'funded', loan_id = $2 WHERE id = $1", [row.id, result.loan.id]);
  return result;
}
