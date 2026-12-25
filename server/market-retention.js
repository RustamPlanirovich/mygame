/**
 * Индексы и очистка таблиц биржи (аудит 12.2026, пп. 90 и 91).
 *
 * ЗАЧЕМ. Даже без единого игрока гильдия торговцев пишет около 8 000 строк журнала сейфа и
 * 2 000 ордеров в сутки. Ничего из этого не удалялось, и к декабрю 2026 в журнале рабочей базы
 * лежало 858 тысяч строк.
 *
 * ПОЧЕМУ НЕ В initDb. Там действует statement_timeout 15 с, а обычный CREATE INDEX запрещает
 * запись в таблицу на всё время построения: на большой базе старт сервера либо упал бы, либо
 * остановил торговлю. Поэтому индексы создаются CONCURRENTLY, фоном, уже на работающем сервере;
 * не получилось — игра работает как прежде, попробуем через час.
 *
 * ПОЧЕМУ ПАЧКАМИ. Один DELETE на сотни тысяч строк держал бы их блокировки и соединение
 * минутами. Пачка — отдельная короткая транзакция, занятые строки пропускаются (SKIP LOCKED),
 * между пачками пауза.
 *
 * ЧТО НЕ УДАЛЯЕТСЯ НИКОГДА, сколько бы ему ни было лет: живые ордера, ордера с невозвращённым
 * обеспечением, сделки с незакрытым расчётом, последняя строка журнала по каждой паре
 * (игрок, ресурс) — от неё сходится баланс, см. findLedgerMismatches.
 */

import { describeError } from './error-detail.js';

/** Сколько хранить, в сутках. */
export const RETENTION_DAYS = {
  /** Журнал служебных счетов: производство и ордера гильдии торговцев. */
  serviceLedger: 30,
  /** Журнал игроков: по нему разбирают жалобы «куда делись кредиты». */
  playerLedger: 180,
  /** Ордера, снятые или истёкшие без единого исполнения. */
  emptyOrders: 30,
  /** Сделки и исполненные по ним ордера. */
  trades: 180,
  /** Реальные цены; график показывает не больше недели. */
  prices: 30,
  /** Журналы ИИ-оракула и офлайн-трейдера. */
  logs: 30,
  /** Уведомления игроку (notices.js): полученные лежат уже в его партии, а неполученные за месяц — не весть. */
  notices: 30,
  /**
   * Операции сейфа удалённых игр. Нужны, пока клиент может переспросить об исходе, — минуты, а не
   * сутки. Старый запрос позже не пройдёт и без этой строки: у него устарела ревизия сейва.
   */
  vaultOps: 30,
};

/** Сколько последних сообщений чата оставлять каждой гильдии. */
export const GUILD_CHAT_KEEP = 1000;

const RUN_INTERVAL_MS = 60 * 60 * 1000;
/** Даём серверу подняться и принять игроков: очистка не срочная. */
const FIRST_RUN_DELAY_MS = 60_000;

const DEFAULTS = {
  batchSize: 2000,
  pauseMs: 150,
  /** Потолок пачек на таблицу за прогон: первая чистка растянется на пару часов, и это нормально. */
  maxBatches: 200,
};

/** Один прогон на всю базу: при перезапуске минуту живут два процесса. Ключ — 'MRET' в hex. */
const RETENTION_LOCK_KEY = 0x4d524554;

const INDEXES = [
  // Без двух первых удаление ордера проверяет внешний ключ чтением всей market_trades:
  // 500 ордеров удалялись 17 секунд. На них же спотыкалось удаление игрока (п. 175).
  { name: 'idx_trades_buy_order', on: 'market_trades(buy_order_id)' },
  { name: 'idx_trades_sell_order', on: 'market_trades(sell_order_id)' },
  { name: 'idx_trades_buyer_time', on: 'market_trades(buyer_id, executed_at DESC)' },
  { name: 'idx_trades_seller_time', on: 'market_trades(seller_id, executed_at DESC)' },
  { name: 'idx_price_real', on: 'market_price_history(resource, recorded_at DESC) WHERE synthetic = FALSE' },
];

/** null — индекса нет, false — остался недостроенным, true — готов. */
async function indexState(client, name) {
  const found = await client.query(
    'SELECT i.indisvalid AS valid FROM pg_index i WHERE i.indexrelid = to_regclass($1)',
    [name]
  );
  return found.rows[0]?.valid ?? null;
}

/**
 * Достроить недостающие индексы. Не бросает: каждый индекс сам по себе, сбой одного не мешает
 * остальным. Возвращает имена тех, что готовы к работе.
 *
 * @param client выделенное соединение: на нём снимается statement_timeout
 */
