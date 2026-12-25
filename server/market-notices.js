/**
 * БИРЖА СООБЩАЕТ САМА (bigplan 77): заявку исполнили, срок вышел, пришло предложение, его приняли или отклонили.
 *
 * Всё это делает другой игрок и чаще всего без хозяина заявки: о сделке узнавали, только открыв «Рынок» → «Игроки» →
 * «История». Писать о каждой сделке нельзя — крупную заявку разбирают десятками мелких, — поэтому:
 *   — о полном исполнении и об истёкшем сроке говорим сразу, о частичном — не чаще раза в TELL_EVERY_MIN минут, а
 *     накопившееся досылает зачистка биржи;
 *   — новое уведомление о той же заявке заменяет прежнее, пока игрок его не получил: в нём стоит итог за всю заявку;
 *   — о том, что игрок сделал сам (отменил, исполнил сразу при постановке), молчим: это видно в форме.
 * Служебным счетам не пишем вовсе (saveNotices), и лишних запросов на их сделки не тратим.
 *
 * ЗАПИСЬ И ОТПРАВКА РАЗДЕЛЬНО, как в notices.js: функции здесь пишут в транзакции события и возвращают записанное, а
 * `pushNotices` зовёт вызывающий после COMMIT.
 *
 * ТЕКСТ. Название товара и число стоят в фигурных скобках: «{steel}», «{2252.04}». Подпись товара правит
 * администратор, а вид числа один на всю игру, — и то и другое знает клиент (src/core/i18n/noticeText.ts).
 */

import { saveNotices } from './notices.js';
import { serverNumber } from './game-params.js';
import { playerNameSql } from './player-names.js';

export const TELL_EVERY_MIN = serverNumber('market.notice_every_min', { default: 10, min: 0, max: 1440 });

/** Заявок за один проход зачистки: остальные дождутся следующего. */
const BATCH = 200;

/** Чужое имя в текст — без скобок: они значат «подставить». */
const plainName = (name) => String(name ?? 'Игрок').replace(/[{}]/g, '');

export async function initMarketNoticeColumns(pool) {
  // told_filled — о каком исполнении хозяин уже знает; notice_id — уведомление, которое ещё можно заменить.
  await pool.query(`
    ALTER TABLE market_orders
      ADD COLUMN IF NOT EXISTS told_filled NUMERIC NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS told_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS notice_id BIGINT;
  `);
  await pool.query(`
    ALTER TABLE market_direct_offers
      ADD COLUMN IF NOT EXISTS notice_id BIGINT,
      ADD COLUMN IF NOT EXISTS notice_at TIMESTAMPTZ;
  `);
}

/** Прежнее уведомление о том же, если игрок его ещё не получил: два подряд об одной заявке — уже шум. */
async function dropUnread(client, noticeId) {
  if (noticeId) await client.query('DELETE FROM player_notices WHERE id = $1 AND NOT received', [noticeId]);
}

// ── Заявки ──────────────────────────────────────────────────────────────────

/** Чистая часть: что написать о заявке. `sum` — получено за вычетом комиссии или уплачено вместе с ней. */
export function orderNotice({ status, order_type: type, resource, quantity, filled, sum }) {
  const sell = type === 'sell';
  const side = sell ? 'Продажа' : 'Покупка';
  const good = `«{${resource}}»`;
  const vault = { to: 'market', tab: 'global', players: 'vault', good: resource };
  const part = `${side} ${good}: ${sell ? 'продано' : 'куплено'} {${filled}} из {${quantity}} за {${sum}} ₡`;
  if (status === 'filled') {
    return {
      tone: 'success',
      title: 'Ваша заявка исполнена',
      message: `${side} ${good}: {${quantity}} за {${sum}} ₡. ${sell ? 'Кредиты' : 'Товар'} в сейфе биржи.`,
      link: vault,
    };
  }
  if (status === 'expired') {
    const back = sell ? 'товар вернулся в сейф биржи' : 'кредиты вернулись в сейф биржи';
    return {
      tone: 'info',
      title: 'Срок вашей заявки вышел',
      message: Number(filled) > 0 ? `${part}, остальное не успели: ${back}.` : `${side} ${good}, {${quantity}}: никто не откликнулся, ${back}.`,
      link: { to: 'market', tab: 'global', players: 'orders', good: resource },
    };
  }
  return { tone: 'info', title: 'Ваша заявка исполнена частью', message: `${part}. Остальное ждёт.`, link: vault };
}

/**
 * Сказать хозяину заявки, что с ней стало, — если есть что и если пора.
 * @returns записанные уведомления (передать в pushNotices после COMMIT)
 */
export async function tellOrderOwner(client, orderId) {
  const { rows } = await client.query(
    `SELECT o.player_id, o.order_type, o.resource, o.status, o.notice_id,
            trim_scale(o.quantity)::text AS quantity, trim_scale(o.quantity_filled)::text AS filled,
            o.quantity_filled > o.told_filled AS has_news,
            o.told_at IS NOT NULL AND o.told_at > NOW() - make_interval(secs => $2) AS too_soon,
            COALESCE(u.service_account, FALSE) AS is_service,
            trim_scale(COALESCE((
              SELECT SUM(CASE WHEN o.order_type = 'sell' THEN t.total_amount - COALESCE(t.seller_fee, 0)
                              ELSE t.total_amount + COALESCE(t.buyer_fee, 0) END)
                FROM market_trades t WHERE t.sell_order_id = o.id OR t.buy_order_id = o.id), 0))::text AS sum
       FROM market_orders o JOIN users u ON u.id = o.player_id
      WHERE o.id = $1`,
    [orderId, TELL_EVERY_MIN.get() * 60],
  );
  const order = rows[0];
  if (!order || order.is_service || !['partial', 'filled', 'expired'].includes(order.status)) return [];
  if (order.status === 'partial' && (!order.has_news || order.too_soon)) return [];

  await dropUnread(client, order.notice_id);
  const saved = await saveNotices(client, [{ playerId: order.player_id, ...orderNotice(order) }]);
  await client.query('UPDATE market_orders SET told_filled = quantity_filled, told_at = NOW(), notice_id = $2 WHERE id = $1', [
    orderId, saved[0]?.id ?? null,
  ]);
  return saved;
}

