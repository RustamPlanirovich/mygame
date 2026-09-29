/**
 * История цены ресурса для графика (Scens/19, этап 6).
 *
 * Сырые строки market_price_history — это каждая сделка и каждая котировка симулятора:
 * за сутки их тысячи, а графику нужно сто точек. Сводим в корзины по времени: цена —
 * последняя в корзине (то, что видел бы игрок в тот момент), объём — сумма реальных сделок,
 * synthetic — если в корзине не было ни одной реальной сделки. Пустые корзины не выдумываем:
 * график с дырками честнее графика с интерполяцией, а recharts дырки рисует сам.
 *
 * Чистая функция, без pg: её проверяет тест, а SQL — одна выборка за окно.
 */

/**
 * @param {Array<{ t: number, price: number, volume: number, synthetic: boolean }>} rows — по возрастанию t
 * @param {{ bucketMs: number }} opts
 * @returns {Array<{ t: number, price: number, volume: number, synthetic: boolean }>}
 */
export function bucketPriceHistory(rows, { bucketMs }) {
  if (!(bucketMs > 0)) throw new Error('bucketMs must be positive');
  const buckets = new Map();
  for (const row of rows) {
    const t = Number(row.t);
    const price = Number(row.price);
    if (!Number.isFinite(t) || !Number.isFinite(price) || price <= 0) continue;
    const key = Math.floor(t / bucketMs) * bucketMs;
    const volume = Number(row.volume) || 0;
    const synthetic = row.synthetic === true;
    const cur = buckets.get(key);
    if (!cur) {
      buckets.set(key, { t: key, price, volume: synthetic ? 0 : volume, synthetic, lastT: t });
      continue;
    }
    if (t >= cur.lastT) {
      cur.price = price;
      cur.lastT = t;
    }
    if (!synthetic) {
      cur.volume += volume;
      cur.synthetic = false;
    }
  }
  return [...buckets.values()]
    .sort((a, b) => a.t - b.t)
    .map(({ t, price, volume, synthetic }) => ({ t, price, volume, synthetic }));
}

/** Размер корзины: окно в часах на число точек, не мельче минуты. */
export function bucketSizeMs(hours, points) {
  const h = Math.min(168, Math.max(1, Number(hours) || 24));
  const p = Math.min(288, Math.max(24, Number(points) || 96));
  return Math.max(60_000, Math.floor((h * 3_600_000) / p));
}