export async function ensureMarketIndexes(client) {
  // Построение большой таблицы дольше обычных 15 с, а ожидание чужих транзакций — ограничено.
  await client.query("SET statement_timeout = 0; SET lock_timeout = '60s'");
  const ready = new Set();
  for (const { name, on } of INDEXES) {
    try {
      const state = await indexState(client, name);
      if (state !== true) {
        // Прерванный CONCURRENTLY оставляет негодный индекс: он замедляет запись, но не читается,
        // а IF NOT EXISTS счёл бы его готовым навсегда.
        if (state === false) await client.query(`DROP INDEX CONCURRENTLY IF EXISTS ${name}`);
        await client.query(`CREATE INDEX CONCURRENTLY ${name} ON ${on}`);
        console.log(`[market-retention] построен индекс ${name}`);
      }
      ready.add(name);
    } catch (e) {
      console.error(`[market-retention] индекс ${name} не построен, повтор через час:`, describeError(e));
    }
  }
  await client.query('RESET statement_timeout; RESET lock_timeout');
  return ready;
}

/** Прогон очистки одной таблицы: зовём step, пока он не скажет «всё» или не выйдет лимит. */
async function inBatches(ctx, step) {
  let removed = 0;
  for (let i = 0; i < ctx.maxBatches && !ctx.isStopped(); i += 1) {
    if (i > 0 && ctx.pauseMs > 0) await ctx.sleep(ctx.pauseMs);
    await ctx.client.query('BEGIN');
    let result;
    try {
      // Ждать кого-либо очистке незачем: не вышло сейчас — выйдет через час.
      await ctx.client.query("SET LOCAL lock_timeout = '1s'");
      result = await step();
      await ctx.client.query('COMMIT');
    } catch (e) {
      await ctx.client.query('ROLLBACK').catch(() => {});
      throw e;
    }
    removed += result.removed;
    if (result.done) break;
  }
  return removed;
}

/** Простой случай: DELETE по подзапросу с LIMIT; закончили, когда пачка неполная. */
function deleteBatch(ctx, sql, params = []) {
  return inBatches(ctx, async () => {
    const result = await ctx.client.query(sql, [ctx.batchSize, ...params]);
    return { removed: result.rowCount, done: result.rowCount < ctx.batchSize };
  });
}

/**
 * Журнал сейфа. Идём по id от старых к новым и останавливаемся на первой строке моложе срока:
 * id и created_at растут вместе, поэтому индекс по дате не нужен, а прогон «удалять нечего»
 * читает одну страницу, а не всю таблицу.
 */
function purgeLedger(ctx, whose, playerParam, days) {
  let cursor = '0';
  return inBatches(ctx, async () => {
    const result = await ctx.client.query(
      `WITH page AS MATERIALIZED (
         SELECT id, player_id, resource, created_at < NOW() - ($4::int * INTERVAL '1 day') AS old
           FROM market_vault_ledger
          WHERE ${whose} AND id > $2::bigint
          ORDER BY id
          LIMIT $3
       ), keep AS (
         SELECT t.id
           FROM (SELECT player_id, resource, MAX(id) AS id FROM page GROUP BY player_id, resource) t
          WHERE NOT EXISTS (SELECT 1 FROM market_vault_ledger n
                             WHERE n.player_id = t.player_id AND n.resource = t.resource AND n.id > t.id)
       ), gone AS (
         DELETE FROM market_vault_ledger l
          USING page p
          WHERE l.id = p.id AND p.old AND NOT EXISTS (SELECT 1 FROM keep k WHERE k.id = p.id)
         RETURNING 1
       )
       SELECT (SELECT MAX(id) FROM page)::text AS last_id,
              (SELECT COUNT(*) FROM page)::int AS seen,
              (SELECT COALESCE(BOOL_OR(NOT old), FALSE) FROM page) AS reached_fresh,
              (SELECT COUNT(*) FROM gone)::int AS removed`,
      [playerParam, cursor, ctx.batchSize, days]
    );
    const row = result.rows[0];
    cursor = row.last_id ?? cursor;
    return { removed: row.removed, done: row.reached_fresh || row.seen < ctx.batchSize };
  });
}

/**
 * Вся очистка. Каждая таблица — сама по себе: сбой одной не отменяет остальные.
 *
 * @returns {Promise<Record<string, number>>} сколько строк убрано по таблицам
 */
