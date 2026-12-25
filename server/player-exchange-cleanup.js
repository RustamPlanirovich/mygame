/**
 * Расчёт по биржевым и P2P-обязательствам игрока перед удалением его аккаунта
 * (аудит 12.2026, п. 175).
 *
 * ЗАЧЕМ. DELETE FROM users падал на внешних ключах P2P-таблиц, стоило игроку хоть раз создать
 * или отменить предложение займа. А там, где не падал, терялись ЧУЖИЕ деньги: каскад стирал
 * предложение, адресованное удаляемому, вместе с обеспечением продавца, а удаление займа
 * оставляло залог заёмщика заблокированным навсегда.
 *
 * ПРАВИЛО. Сначала каждый второй участник получает то, что ему причитается, и только потом
 * исчезают строки. Своё имущество удаляемого списывается последним, с записью в журнал
 * (reason='account_closed'), чтобы сумма журнала по нему сошлась в ноль.
 */

import { settleStrayClientTransactions, closeOrderAndRefund } from './market.js';
import { closeLoanOffer, payLoan } from './p2p-service.js';
import {
  acquireMarketLock, lockVaultRows, vaultBalance, vaultUnlock, moveVault,
  dbUnits, fromUnits, VAULT_CREDITS,
} from './market-vault.js';

/** Платёж по займу принимает не больше шести знаков после запятой. */
const PAYMENT_STEP = 10n ** 6n;
const minU = (a, b) => (a < b ? a : b);

/**
 * Закрыть все дела игрока на бирже и удалить его биржевые и P2P-строки. После этого
 * `DELETE FROM users WHERE id = playerId` по этим таблицам проходит без ошибок.
 *
 * Вызывать ПЕРВЫМ действием транзакции (открывать её — через beginTx из market-vault.js):
 * внутри берётся лок биржи, а он обязан браться раньше любых строк, иначе возможен дедлок с
 * идущей сделкой. COMMIT/ROLLBACK — за вызывающим.
 *
 * Что достаётся другим:
 *   - продавцу, чьё предложение было адресовано игроку, — его товар;
 *   - кредитору игрока — выплата из залога, затем из остатка сейфа; что не покрылось, списано;
 *   - заёмщику игрока — его залог, а долг прощается: возвращать его больше некому.
 *
 * @param client соединение внутри открытой транзакции
 * @param {number} playerId
 * @param {{ character?: boolean }} options `character` — персонажа удаляет его раздел админки: он же
 *   следит, чтобы хозяйство не завело счёт заново
 * @returns {Promise<object>} сводка для журнала админа
 * @throws {Error} status=409, code='SERVICE_ACCOUNT' — служебный счёт удалять нельзя
 */
export async function closePlayerExchange(client, playerId, { character = false } = {}) {
  await acquireMarketLock(client);

  const account = await client.query('SELECT service_account, ai_character FROM users WHERE id = $1 FOR UPDATE', [playerId]);
  const isCharacter = Boolean(account.rows[0]?.ai_character);
  if (account.rows[0]?.service_account && !(isCharacter && character)) {
    throw Object.assign(new Error(isCharacter
      ? 'Это персонаж сети: он удаляется в разделе «ИИ и персонажи».'
      : 'Это счёт гильдии торговцев: на нём держится биржа, удалить его нельзя.'),
    { status: 409, code: 'SERVICE_ACCOUNT' });
  }

  // Незакрытые расчёты старых сделок: их строки уйдут вместе со сделками, а деньги в них —
  // в том числе второй стороны.
  const settledTrades = await settleStrayClientTransactions(client);

  const orders = await client.query(
    `SELECT id, player_id, resource, escrow_resource::text AS escrow_resource,
            escrow_credits::text AS escrow_credits
       FROM market_orders
      WHERE player_id = $1 AND (status IN ('open', 'partial') OR escrow_resource > 0 OR escrow_credits > 0)
      ORDER BY id FOR UPDATE`,
    [playerId]
  );
  for (const order of orders.rows) await closeOrderAndRefund(client, order, 'cancelled');

  const closedOffers = await closeDirectOffers(client, playerId);
  const loans = await settleLoans(client, playerId);
  const vault = await writeOffVault(client, playerId);

  const removed = await deleteRows(client, playerId);
  return { cancelledOrders: orders.rowCount, closedOffers, settledTrades, ...loans, vault, removed };
}

/** Прямые предложения — и свои, и адресованные игроку: обеспечение всегда принадлежит продавцу. */
async function closeDirectOffers(client, playerId) {
  const offers = await client.query(
    `SELECT id, seller_id, offer_resource, escrow_amount::text AS escrow_amount
       FROM market_direct_offers
      WHERE (seller_id = $1 OR buyer_id = $1) AND (status = 'open' OR escrow_amount > 0)
      ORDER BY seller_id, offer_resource FOR UPDATE`,
    [playerId]
  );
  await lockVaultRows(client, offers.rows.map((o) => ({ playerId: o.seller_id, resource: o.offer_resource })));
  for (const offer of offers.rows) {
    await client.query(
      `UPDATE market_direct_offers SET escrow_amount = 0,
              status = CASE WHEN status = 'open' THEN $2 ELSE status END WHERE id = $1`,
      [offer.id, offer.seller_id === playerId ? 'cancelled' : 'declined']
    );
    const escrowU = dbUnits(offer.escrow_amount);
    if (escrowU > 0n) {
      await vaultUnlock(client, offer.seller_id, offer.offer_resource, escrowU, 'offer_escrow_release', offer.id);
    }
  }
  return offers.rowCount;
}

