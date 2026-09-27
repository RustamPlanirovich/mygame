/** Казна гильдии: ограниченная выдача и финансирование проектов с заранее покрытым возвратом. */
import { createLoanOffer, closeLoanOffer, borrowLoan, creditProfile } from '../p2p-service.js';
import { lockVaultRows, vaultBalance, vaultLock, vaultUnlock, dbUnits, fromUnits, VAULT_CREDITS } from '../market-vault.js';

const U = dbUnits;
const DAY = 86400000;

export async function stepGuildLending(client, row, state, now, enabled) {
  const playerId = row.player_id;
  const offers = await client.query("SELECT * FROM p2p_loan_offers WHERE lender_id = $1 AND status = 'open'", [playerId]);
  if (!enabled) {
    for (const offer of offers.rows) await closeLoanOffer(client, offer.id, playerId);
    await client.query("UPDATE p2p_loan_requests SET status = 'cancelled' WHERE borrower_id = $1 AND status = 'open'", [playerId]);
    const fund = (await client.query('SELECT unallocated::text AS amount FROM p2p_guarantee_funds WHERE player_id = $1 FOR UPDATE', [playerId])).rows[0];
    if (fund && U(fund.amount) > 0n) {
      await lockVaultRows(client, [{ playerId, resource: VAULT_CREDITS }]);
      await vaultUnlock(client, playerId, VAULT_CREDITS, U(fund.amount), 'guild_guarantee_release', row.guild_id);
      await client.query('UPDATE p2p_guarantee_funds SET unallocated = 0 WHERE player_id = $1', [playerId]);
    }
    return;
  }
  await client.query('INSERT INTO p2p_guarantee_funds (player_id) VALUES ($1) ON CONFLICT DO NOTHING', [playerId]);
  const fund = (await client.query('SELECT unallocated::text AS amount FROM p2p_guarantee_funds WHERE player_id = $1 FOR UPDATE', [playerId])).rows[0];
  const debt = (await client.query(`SELECT COALESCE(SUM(guarantee_credits),0)::text AS reserved,
    COUNT(*) FILTER (WHERE remaining_balance > 0)::int AS count FROM p2p_loans WHERE borrower_id = $1`, [playerId])).rows[0];
  let locked = await lockVaultRows(client, [{ playerId, resource: VAULT_CREDITS }]);
  let available = vaultBalance(locked, playerId, VAULT_CREDITS).availableU;
  const shortfall = U('10000') - U(fund.amount) - U(debt.reserved);
  if (shortfall > 0n && available >= shortfall + U('20000')) {
    await vaultLock(client, playerId, VAULT_CREDITS, shortfall, 'guild_guarantee_reserve', row.guild_id);
    await client.query('UPDATE p2p_guarantee_funds SET unallocated = unallocated + $2 WHERE player_id = $1', [playerId, fromUnits(shortfall)]);
    available -= shortfall;
  }

  state.financeNextAt ??= now + (60 + state.seed % 120) * 60000;
  let request = (await client.query("SELECT * FROM p2p_loan_requests WHERE borrower_id = $1 AND status = 'open'", [playerId])).rows[0];
  if (request && (!state.project || state.project.finishAt || state.financeProject !== state.completed || new Date(request.expires_at).getTime() <= now)) {
    await client.query("UPDATE p2p_loan_requests SET status = 'cancelled' WHERE id = $1", [request.id]);
    request = null;
  }
  if (!request && debt.count === 0 && state.project && !state.project.finishAt &&
      state.financeProject !== state.completed && now >= state.financeNextAt && available < U('35000')) {
    const guarantee = (await client.query('SELECT unallocated::text AS amount FROM p2p_guarantee_funds WHERE player_id = $1', [playerId])).rows[0];
    if (U(guarantee.amount) >= U('2010')) {
      request = (await client.query(`INSERT INTO p2p_loan_requests (borrower_id, amount, interest_rate, term_days, purpose, expires_at)
        VALUES ($1,2000,0.18,7,$2,$3) RETURNING *`, [playerId, `Закупка материалов: ${state.project.title}`, new Date(now + 6 * 3600000)])).rows[0];
      state.financeProject = state.completed;
      state.financeNextAt = now + DAY;
      state.events = [{ at: now, text: `Открыт запрос финансирования: ${state.project.title}.` }, ...state.events].slice(0, 8);
    }
  }
  if (request || debt.count > 0) {
    for (const offer of offers.rows) await closeLoanOffer(client, offer.id, playerId);
    if (!request) return;
    const profile = await creditProfile(client, playerId);
    // Приемлемый существующий оффер может закрыть потребность без отдельного действия кредитора.
    const candidate = (await client.query(`SELECT o.id FROM p2p_loan_offers o JOIN users u ON u.id = o.lender_id
      WHERE o.status = 'open' AND o.settlement_version = 2 AND NOT u.service_account AND o.expires_at > $1
        AND o.amount BETWEEN 1000 AND 2000 AND o.interest_rate <= 0.18 AND o.term_days BETWEEN 1 AND 7
        AND o.min_credit_score <= $3
        AND NOT EXISTS (SELECT 1 FROM p2p_loans l WHERE l.lender_id = $2 AND l.borrower_id = o.lender_id AND l.remaining_balance > 0)
        AND (SELECT COUNT(*) FROM p2p_loans l WHERE l.lender_id = o.lender_id AND l.status = 'active') < 20
      ORDER BY o.interest_rate, o.created_at LIMIT 1`, [new Date(now), playerId, profile.score])).rows[0];
    if (candidate) {
      const result = await borrowLoan(client, candidate.id, playerId, now);
      await client.query("UPDATE p2p_loan_requests SET status = 'funded', loan_id = $2 WHERE id = $1", [request.id, result.loan.id]);
      state.events = [{ at: now, text: 'Получено финансирование закупок. Возврат запланирован в срок займа.' }, ...state.events].slice(0, 8);
    }
    return;
  }
  // Свободный резерв после торговли, гарантий и проектов: один небольшой оффер, максимум 20 займов.
  locked = await lockVaultRows(client, [{ playerId, resource: VAULT_CREDITS }]);
  available = vaultBalance(locked, playerId, VAULT_CREDITS).availableU;
  const active = (await client.query("SELECT COUNT(*)::int AS n FROM p2p_loans WHERE lender_id = $1 AND status = 'active'", [playerId])).rows[0].n;
  if (!offers.rowCount && available >= U('22000') && active < 20) {
    await createLoanOffer(client, playerId, { amount: '2000', interestRate: '0.24', termDays: 7, minCreditScore: 500 }, now);
  }
}