export async function purgeMarketHistory(client, options = {}) {
  const ctx = {
    ...DEFAULTS,
    isStopped: () => false,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    ...options,
    client,
  };
  const removed = {};
  const run = async (name, table, purge) => {
    if (ctx.isStopped()) return;
    try {
      // Часть таблиц создают другие модули, и в урезанной сборке их может не быть.
      const exists = await client.query('SELECT to_regclass($1) IS NOT NULL AS ok', [table]);
      if (exists.rows[0].ok) removed[name] = await purge();
    } catch (e) {
      console.error(`[market-retention] ${name}:`, describeError(e));
    }
  };

  const service = await client.query('SELECT id FROM users WHERE service_account');
  const serviceIds = service.rows.map((r) => r.id);
  for (const playerId of serviceIds) {
    await run(`serviceLedger:${playerId}`, 'market_vault_ledger', () =>
      purgeLedger(ctx, 'player_id = $1::int', playerId, RETENTION_DAYS.serviceLedger));
  }
  await run('playerLedger', 'market_vault_ledger', () =>
    purgeLedger(ctx, 'player_id <> ALL($1::int[])', serviceIds, RETENTION_DAYS.playerLedger));

  /*
   * Удаление ордера проверяет обе ссылки из market_trades. Пока индексов по ним нет, каждая
   * проверка читает таблицу целиком, поэтому без них ордера не трогаем вовсе.
   */
  const canPurgeOrders =
    (await indexState(client, 'idx_trades_buy_order')) === true &&
    (await indexState(client, 'idx_trades_sell_order')) === true;

  if (canPurgeOrders) {
    // Отбор по расчётному состоянию, а не только по статусу: обеспечение возвращает зачистка,
    // и ордер с невозвращённым остатком — это ещё чьи-то кредиты.
    const settledOrder = `o.escrow_resource = 0 AND o.escrow_credits = 0
       AND NOT EXISTS (SELECT 1 FROM market_trades t WHERE t.buy_order_id = o.id)
       AND NOT EXISTS (SELECT 1 FROM market_trades t WHERE t.sell_order_id = o.id)`;

    await run('emptyOrders', 'market_orders', () => deleteBatch(ctx,
      `DELETE FROM market_orders WHERE id IN (
         SELECT o.id FROM market_orders o
          WHERE o.status IN ('cancelled', 'expired') AND o.quantity_filled = 0
            AND o.expires_at < NOW() - ($2::int * INTERVAL '1 day') AND ${settledOrder}
          LIMIT $1 FOR UPDATE OF o SKIP LOCKED)`,
      [RETENTION_DAYS.emptyOrders]));

    // Строки market_pending_transactions уходят каскадом, поэтому незакрытый расчёт (любой
    // статус, кроме applied) удерживает и сделку: иначе вместе с ней пропали бы чужие деньги.
    await run('trades', 'market_trades', () => deleteBatch(ctx,
      `DELETE FROM market_trades WHERE id IN (
         SELECT t.id FROM market_trades t
          WHERE t.executed_at < NOW() - ($2::int * INTERVAL '1 day')
            AND NOT EXISTS (SELECT 1 FROM market_pending_transactions p
                             WHERE p.trade_id = t.id AND p.status IS DISTINCT FROM 'applied')
          ORDER BY t.executed_at
          LIMIT $1 FOR UPDATE OF t SKIP LOCKED)`,
      [RETENTION_DAYS.trades]));

    await run('filledOrders', 'market_orders', () => deleteBatch(ctx,
      `DELETE FROM market_orders WHERE id IN (
         SELECT o.id FROM market_orders o
          WHERE o.status IN ('filled', 'cancelled', 'expired')
            AND o.expires_at < NOW() - ($2::int * INTERVAL '1 day') AND ${settledOrder}
          LIMIT $1 FOR UPDATE OF o SKIP LOCKED)`,
      [RETENTION_DAYS.trades]));
  }

  await run('prices', 'market_price_history', () => deleteBatch(ctx,
    `DELETE FROM market_price_history WHERE id IN (
       SELECT h.id FROM market_price_history h
        WHERE h.synthetic = FALSE AND h.recorded_at < NOW() - ($2::int * INTERVAL '1 day')
          AND EXISTS (SELECT 1 FROM market_price_history n
                       WHERE n.resource = h.resource AND n.synthetic = FALSE AND n.recorded_at > h.recorded_at)
        LIMIT $1)`,
    [RETENTION_DAYS.prices]));

  const byAge = { ai_oracle_logs: RETENTION_DAYS.logs, offline_trading_logs: RETENTION_DAYS.logs, player_notices: RETENTION_DAYS.notices };
  for (const [table, days] of Object.entries(byAge)) {
    await run(table, table, () => deleteBatch(ctx,
      `DELETE FROM ${table} WHERE id IN (
         SELECT id FROM ${table} WHERE created_at < NOW() - ($2::int * INTERVAL '1 day') LIMIT $1)`,
      [days]));
  }

  // Пока игра есть, её операции нужны все: по ним сейф возвращают к моменту открытой копии (п. 205).
  await run('vaultOps', 'market_vault_ops', () => deleteBatch(ctx,
    `DELETE FROM market_vault_ops WHERE (player_id, id) IN (
       SELECT o.player_id, o.id FROM market_vault_ops o
        WHERE o.created_at < NOW() - ($2::int * INTERVAL '1 day')
          AND NOT EXISTS (SELECT 1 FROM game_slots s WHERE s.id = o.slot_id) LIMIT $1)`,
    [RETENTION_DAYS.vaultOps]));

  await run('guildChat', 'guild_chat', async () => {
    const crowded = await client.query(
      'SELECT guild_id FROM guild_chat GROUP BY guild_id HAVING COUNT(*) > $1', [GUILD_CHAT_KEEP]);
    let total = 0;
    for (const { guild_id: guildId } of crowded.rows) {
      total += await deleteBatch(ctx,
        `DELETE FROM guild_chat WHERE id IN (
           SELECT id FROM guild_chat WHERE guild_id = $2
            ORDER BY created_at DESC, id DESC OFFSET $3 LIMIT $1)`,
        [guildId, GUILD_CHAT_KEEP]);
    }
    return total;
  });

  return removed;
}

