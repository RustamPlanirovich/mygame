/**
 * ЗАЙМЫ СООБЩАЮТ О СЕБЕ (bigplan 77): ваш заём взяли, вернули, просрочили, подходит срок, предложение закрылось.
 *
 * Раньше об этом не узнавал никто: список обновлялся, только пока открыта вкладка «Займы», а должник о сроке
 * читал уже по упавшей репутации. Запись идёт той же транзакцией, что и сам расчёт (notices.js), отправка — после неё.
 *
 * Адресных займов в игре нет, поэтому «вам предложили заём» сообщать некому: предложение видят все.
 */
import { dbUnits, fromUnits } from './market-vault.js';
import { pushNotices, saveNotices } from './notices.js';
import { playerNameSql } from './player-names.js';

const LENT = { to: 'finance', tab: 'loans', loans: 'lent' };
const DEBTS = { to: 'finance', tab: 'loans', loans: 'players' };
/** Возврат мельче этой доли займа не сообщаем: иначе заёмщик завалит кредитора платежами по копейке. */
const WORTH_TELLING = 20n;

/** Запись суммы — как на экране игры (formatNumber): «100.38K». */
export function shortCredits(amount) {
  const n = Number(amount);
  if (n < 1000) return n.toFixed(n < 10 ? 2 : n < 100 ? 1 : 0);
  const tier = n >= 1e9 ? 3 : n >= 1e6 ? 2 : 1;
  return (n / 1000 ** tier).toFixed(2) + ['', 'K', 'M', 'B'][tier];
}

const sum = (amount) => `${shortCredits(amount)} ₡`;

function daysText(days) {
  const tens = days % 100;
  const ones = days % 10;
  const word = tens >= 11 && tens <= 14 ? 'дней' : ones === 1 ? 'день' : ones >= 2 && ones <= 4 ? 'дня' : 'дней';
  return `${days} ${word}`;
}

/** Записанное в транзакции и ещё не отправленное. Отправит `pushLoanNotices` того же соединения. */
const waiting = new WeakMap();

async function tell(client, notices) {
  const saved = await saveNotices(client, notices);
  if (saved.length > 0) waiting.set(client, [...(waiting.get(client) ?? []), ...saved.map((row) => row.id)]);
}

/**
 * Отправить записанное — сразу ПОСЛЕ COMMIT, тем же соединением. Читаем заново: откатившейся записи в базе нет, и
 * уведомление о сделке, которой не случилось, не уйдёт, даже если соединение досталось следующей транзакции.
 */
export async function pushLoanNotices(client) {
  const ids = waiting.get(client);
  if (!ids) return;
  waiting.delete(client);
  try {
    pushNotices((await client.query('SELECT * FROM player_notices WHERE id = ANY($1::bigint[]) ORDER BY id', [ids])).rows);
  } catch (e) {
    console.warn('[p2p] уведомление не отправлено, игрок получит его при входе:', e?.message ?? e);
  }
}

async function namesOf(client, loan) {
  const { rows } = await client.query(`SELECT u.id, ${playerNameSql('u')} AS name FROM users u WHERE u.id = ANY($1::int[])`,
    [[loan.lender_id, loan.borrower_id]]);
  const name = (id) => rows.find((r) => r.id === id)?.name ?? 'Игрок';
  return { lender: name(loan.lender_id), borrower: name(loan.borrower_id) };
}

export async function noteLoanTaken(client, loan) {
  const { borrower } = await namesOf(client, loan);
  const secured = dbUnits(loan.collateral_credits) + dbUnits(loan.guarantee_credits) > 0n;
  await tell(client, [{
    playerId: loan.lender_id, tone: 'success', link: LENT,
    title: `Ваш заём взяли: ${sum(loan.principal)}`,
    message: `Заёмщик — ${borrower}. Вернёт ${sum(loan.remaining_balance)} за ${daysText(loan.term_days)}, ${secured ? 'заём под залог' : 'залога нет'}.`,
  }]);
}

