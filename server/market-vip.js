/**
 * ОБОРОТ ДЛЯ СТАТУСА VIP (аудит 12.2026, п. 136).
 *
 * VIP — вдвое меньшая комиссия навсегда. Давался он за total_volume, то есть за любую сделку:
 * «10 руды по 100 000 ₡» между двумя своими аккаунтами стоила 40 000 ₡ комиссии и сразу давала
 * скидку обоим. Теперь порог сравнивается с отдельным счётчиком traders.vip_volume, куда идёт
 * не всё:
 *   - цена сделки должна быть рядом с котировкой. Берётся именно котировка симулятора: сделки
 *     игроков на неё не влияют, а «последнюю цену» двое своих нарисовали бы сами;
 *   - два игрока дают друг другу не больше части порога. Цена этого не ловит: по рыночной цене
 *     один и тот же товар можно гонять по кругу сколько угодно;
 *   - прямые предложения (market-vault.js) не засчитываются вовсе, как и раньше: там партнёра и
 *     цену выбирают сами.
 * Сделки с гильдией торговцев пределом на партнёра не ограничены: это сервер, а не «свой», и при
 * маленьком числе игроков без них до порога было бы не дойти. Проверка цены действует и для них.
 * Персонажи сети (server/characters) — обычные партнёры с пределом: их несколько.
 *
 * total_volume по-прежнему считает всё: это статистика и таблица лидеров.
 */

import { GUILD_FEE } from './guild-bonuses.js';
import { RESOURCE_REFERENCE_PRICES } from './market-sim/universe.js';
import { dbUnits, fromUnits } from './market-vault.js';
import { serverNumber } from './game-params.js';

/**
 * Насколько цена может отличаться от рыночной, %. По умолчанию — тот же коридор 0,5–1,5, который
 * гильдия торговцев считает настоящим спросом (trading-guild/index.js). Уже нельзя: сама она
 * покупает на 25–30% дешевле и продаёт на 35–45% дороже, и обычная торговля выпала бы из зачёта.
 */
export const VIP_PRICE_TOLERANCE = serverNumber('market.vip_price_tolerance', { default: 50, min: 1, max: 1000 });

/** Сколько от порога VIP могут дать сделки с одним игроком, %. 25 — нужны хотя бы четверо. */
export const VIP_PARTNER_SHARE = serverNumber('market.vip_partner_share', { default: 25, min: 1, max: 100 });

/** Колонка и таблица зачёта. Идемпотентно; на готовой базе ни одна таблица не блокируется. */
export async function initVipTables(pool) {
  /*
   * Перенос одной командой и ровно один раз — вместе с появлением колонки. Счётчик начинается с
   * прежнего оборота: полученный VIP остаётся, и накопленное на пути к нему — тоже. Позже такой
   * перенос засчитал бы сделки, которые новые правила отклонили, поэтому у колонки сразу есть
   * умолчание 0: строку без явного значения добавляют и гильдии, и прежняя версия сервера после
   * отката.
   */
  await pool.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_attribute
                      WHERE attrelid = 'traders'::regclass AND attname = 'vip_volume' AND NOT attisdropped) THEN
        ALTER TABLE traders ADD COLUMN vip_volume NUMERIC;
        UPDATE traders SET vip_volume = COALESCE(total_volume, 0);
        ALTER TABLE traders ALTER COLUMN vip_volume SET DEFAULT 0, ALTER COLUMN vip_volume SET NOT NULL;
      END IF;
    END $$;
  `);
  // Одна строка на пару, меньший номер первым: сделка даёт обоим поровну.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS market_vip_pairs (
      player_a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      player_b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      counted NUMERIC NOT NULL DEFAULT 0,
      PRIMARY KEY (player_a, player_b),
      CHECK (player_a < player_b)
    );
  `);
  // Удаление игрока каскадом ищет строки и по второй колонке.
  await pool.query('CREATE INDEX IF NOT EXISTS idx_market_vip_pairs_b ON market_vip_pairs(player_b);');
}

/** Рядом ли цена сделки с рыночной. */
export function isFairPrice(price, marketPrice, tolerancePercent = VIP_PRICE_TOLERANCE.get()) {
  if (!(price > 0) || !(marketPrice > 0)) return false;
  // 1e-9 — запас на двоичную запись: цена ровно на границе допуска проходит.
  return Math.abs(price / marketPrice - 1) * 100 <= tolerancePercent + 1e-9;
}

/** Предел зачёта с одним игроком, в юнитах сейфа. */
export function partnerCapUnits(sharePercent = VIP_PARTNER_SHARE.get()) {
  return (dbUnits(String(GUILD_FEE.VIP_VOLUME)) * BigInt(Math.round(sharePercent * 100))) / 10_000n;
}

/** Котировка симулятора; её ещё нет — опорная цена ресурса. */
export async function readMarketPrice(client, resource) {
  const quote = await client.query('SELECT price FROM market_sim_resource_quotes WHERE resource = $1', [resource]);
  const price = Number(quote.rows[0]?.price);
  return price > 0 ? price : RESOURCE_REFERENCE_PRICES[resource];
}

/**
 * Какую часть сделки засчитать обеим сторонам. Возвращает сумму строкой для NUMERIC.
 *
 * Вызывать под локом биржи: предел пары читается и пишется двумя запросами.
 *
 * @param {boolean} withMerchants одна из сторон — служебный счёт гильдии торговцев
 */
export async function countVipTurnover(client, { buyerId, sellerId, withMerchants, price, marketPrice, grossU }) {
  if (!isFairPrice(price, marketPrice)) return '0';
  if (withMerchants) return fromUnits(grossU);

  const pair = [Math.min(buyerId, sellerId), Math.max(buyerId, sellerId)];
  const row = await client.query(
    'SELECT counted::text AS counted FROM market_vip_pairs WHERE player_a = $1 AND player_b = $2', pair
  );
  const roomU = partnerCapUnits() - dbUnits(row.rows[0]?.counted ?? '0');
  if (roomU <= 0n) return '0';
  const counted = fromUnits(grossU < roomU ? grossU : roomU);
  await client.query(
    `INSERT INTO market_vip_pairs (player_a, player_b, counted) VALUES ($1, $2, $3::numeric)
     ON CONFLICT (player_a, player_b) DO UPDATE SET counted = market_vip_pairs.counted + EXCLUDED.counted`,
    [...pair, counted]
  );
  return counted;
}