/**
 * Сверка сейфа с журналом. До очистки баланс равнялся SUM(delta); теперь старое начало журнала
 * удалено, поэтому отсчёт идёт от старейшей оставшейся строки: её balance_after уже содержит всё,
 * что было до неё. Пустой ответ — расхождений нет.
 */
export async function findLedgerMismatches(client) {
  const result = await client.query(`
    WITH journal AS (
      SELECT player_id, resource, SUM(delta) AS moved,
             (ARRAY_AGG(balance_after - delta ORDER BY id))[1] AS opening
        FROM market_vault_ledger GROUP BY player_id, resource
    )
    SELECT v.player_id, v.resource, (v.available + v.locked)::text AS vault,
           COALESCE(j.opening + j.moved, 0)::text AS journal
      FROM market_vault v LEFT JOIN journal j USING (player_id, resource)
     WHERE v.available + v.locked <> COALESCE(j.opening + j.moved, 0)
        OR v.available < 0 OR v.locked < 0`);
  return result.rows;
}

/** Один прогон: индексы, затем очистка. Второй одновременный прогон молча пропускается. */
export async function runMarketRetention(pool, options = {}) {
  const client = await pool.connect();
  try {
    const lock = await client.query('SELECT pg_try_advisory_lock($1::bigint) AS mine', [RETENTION_LOCK_KEY]);
    if (!lock.rows[0].mine) return null;
    await ensureMarketIndexes(client);
    return await purgeMarketHistory(client, options);
  } finally {
    // Соединение закрываем, а не возвращаем: вместе с ним уходят лок и настройки сессии.
    client.release(true);
  }
}

let timer = null;
let firstRun = null;
let running = false;
let stopped = false;
let wake = null;

/**
 * Запустить расписание. MARKET_RETENTION=0 в окружении выключает и очистку, и постройку
 * индексов — на случай, если их нужно придержать на время разбора.
 */
export function startMarketRetention(pool) {
  if (timer || process.env.MARKET_RETENTION === '0') return;
  stopped = false;

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    const startedAt = Date.now();
    try {
      const removed = await runMarketRetention(pool, {
        isStopped: () => stopped,
        // Остановка сервера не должна ждать паузу между пачками.
        sleep: (ms) => new Promise((resolve) => {
          const pause = setTimeout(resolve, ms);
          wake = () => { clearTimeout(pause); resolve(); };
        }),
      });
      const parts = Object.entries(removed ?? {}).filter(([, count]) => count > 0);
      if (parts.length > 0) {
        console.log(`[market-retention] убрано за ${Date.now() - startedAt} мс: ` +
          parts.map(([name, count]) => `${name} ${count}`).join(', '));
      }
    } catch (e) {
      console.error('[market-retention] прогон не удался:', describeError(e));
    } finally {
      running = false;
    }
  };

  timer = setInterval(tick, RUN_INTERVAL_MS);
  timer.unref?.();
  firstRun = setTimeout(tick, FIRST_RUN_DELAY_MS);
  firstRun.unref?.();
}

export function stopMarketRetention() {
  stopped = true;
  clearInterval(timer);
  clearTimeout(firstRun);
  timer = null;
  wake?.();
}
