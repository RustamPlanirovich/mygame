/**
 * ЗАЙМЫ ПЕРСОНАЖА: пара предложений в долг и изредка — просьба занять (docs/CHARACTERS_PLAN.md, раздел 6).
 *
 * Правила те же, что у гильдии торговцев (trading-guild/lending.js): без залога — только с рейтингом, который
 * дают три возвращённых займа, а собственный долг заранее покрыт резервом. Иначе капитал раздавался бы
 * каждому, кто завёл ещё одну почту.
 */
import { borrowLoan, closeLoanOffer, createLoanOffer, findPlayerOffer, loanTerms } from '../p2p-service.js';
import { dbUnits, fromUnits, lockVaultRows, vaultBalance, vaultLock, vaultUnlock, VAULT_CREDITS } from '../market-vault.js';
import { draw } from './economy.js';

const HOUR = 3_600_000;
const LOANS = [
  { amount: '3000', interestRate: '0.15', termDays: 7, minCreditScore: 300, requiresCollateral: true },
  { amount: '2000', interestRate: '0.2', termDays: 5, minCreditScore: 530, requiresCollateral: false },
];
const BORROW = { amount: '2000', interestRate: '0.15', termDays: 7 };
const PURPOSE = 'Оборотные средства до возврата выданных займов';
/** Столько займов одновременно: дальше ждёт возвратов. */
const MAX_LENT = 5;
/** Свободных кредитов, которые остаются после любого предложения. */
const OWN_RESERVE = dbUnits('2000');

async function freeCredits(client, playerId) {
  const rows = await lockVaultRows(client, [{ playerId, resource: VAULT_CREDITS }]);
  return vaultBalance(rows, playerId, VAULT_CREDITS).availableU;
}

/** Резерв, из которого вернётся долг: сумма вместе с процентами. */
async function reserve(client, playerId, amountU) {
  await client.query('INSERT INTO p2p_guarantee_funds (player_id) VALUES ($1) ON CONFLICT DO NOTHING', [playerId]);
  await vaultLock(client, playerId, VAULT_CREDITS, amountU, 'character_guarantee_reserve');
  await client.query('UPDATE p2p_guarantee_funds SET unallocated = unallocated + $2 WHERE player_id = $1', [playerId, fromUnits(amountU)]);
}

async function releaseReserve(client, playerId) {
  const { rows } = await client.query('SELECT unallocated::text AS amount FROM p2p_guarantee_funds WHERE player_id = $1 FOR UPDATE', [playerId]);
  const amountU = dbUnits(rows[0]?.amount ?? '0');
  if (amountU <= 0n) return;
  await freeCredits(client, playerId);
  await vaultUnlock(client, playerId, VAULT_CREDITS, amountU, 'character_guarantee_release');
  await client.query('UPDATE p2p_guarantee_funds SET unallocated = 0 WHERE player_id = $1', [playerId]);
}

/** Снять всё, что ещё не стало займом. Выданные и взятые займы идут своим чередом до срока. */
export async function stopLending(client, playerId) {
  const offers = await client.query("SELECT id FROM p2p_loan_offers WHERE lender_id = $1 AND status = 'open'", [playerId]);
  for (const { id } of offers.rows) await closeLoanOffer(client, id, playerId);
  await client.query("UPDATE p2p_loan_requests SET status = 'cancelled' WHERE borrower_id = $1 AND status = 'open'", [playerId]);
  await releaseReserve(client, playerId);
}

/** @returns {Promise<object | null>} о чём можно сказать в чате */
export async function stepLending(client, playerId, state, now) {
  const { rows: offers } = await client.query(
    "SELECT requires_collateral FROM p2p_loan_offers WHERE lender_id = $1 AND status = 'open'", [playerId]);
  const { rows: [count] } = await client.query(
    `SELECT COUNT(*) FILTER (WHERE lender_id = $1)::int AS lent, COUNT(*) FILTER (WHERE borrower_id = $1)::int AS debts,
            (SELECT COUNT(*)::int FROM p2p_loan_requests WHERE borrower_id = $1 AND status = 'open') AS requests
       FROM p2p_loans WHERE (lender_id = $1 OR borrower_id = $1) AND remaining_balance > 0`, [playerId]);
  if (count.debts === 0 && count.requests === 0) await releaseReserve(client, playerId);

  state.nextLoanAt ??= now;
  state.nextBorrowAt ??= now + (6 + 18 * draw(state)) * HOUR;
  const missing = LOANS.find((loan) => !offers.some((o) => o.requires_collateral === loan.requiresCollateral));
  if (missing && now >= state.nextLoanAt && count.lent + offers.length < MAX_LENT) {
    state.nextLoanAt = now + (2 + 6 * draw(state)) * HOUR;
    if (await freeCredits(client, playerId) >= OWN_RESERVE + dbUnits(missing.amount)) {
      const offer = await createLoanOffer(client, playerId, missing, now);
      return { kind: 'lend', loanId: offer.id, ...news(missing) };
    }
  }

  if (now >= state.nextBorrowAt && count.debts === 0 && count.requests === 0) {
    state.nextBorrowAt = now + (2 + 2 * draw(state)) * 24 * HOUR;
    const offer = await findPlayerOffer(client, playerId, { maxAmount: 3000, maxRate: 0.18, maxDays: 7 }, now);
    const terms = offer
      ? loanTerms(offer.amount, offer.interest_rate, offer.term_days)
      : loanTerms(BORROW.amount, BORROW.interestRate, BORROW.termDays);
    if (await freeCredits(client, playerId) < OWN_RESERVE + terms.total) return null;
    await reserve(client, playerId, terms.total);
    if (offer) {
      await borrowLoan(client, offer.id, playerId, now);
      return null;
    }
    const { rows } = await client.query(
      `INSERT INTO p2p_loan_requests (borrower_id, amount, interest_rate, term_days, purpose, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [playerId, BORROW.amount, BORROW.interestRate, BORROW.termDays, PURPOSE, new Date(now + 12 * HOUR)]);
    return { kind: 'borrow', loanId: rows[0].id, ...news(BORROW) };
  }
  return null;
}

const news = (loan) => ({ q: Number(loan.amount), days: loan.termDays, rate: Math.round(Number(loan.interestRate) * 100) });
