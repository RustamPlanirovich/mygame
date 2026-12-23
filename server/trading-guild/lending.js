/** Казна гильдии: ограниченная выдача и финансирование проектов с заранее покрытым возвратом. */
import { createLoanOffer, closeLoanOffer, borrowLoan, creditProfile } from '../p2p-service.js';
import { lockVaultRows, vaultBalance, vaultLock, vaultUnlock, dbUnits, fromUnits, VAULT_CREDITS } from '../market-vault.js';

const U = dbUnits;
const DAY = 86400000;

/**
 * Что гильдия предлагает одновременно (аудит 12.2026, п. 39).
 *
 * Раньше предложение было одно: без залога и с порогом 500, а 500 — это рейтинг только что
 * созданного аккаунта. Порога фактически не было: новый аккаунт брал 2000 и пропадал, и казна
 * раздавалась всем, кто готов завести ещё одну почту.
 *
 * Заём без залога теперь требует 530 — это три возвращённых займа, по +10 за каждый. Чтобы их
 * было где вернуть, рядом стоит заём под залог: он доступен всем и гильдии ничем не грозит.
 */
const GUILD_LOANS = [
  { amount: '2000', interestRate: '0.24', termDays: 7, minCreditScore: 300, requiresCollateral: true },
  { amount: '2000', interestRate: '0.24', termDays: 7, minCreditScore: 530, requiresCollateral: false },
];
/** Сколько свободных кредитов гильдия оставляет себе после каждого нового предложения. */
const OWN_RESERVE = U('20000');
const sameLoan = (offer, loan) => offer.requires_collateral === loan.requiresCollateral
  && offer.min_credit_score === loan.minCreditScore;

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
  // Предложения на прежних условиях (без залога, порог 500) закрываются сразу, а не ждут срока:
  // иначе ещё неделю после обновления деньги гильдии раздавались бы по-старому.
  const current = [];
  for (const offer of offers.rows) {
    if (GUILD_LOANS.some(loan => sameLoan(offer, loan))) current.push(offer);
    else await closeLoanOffer(client, offer.id, playerId);
  }
  // Свободный резерв после торговли, гарантий и проектов: небольшие офферы, максимум 20 займов.
  locked = await lockVaultRows(client, [{ playerId, resource: VAULT_CREDITS }]);
  available = vaultBalance(locked, playerId, VAULT_CREDITS).availableU;
  const active = (await client.query("SELECT COUNT(*)::int AS n FROM p2p_loans WHERE lender_id = $1 AND status = 'active'", [playerId])).rows[0].n;
  if (active >= 20) return;
  for (const loan of GUILD_LOANS) {
    if (current.some(offer => sameLoan(offer, loan))) continue;
    if (available < OWN_RESERVE + U(loan.amount)) break;
    await createLoanOffer(client, playerId, loan, now);
    available -= U(loan.amount);
  }
}
