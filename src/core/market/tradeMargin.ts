/**
 * «Моя маржа» по сделкам на бирже (Scens/19, этап 6).
 *
 * Гик видит спред и начинает его ловить — если ему показать, сколько он на этом сделал.
 * Считаем денежный поток за окно: проданное минус купленное минус свои комиссии. Все три числа стоят на экране рядом,
 * поэтому комиссия — отдельно, а не внутри «продано» и «куплено»: иначе её вычитали дважды (bigplan 77). Это не «прибыль» в бухгалтерском смысле (ресурс,
 * купленный час назад и проданный сейчас, попадает в два окна), а честный ответ на «сколько
 * биржа принесла или забрала за час». Старый ответ сервера без buyerFee/sellerFee — комиссия
 * делится пополам: точнее не узнать, а ноль был бы ложью.
 */

export interface MarginTrade {
  buyerId: string;
  sellerId: string;
  totalAmount: string;
  fee: string;
  buyerFee?: string;
  sellerFee?: string;
  executedAt: number;
}

export interface TradeMargin {
  /** Сумма проданного, без вычета комиссии. */
  sold: number;
  /** Сумма купленного, без комиссии. */
  bought: number;
  /** Комиссии обеих ролей. */
  fees: number;
  /** sold − bought − fees. */
  margin: number;
  /** Сделок в окне, где я был стороной. */
  count: number;
}

const num = (v: string | undefined, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export function tradeMargin(
  trades: readonly MarginTrade[],
  myId: string | null | undefined,
  sinceMs: number,
  nowMs: number = Date.now(),
): TradeMargin {
  const out: TradeMargin = { sold: 0, bought: 0, fees: 0, margin: 0, count: 0 };
  if (!myId) return out;
  const from = nowMs - Math.max(0, sinceMs);
  for (const t of trades) {
    if (t.executedAt < from || t.executedAt > nowMs) continue;
    const isSeller = t.sellerId === myId;
    const isBuyer = t.buyerId === myId;
    if (!isSeller && !isBuyer) continue;
    const total = num(t.totalAmount);
    const fee = num(t.fee);
    const sellerFee = t.sellerFee !== undefined ? num(t.sellerFee) : fee / 2;
    const buyerFee = t.buyerFee !== undefined ? num(t.buyerFee) : fee / 2;
    if (isSeller) {
      out.sold += total;
      out.fees += sellerFee;
    }
    if (isBuyer) {
      out.bought += total;
      out.fees += buyerFee;
    }
    out.count += 1;
  }
  out.margin = out.sold - out.bought - out.fees;
  return out;
}