/** @param {{ paidU: bigint, leftU: bigint, deadline: boolean }} payment `deadline` — срок вышел, списано из залога */
export async function noteLoanPaid(client, loan, { paidU, leftU, deadline }) {
  if (leftU > 0n && paidU * WORTH_TELLING < dbUnits(loan.principal)) return;
  const { lender, borrower } = await namesOf(client, loan);
  const paid = sum(fromUnits(paidU));
  const fromCollateral = deadline && dbUnits(loan.collateral_credits) > 0n;
  const notices = [{
    playerId: loan.lender_id, tone: 'success', link: LENT,
    title: leftU > 0n ? `Часть займа вернули: ${paid}` : `Заём вернули: ${paid}`,
    message: leftU > 0n
      ? `Заёмщик — ${borrower}. Осталось ${sum(fromUnits(leftU))}.`
      : `Заёмщик — ${borrower}. ${fromCollateral ? 'Срок вышел, долг списан из залога. ' : ''}Заём закрыт, деньги в сейфе биржи.`,
  }];
  if (fromCollateral) {
    notices.push({
      playerId: loan.borrower_id, tone: 'warning', link: DEBTS,
      title: `Заём закрыт из залога: ${paid}`,
      message: `Срок вышел, и долг списан из вашего залога в сейфе биржи. Кредитор — ${lender}.`,
    });
  }
  await tell(client, notices);
}

export async function noteOfferExpired(client, offer) {
  await tell(client, [{
    playerId: offer.lender_id, link: LENT,
    title: `Ваш заём никто не взял: ${sum(offer.amount)}`,
    message: 'Предложение закрылось по сроку, деньги снова свободны в сейфе биржи.',
  }]);
}

async function noteDueSoon(client, loan) {
  const { lender } = await namesOf(client, loan);
  await tell(client, [{
    playerId: loan.borrower_id, tone: 'warning', link: DEBTS,
    title: `Скоро срок займа: ${sum(loan.remaining_balance)}`,
    message: `Осталось меньше суток, кредитор — ${lender}. ${dbUnits(loan.collateral_credits) > 0n
      ? 'Не вернёте сами — долг спишется из залога.'
      : 'Верните из сейфа биржи, иначе репутация упадёт, а новые займы закроются.'}`,
  }]);
}

async function noteOverdue(client, loan) {
  const { lender, borrower } = await namesOf(client, loan);
  const debt = sum(loan.remaining_balance);
  await tell(client, [{
    playerId: loan.borrower_id, tone: 'warning', link: DEBTS,
    title: `Заём просрочен: ${debt}`,
    message: `Кредитор — ${lender}. Пока не вернёте, репутация заёмщика снижена, а новые займы закрыты.`,
  }, {
    playerId: loan.lender_id, tone: 'warning', link: LENT,
    title: `Вам не вернули заём в срок: ${debt}`,
    message: `Заёмщик — ${borrower}. Залога нет, и сама игра долг не взыщет, но новых займов заёмщик не возьмёт, пока не вернёт этот.`,
  }]);
}

/**
 * Что подошло по времени: срок ближе суток (у займа на день — ближе половины дня) и срок, который прошёл. Отметка в
 * самом займе, а не «разослать за последнюю минуту»: перезапуск сервера ничего не пропустит и не повторит.
 */
export async function noteDueLoans(client, now) {
  const at = new Date(now);
  const soon = await client.query(`UPDATE p2p_loans SET due_soon_noted = TRUE
    WHERE status = 'active' AND remaining_balance > 0 AND NOT due_soon_noted AND due_date > $1
      AND due_date - LEAST(INTERVAL '1 day', term_days * INTERVAL '12 hours') <= $1 RETURNING *`, [at]);
  for (const loan of soon.rows) await noteDueSoon(client, loan);
  const late = await client.query(`UPDATE p2p_loans SET overdue_noted = TRUE
    WHERE status = 'active' AND remaining_balance > 0 AND NOT overdue_noted AND due_date <= $1 RETURNING *`, [at]);
  for (const loan of late.rows) await noteOverdue(client, loan);
}

/**
 * Отметки в займе. ALTER берёт таблицу целиком и ждал бы ночного дампа, поэтому только когда колонок нет — и до
 * проверки готовности в initP2PSettlement.
 */
export async function initLoanNotices(pool) {
  const { rows } = await pool.query(`SELECT 1 FROM information_schema.columns
    WHERE table_schema = ANY(current_schemas(false)) AND table_name = 'p2p_loans' AND column_name = 'overdue_noted'`);
  if (rows.length > 0) return;
  await pool.query(`ALTER TABLE p2p_loans ADD COLUMN IF NOT EXISTS due_soon_noted BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS overdue_noted BOOLEAN NOT NULL DEFAULT FALSE`);
}
