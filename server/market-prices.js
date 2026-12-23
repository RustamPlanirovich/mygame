/**
 * Сводка цен биржи: последняя цена, изменение и границы за сутки по каждому ресурсу.
 *
 * Вынесено из market.js, чтобы решение «какую цену показать» было чистой функцией с тестом.
 */

/**
 * Одна строка на ресурс.
 *
 * Почему LATERAL, а не DISTINCT ON: история хранит сотни тысяч котировок симулятора, и
 * `DISTINCT ON (resource) … ORDER BY recorded_at DESC` честно читал их все ради одной последней
 * сделки (230 мс на годовой базе). LATERAL идёт по индексу (resource, recorded_at DESC) и берёт
 * первую подходящую строку (аудит 12.2026, п. 90).
 *
 * Обе «последние» цены ограничены возрастом — см. describeMarketPrice.
 */
const PRICES_SQL = `
  SELECT u.resource,
         u.reference_price,
         q.price      AS sim_price,
         q.change_pct AS sim_change_pct,
         l.price      AS last_real,
         o.price      AS old_real,
         a.avg_price, a.high_price, a.low_price,
         COALESCE(a.total_volume, 0) AS total_volume
    FROM unnest($1::text[], $2::float8[]) AS u(resource, reference_price)
    LEFT JOIN market_sim_resource_quotes q ON q.resource = u.resource
    LEFT JOIN LATERAL (
      SELECT h.price FROM market_price_history h
       WHERE h.resource = u.resource AND h.synthetic = FALSE
         AND h.recorded_at > NOW() - INTERVAL '24 hours'
       ORDER BY h.recorded_at DESC LIMIT 1
    ) l ON TRUE
    LEFT JOIN LATERAL (
      SELECT h.price FROM market_price_history h
       WHERE h.resource = u.resource AND h.synthetic = FALSE
         AND h.recorded_at <= NOW() - INTERVAL '24 hours'
         AND h.recorded_at > NOW() - INTERVAL '48 hours'
       ORDER BY h.recorded_at DESC LIMIT 1
    ) o ON TRUE
    LEFT JOIN LATERAL (
      SELECT AVG(h.price) AS avg_price, MAX(h.price) AS high_price, MIN(h.price) AS low_price,
             SUM(h.volume) AS total_volume
        FROM market_price_history h
       WHERE h.resource = u.resource AND h.synthetic = FALSE
         AND h.recorded_at > NOW() - INTERVAL '24 hours'
    ) a ON TRUE`;

/** Положительное число из NUMERIC-строки либо null. */
function positive(raw) {
  if (raw === null || raw === undefined) return null;
  const value = parseFloat(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Строка запроса -> цена для клиента.
 *
 * Сделка игроков важнее котировки, но только СВЕЖАЯ. Раньше срока давности не было, и одна
 * продажа по 500 ₡ держала в списке «500 ₡, 0% за сутки» сорок дней при котировке 22,8 — игрок
 * видел цену, по которой никто не торгует (аудит 12.2026, п. 160). Сделки старше суток запрос
 * не отдаёт вовсе, и ресурс возвращается к котировке симулятора.
 *
 * Изменение за сутки считается по сделкам, только когда вчера цена тоже шла от сделки. Иначе
 * сравнивались бы сделка и котировка разного происхождения, поэтому берём изменение котировки.
 */
export function describeMarketPrice(row) {
  const reference = positive(row.reference_price) ?? 1;
  const simPrice = positive(row.sim_price);
  const quote = simPrice ?? reference;
  const lastReal = positive(row.last_real);
  const oldReal = positive(row.old_real);
  const simChange = Number(row.sim_change_pct ?? 0);

  return {
    resource: row.resource,
    lastPrice: String(lastReal ?? quote),
    avgPrice24h: String(positive(row.avg_price) ?? quote),
    highPrice24h: String(positive(row.high_price) ?? quote),
    lowPrice24h: String(positive(row.low_price) ?? quote),
    volume24h: String(positive(row.total_volume) ?? 0),
    priceChange24h:
      lastReal !== null && oldReal !== null
        ? ((lastReal - oldReal) / oldReal) * 100
        : Number.isFinite(simChange) ? simChange : 0,
    // Дополнительные поля (старые потребители их игнорируют)
    referencePrice: String(reference),
    simPrice: simPrice !== null ? String(simPrice) : null,
    hasRealTrades: lastReal !== null,
  };
}

/** Цены всех ресурсов одним запросом. */
export async function fetchMarketPrices(pool, resources, references) {
  const result = await pool.query(PRICES_SQL, [resources, references]);
  return result.rows.map(describeMarketPrice);
}