async function availableCredits(client, playerId) {
  const rows = await lockVaultRows(client, [{ playerId, resource: VAULT_CREDITS }]);
  return vaultBalance(rows, playerId, VAULT_CREDITS).availableU;
}

/** Займы в обе стороны. Порядок важен: сначала снять свои резервы, потом платить из остатка. */
async function settleLoans(client, playerId) {
  const offers = await client.query("SELECT id FROM p2p_loan_offers WHERE lender_id = $1 AND status = 'open'", [playerId]);
  for (const offer of offers.rows) await closeLoanOffer(client, offer.id, playerId);

  // Игрок — заёмщик.
  const debts = await client.query(
    `SELECT id, remaining_balance::text AS remaining,
            (guarantee_credits + collateral_credits)::text AS secured
       FROM p2p_loans WHERE borrower_id = $1 AND remaining_balance > 0
      ORDER BY due_date, id FOR UPDATE`,
    [playerId]
  );
  let writtenOffU = 0n;
  for (const debt of debts.rows) {
    let leftU = dbUnits(debt.remaining);
    try {
      const fromSecured = minU(leftU, dbUnits(debt.secured));
      if (fromSecured > 0n) {
        leftU = dbUnits((await payLoan(client, debt.id, playerId, fromUnits(fromSecured), { secured: true })).remainingBalance);
      }
      const availableU = await availableCredits(client, playerId);
      const fromVault = minU(leftU, availableU - (availableU % PAYMENT_STEP));
      if (fromVault > 0n) {
        leftU = dbUnits((await payLoan(client, debt.id, playerId, fromUnits(fromVault))).remainingBalance);
      }
    } catch (e) {
      // Заём со старыми условиями сервис платежей может отвергнуть (status 400). Это не повод
      // отказать в удалении: такой долг уходит в списанные, и сумма видна в сводке.
      if (e.status !== 400) throw e;
    }
    writtenOffU += leftU;
  }

  // Игрок — кредитор: залог возвращается заёмщику, гарантия — в резерв гильдии.
  const issued = await client.query(
    `SELECT id, borrower_id, remaining_balance::text AS remaining,
            collateral_credits::text AS collateral, guarantee_credits::text AS guarantee
       FROM p2p_loans
      WHERE lender_id = $1 AND (remaining_balance > 0 OR collateral_credits > 0 OR guarantee_credits > 0)
      ORDER BY borrower_id, id FOR UPDATE`,
    [playerId]
  );
  await lockVaultRows(client, issued.rows.map((l) => ({ playerId: l.borrower_id, resource: VAULT_CREDITS })));
  let forgivenU = 0n;
  for (const loan of issued.rows) {
    const collateralU = dbUnits(loan.collateral);
    if (collateralU > 0n) {
      await vaultUnlock(client, loan.borrower_id, VAULT_CREDITS, collateralU, 'p2p_collateral_release', loan.id);
    }
    if (dbUnits(loan.guarantee) > 0n) {
      await client.query('UPDATE p2p_guarantee_funds SET unallocated = unallocated + $2::numeric WHERE player_id = $1',
        [loan.borrower_id, loan.guarantee]);
    }
    forgivenU += dbUnits(loan.remaining);
  }

  return {
    paidDebts: debts.rowCount,
    writtenOffDebt: fromUnits(writtenOffU),
    closedLoans: issued.rowCount,
    forgivenDebt: fromUnits(forgivenU),
  };
}

/** Списать остаток сейфа. Возвращает, что именно исчезло вместе с игроком. */
async function writeOffVault(client, playerId) {
  const rows = await client.query(
    'SELECT resource FROM market_vault WHERE player_id = $1 AND (available <> 0 OR locked <> 0)', [playerId]);
  const locked = await lockVaultRows(client, rows.rows.map((r) => ({ playerId, resource: r.resource })));
  const lost = {};
  for (const { resource } of rows.rows) {
    const balance = vaultBalance(locked, playerId, resource);
    await moveVault(client, {
      playerId, resource, reason: 'account_closed',
      availableDelta: -balance.availableU, lockedDelta: -balance.lockedU,
    });
    lost[resource] = fromUnits(balance.availableU + balance.lockedU);
  }
  return lost;
}

/** Строки, на которых DELETE FROM users споткнулся бы: их внешние ключи без каскада. */
async function deleteRows(client, playerId) {
  const mine = 'SELECT id FROM p2p_loans WHERE lender_id = $1 OR borrower_id = $1';
  const steps = [
    // Запросы гильдии ссылаются на займ: он исчезает, а запись о профинансированной закупке — нет.
    ['', `UPDATE p2p_loan_requests SET loan_id = NULL WHERE loan_id IN (${mine})`],
    ['p2pRequests', 'DELETE FROM p2p_loan_requests WHERE borrower_id = $1'],
    ['p2pPayments', `DELETE FROM p2p_loan_payments WHERE loan_id IN (${mine})`],
    ['p2pLoans', 'DELETE FROM p2p_loans WHERE lender_id = $1 OR borrower_id = $1'],
    ['p2pOperations', 'DELETE FROM p2p_operations WHERE player_id = $1'],
    ['p2pGuarantees', 'DELETE FROM p2p_guarantee_funds WHERE player_id = $1'],
    ['marketTrades', 'DELETE FROM market_trades WHERE buyer_id = $1 OR seller_id = $1'],
    ['marketOrders', 'DELETE FROM market_orders WHERE player_id = $1'],
  ];
  const removed = {};
  for (const [name, sql] of steps) {
    const result = await client.query(sql, [playerId]);
    if (name) removed[name] = result.rowCount;
  }
  return removed;
}
