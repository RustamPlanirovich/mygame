/**
 * ЧТО СДЕЛАЮТ КНОПКИ «ПРОДАТЬ» И «КУПИТЬ» НА «СПОТЕ» (bigplan 73).
 *
 * Сделка сама урезает количество до запаса, места на складе и денег, а форма об этом молчала: набрали 1000,
 * продалось 80. Здесь тот же расчёт до нажатия — на кнопке стоит настоящее число, рядом написано, чем оно
 * ограничено, а у серой кнопки — причина. Проводит сделку по-прежнему стор (`sellResource`, `buyResource`).
 */
import type Decimal from 'break_eternity.js';
import { D, formatNumber, formatPrice } from '../math/format';
import { buyPreview } from './storageRoom';

export interface SpotDeal {
  /** Сколько сменит хозяина на самом деле; ноль — кнопка не нажимается. */
  amount: Decimal;
  credits: Decimal;
  /** Почему кнопка серая; null — нажимается. */
  refusal: string | null;
  /** Почему выйдет меньше, чем набрано; null — выйдет всё. */
  note: string | null;
}

/**
 * Штуки в кнопке и подписи: «100», «39 499», «43.3» — «100.0 руды» читалось бы дробью.
 *
 * Запись выбирает величина, а не дробная часть (bigplan 77): запас у предела склада дрожит между 39 499,8 и 39 500, и
 * кнопка несколько раз в секунду меняла «39.50K» на «39 500». Вниз — чтобы не обещать единицу, которой ещё нет.
 */
export function pieces(amount: Decimal): string {
  if (amount.gte(1e6)) return formatNumber(amount);
  const whole = amount.floor();
  return amount.gte(100) || amount.sub(whole).lt(0.005) ? whole.toNumber().toLocaleString('ru-RU') : formatNumber(amount);
}

const ASK_AMOUNT = 'Укажите количество.';
const none = (refusal: string): SpotDeal => ({ amount: D(0), credits: D(0), refusal, note: null });

export function sellDeal(input: { want: Decimal; have: Decimal; unitPrice: Decimal }): SpotDeal {
  const { want, have, unitPrice } = input;
  // Крошки меньше показываемых сотых: «продать 0.00» ничего не значит.
  if (have.lt(0.01)) return none('На складе этого нет.');
  if (want.lte(0)) return none(ASK_AMOUNT);
  const amount = want.min(have);
  return {
    amount,
    credits: unitPrice.mul(amount),
    refusal: null,
    note: pieces(amount) !== pieces(want) ? `На складе только ${pieces(have)}.` : null,
  };
}

export function buyDeal(input: {
  want: Decimal;
  have: Decimal;
  cap: Decimal;
  credits: Decimal;
  unitPrice: Decimal;
  /** Чем закрыта покупка (spotBuyLock); null — рынок этот товар продаёт. */
  lock: string | null;
}): SpotDeal {
  const { want, have, cap, credits, unitPrice, lock } = input;
  if (lock) return none(lock);
  const room = cap.sub(have).max(0);
  if (room.lt(0.01)) return none('Склад полон: продайте часть или постройте ещё склад.');
  if (want.lte(0)) return none(ASK_AMOUNT);
  const { buys, cost, limit } = buyPreview({ want, room, credits, unitPrice });
  if (buys.lt(0.01)) return none(`Не хватает ${formatPrice(cost.sub(credits.max(0)))} ₡.`);
  return {
    amount: buys,
    credits: cost,
    refusal: null,
    note:
      limit === null || pieces(buys) === pieces(want)
        ? null
        : limit === 'room'
          ? `Больше не влезет: свободно ${pieces(room)}.`
          : 'На большее не хватит кредитов.',
  };
}