/** Что исполнилось сразу при постановке, игрок видит в форме — говорить будем о следующих сделках. */
export const markOrderSeen = (client, orderId) =>
  client.query('UPDATE market_orders SET told_filled = quantity_filled WHERE id = $1', [orderId]);

/** Частичные исполнения, о которых в свой момент было рано говорить. Зовёт зачистка биржи. */
export async function tellWaitingFills(client) {
  const { rows } = await client.query(
    `SELECT o.id FROM market_orders o JOIN users u ON u.id = o.player_id
      WHERE o.status = 'partial' AND o.quantity_filled > o.told_filled AND NOT COALESCE(u.service_account, FALSE)
        AND (o.told_at IS NULL OR o.told_at <= NOW() - make_interval(secs => $1))
      ORDER BY o.told_at NULLS FIRST LIMIT $2`,
    [TELL_EVERY_MIN.get() * 60, BATCH],
  );
  const saved = [];
  for (const { id } of rows) saved.push(...(await tellOrderOwner(client, id)));
  return saved;
}

// ── Предложения одному игроку ───────────────────────────────────────────────

const OFFERS_LINK = { to: 'market', tab: 'global', players: 'offers' };
const goods = (resource, amount) => `«{${resource}}», {${amount}}`;

/** Предложение вместе с именами сторон — одним запросом. */
async function readOffer(client, offerId) {
  const { rows } = await client.query(
    `SELECT o.id, o.seller_id, o.buyer_id, o.notice_id, o.offer_resource, trim_scale(o.offer_amount)::text AS offer_amount,
            trim_scale(o.want_credits)::text AS want_credits, o.want_resource, trim_scale(o.want_amount)::text AS want_amount,
            ${playerNameSql('s')} AS seller_name, CASE WHEN b.id IS NOT NULL THEN ${playerNameSql('b')} END AS buyer_name
       FROM market_direct_offers o JOIN users s ON s.id = o.seller_id LEFT JOIN users b ON b.id = o.buyer_id
      WHERE o.id = $1`,
    [offerId],
  );
  return rows[0];
}

/**
 * Адресату — о новом предложении. От одного игрока — не чаще раза в TELL_EVERY_MIN минут: полсотни предложений подряд
 * завалили бы чужой «Журнал», а посмотреть их все можно по первому же уведомлению.
 */
export async function tellOfferCame(client, offerId) {
  const offer = await readOffer(client, offerId);
  if (!offer?.buyer_id) return [];
  const recent = await client.query(
    `SELECT 1 FROM market_direct_offers WHERE seller_id = $1 AND buyer_id = $2 AND notice_at > NOW() - make_interval(secs => $3) LIMIT 1`,
    [offer.seller_id, offer.buyer_id, TELL_EVERY_MIN.get() * 60],
  );
  if (recent.rowCount > 0) return [];
  const price = offer.want_credits === null ? goods(offer.want_resource, offer.want_amount) : `{${offer.want_credits}} ₡`;
  const saved = await saveNotices(client, [{
    playerId: offer.buyer_id,
    title: `Предложение от игрока ${plainName(offer.seller_name)}`,
    message: `Отдаёт ${goods(offer.offer_resource, offer.offer_amount)} — просит ${price}.`,
    link: OFFERS_LINK,
  }]);
  if (saved[0]) await client.query('UPDATE market_direct_offers SET notice_id = $2, notice_at = NOW() WHERE id = $1', [offerId, saved[0].id]);
  return saved;
}

/**
 * Автору — чем кончилось: `accepted`, `declined`, `expired`; `cancelled` он сделал сам. У адресата заодно пропадает
 * неполученное «Предложение от…»: открывать там уже нечего.
 * @param received что пришло автору на самом деле, за вычетом комиссии
 */
export async function tellOfferClosed(client, offerId, status, received = null) {
  const offer = await readOffer(client, offerId);
  if (!offer) return [];
  await dropUnread(client, offer.notice_id);
  const what = goods(offer.offer_resource, offer.offer_amount);
  const who = plainName(offer.buyer_name);
  const notice = {
    accepted: () => ({
      tone: 'success',
      title: 'Ваше предложение принято',
      message: `${who}: ${what}. Получено ${offer.want_credits === null ? goods(offer.want_resource, received) : `{${received}} ₡`} — уже в сейфе биржи.`,
      link: { ...OFFERS_LINK, players: 'vault', ...(offer.want_resource && { good: offer.want_resource }) },
    }),
    declined: () => ({ title: 'Ваше предложение отклонено', message: `${who}: ${what}. Товар вернулся в сейф биржи.`, link: OFFERS_LINK }),
    expired: () => ({ title: 'Срок вашего предложения вышел', message: `${what}: никто не принял, товар вернулся в сейф биржи.`, link: OFFERS_LINK }),
  }[status];
  // Отменил сам — писать нечего: ключа для `cancelled` здесь нет.
  return notice ? saveNotices(client, [{ playerId: offer.seller_id, ...notice() }]) : [];
}
