/**
 * Русские подписи причин из market_vault_ledger.
 *
 * Список обязан покрывать всё, что пишет сервер: займы и старые расчёты в нём пропустили, и
 * игрок видел в журнале сейфа «p2p_principal_in» (аудит 12.2026, п. 188). Полноту проверяет
 * marketLabels.test.ts — он ищет причины прямо в коде сервера.
 */
const LEDGER_REASONS: Readonly<Record<string, string>> = {
  deposit: 'Пополнение сейфа',
  withdraw: 'Забрано из сейфа',
  save_rollback: 'Открыто прежнее сохранение',
  escrow_lock: 'Заморожено под заявку',
  escrow_release: 'Разморожено: заявка закрыта',
  escrow_price_improvement: 'Разморожено: купили дешевле',
  trade_buy_resource: 'Покупка: получен ресурс',
  trade_buy_credits: 'Покупка: списаны кредиты',
  trade_sell_resource: 'Продажа: отдан ресурс',
  trade_sell_credits: 'Продажа: получены кредиты',
  trade_fee: 'Комиссия биржи',
  offer_escrow_lock: 'Заморожено под предложение',
  offer_escrow_release: 'Разморожено: предложение закрыто',
  offer_give_resource: 'Сделка: отдан ресурс',
  offer_take_resource: 'Сделка: получен ресурс',
  offer_pay_credits: 'Сделка: оплачено кредитами',
  offer_recv_credits: 'Сделка: получены кредиты',
  offer_pay_resource: 'Обмен: отдан ресурс',
  offer_recv_resource: 'Обмен: получен ресурс',
  offer_fee: 'Комиссия по сделке',
  guild_treasury_deposit: 'Взнос в казну гильдии',
  p2p_offer_reserve: 'Заём: резерв под предложение',
  p2p_offer_release: 'Заём: возврат резерва',
  p2p_principal_out: 'Заём: выдан заёмщику',
  p2p_principal_in: 'Заём: получен',
  p2p_fee: 'Заём: комиссия',
  p2p_payment_out: 'Заём: платёж по долгу',
  p2p_payment_in: 'Заём: возврат от заёмщика',
  p2p_collateral_reserve: 'Заём: внесён залог',
  p2p_collateral_release: 'Заём: залог возвращён',
  p2p_legacy_offer_return: 'Возврат старого предложения займа',
  p2p_legacy_payment_return: 'Возврат по старому займу',
  legacy_settle_buy: 'Расчёт старой покупки',
  legacy_settle_sell: 'Расчёт старой продажи',
  account_closed: 'Закрытие аккаунта',
};

export function ledgerReasonLabel(reason: string): string {
  return Object.hasOwn(LEDGER_REASONS, reason) ? LEDGER_REASONS[reason] : 'Прочая операция';
}
