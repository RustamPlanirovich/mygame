import crypto from 'node:crypto';
import { stepGuildLending } from './lending.js';
import { realtimeHub } from '../realtime.js';
import { guildNameKey } from '../guild-rules.js';
import { pushLoanNotices } from '../p2p-notices.js';
import { RESOURCE_REFERENCE_PRICES } from '../market-sim/universe.js';
import { placeMarketOrder, closeOrderAndRefund } from '../market.js';
import { pushNotices } from '../notices.js';
import { acquireMarketLock, beginTx, lockVaultRows, vaultCredit, vaultDebit,
  dbUnits, VAULT_CREDITS } from '../market-vault.js';
import { GUILD_KEY, GUILD_NAME, INITIAL_CAPITAL, INITIAL_STOCK, RESOURCES,
  STEP_MS, initialState, stepEconomy, publicDevelopment } from './engine.js';

/** Единственный экземпляр организации. Данные и стартовый капитал фиксируются вместе. */
export async function initTradingGuild(pool, now = Date.now()) {
  const client = await beginTx(pool);
  try {
    await acquireMarketLock(client);
    await client.query(`CREATE TABLE IF NOT EXISTS trading_guild_state (
      guild_id UUID PRIMARY KEY REFERENCES guilds(id),
      player_id INTEGER UNIQUE NOT NULL REFERENCES users(id),
      state JSONB NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);

    const existing = await client.query('SELECT guild_id FROM trading_guild_state');
    if (existing.rowCount) {
      await client.query('COMMIT');
      return existing.rows[0].guild_id;
    }
    // Пустой пароль verifyPassword никогда не принимает. Флаг дополнительно запрещает сессии.
    const account = await client.query(`INSERT INTO users (email, password, service_account)
      VALUES ($1, '', TRUE) RETURNING id`, [`${GUILD_NAME}@trade.invalid`]);
    const playerId = account.rows[0].id;
    const guild = await client.query(`INSERT INTO guilds (name, tag, leader_id, organization_key, max_members, name_key)
      VALUES ($1, 'ГВТ', $2, $3, 0, $4) RETURNING id`, [GUILD_NAME, playerId, GUILD_KEY, guildNameKey(GUILD_NAME)]);
    const guildId = guild.rows[0].id;
    await client.query(`INSERT INTO traders (player_id, player_name, guild_id) VALUES ($1, $2, $3)`,
      [playerId, GUILD_NAME, guildId]);
    await lockVaultRows(client, [...RESOURCES, VAULT_CREDITS].map(resource => ({ playerId, resource })));
    for (const resource of [...RESOURCES, VAULT_CREDITS]) {
      await vaultCredit(client, playerId, resource,
        dbUnits(resource === VAULT_CREDITS ? INITIAL_CAPITAL : INITIAL_STOCK), 'guild_initial_capital', guildId);
    }
    await client.query(`INSERT INTO trading_guild_state (guild_id, player_id, state) VALUES ($1, $2, $3::jsonb)`,
      [guildId, playerId, JSON.stringify(initialState(now, crypto.randomInt(0, 2147483647)))]);
    await client.query('COMMIT');
    return guildId;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

/** Весь шаг — одна транзакция с тем же первым локом, что у торговли людей. */
export async function stepTradingGuild(pool, { now = Date.now(), enabled = true, lendingEnabled = false } = {}) {
  const client = await beginTx(pool);
  let announcement = null;
  // Хозяевам заявок, которые гильдия исполнила: записаны вместе со сделкой, уходят после COMMIT.
  const notices = [];
  try {
    await acquireMarketLock(client);
    const result = await client.query('SELECT * FROM trading_guild_state FOR UPDATE');
    const row = result.rows[0];
    const economyDue = row && now >= row.state.lastAt + STEP_MS;
    const lendingChanged = row && Boolean(row.state.lendingEnabled) !== Boolean(enabled && lendingEnabled);
    if (!row || (enabled === row.enabled && !lendingChanged && (!enabled || !economyDue))) {
      await client.query('COMMIT');
      return false;
    }
    // Старые остатки возвращаются общим сервисом до расчёта новых потребностей.
    if (!enabled || economyDue || enabled !== row.enabled) {
      const open = await client.query(`SELECT * FROM market_orders
        WHERE player_id = $1 AND status IN ('open', 'partial') ORDER BY id FOR UPDATE`, [row.player_id]);
      for (const order of open.rows) await closeOrderAndRefund(client, order, 'cancelled');
    }
    let state = row.state;
    // Время выключенной службы не превращается в офлайн-производство при её возврате.
    if (enabled && !row.enabled) state = { ...state, lastAt: now - STEP_MS };
    if (enabled) {
      const funds = await client.query(`SELECT resource, available::text AS available FROM market_vault WHERE player_id = $1`, [row.player_id]);
      const quotes = await client.query('SELECT resource, price FROM market_sim_resource_quotes');
      const depth = await client.query(`SELECT resource, order_type, price_per_unit::text AS price,
        SUM(LEAST(quantity - quantity_filled, 1000))::text AS quantity FROM market_orders
        WHERE player_id <> $1 AND status IN ('open', 'partial') AND expires_at > NOW()
          AND created_at < NOW() - INTERVAL '1 minute' AND resource = ANY($2::text[])
        GROUP BY resource, order_type, price_per_unit`, [row.player_id, RESOURCES]);
      const liquidity = {};
      for (const order of depth.rows) {
        const reference = RESOURCE_REFERENCE_PRICES[order.resource];
        const price = Number(order.price);
        if (price < reference * 0.5 || price > reference * 1.5) continue;
        const key = `${order.resource}:${order.order_type}`;
        // Суммы нужны только до порога 400: не переводим огромные объёмы в Number.
        const quantity = dbUnits(order.quantity);
        const bounded = quantity > dbUnits('1000') ? 1000 : Number(order.quantity);
        liquidity[key] = String(Math.min(1000, Number(liquidity[key] ?? 0) + bounded));
      }
      const next = stepEconomy(state,
        Object.fromEntries(funds.rows.map(r => [r.resource, r.available])),
        Object.fromEntries(quotes.rows.map(r => [r.resource, r.price])), now, liquidity);
      if (next) {
        await lockVaultRows(client, [...RESOURCES, VAULT_CREDITS].map(resource => ({ playerId: row.player_id, resource })));
        const refId = `${row.guild_id}:${now}`;
        for (const change of next.changes) {
          const amount = dbUnits(change.amount);
          await (amount > 0n ? vaultCredit : vaultDebit)(client, row.player_id, change.resource,
            amount > 0n ? amount : -amount, change.reason, refId);
        }
        for (const order of next.orders) {
          await placeMarketOrder(client, { playerId: row.player_id, ...order, organization: true, now, notices });
        }
        state = next.state;
        if (now - (state.lastAnnouncedAt ?? 0) >= 30 * 60 * 1000) {
          const offer = await client.query(`SELECT id, resource, quantity::text AS quantity,
            (quantity - quantity_filled)::text AS remaining, price_per_unit::text AS price, created_at
            FROM market_orders WHERE player_id = $1 AND order_type = 'buy'
            AND status IN ('open', 'partial') ORDER BY resource LIMIT 1`, [row.player_id]);
          const order = offer.rows[0];
          if (order) {
            announcement = { id: order.id, playerName: GUILD_NAME, type: 'buy', resource: order.resource,
              quantity: order.quantity, quantityRemaining: order.remaining, pricePerUnit: order.price,
              createdAt: new Date(order.created_at).getTime() };
            state.lastAnnouncedAt = now;
          }
        }
      }
    } else {
      state = { ...state, lastAt: now };
    }
    if (lendingEnabled || state.lendingEnabled) {
      await stepGuildLending(client, row, state, now, enabled && lendingEnabled);
      state.lendingEnabled = enabled && lendingEnabled;
    }
    await client.query(`UPDATE trading_guild_state SET state = $1::jsonb, enabled = $2, updated_at = NOW() WHERE guild_id = $3`,
      [JSON.stringify(state), enabled, row.guild_id]);
    await client.query(`UPDATE guilds SET level = $1, treasury = (
      SELECT available + locked FROM market_vault WHERE player_id = $2 AND resource = $3
    ) WHERE id = $4`, [1 + state.completed, row.player_id, VAULT_CREDITS, row.guild_id]);
    await client.query('COMMIT');
    await pushLoanNotices(client);
    pushNotices(notices);
    if (announcement) {
      // Не откатываем уже завершённую сделку из-за недоступного уведомления.
      try { realtimeHub.broadcast('market.order.created', announcement); }
      catch (error) { console.error('[trading-guild] уведомление не отправлено:', error.message); }
    }
    return true;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

export async function getTradingGuildDevelopments(pool) {
  const result = await pool.query('SELECT guild_id, state, enabled FROM trading_guild_state');
  return new Map(result.rows.map(row => [row.guild_id, publicDevelopment(row.state, row.enabled)]));
}

let timer;
let running;
export async function startTradingGuild(pool) {
  await initTradingGuild(pool);
  const tick = () => {
    if (running) return running;
    running = stepTradingGuild(pool, { enabled: process.env.TRADING_GUILD_ENABLED !== '0', lendingEnabled: process.env.TRADING_GUILD_LENDING_ENABLED !== '0' })
      .catch(error => console.error('[trading-guild] шаг не выполнен:', error.message))
      .finally(() => { running = null; });
    return running;
  };
  await tick();
  clearInterval(timer);
  timer = setInterval(tick, 30_000);
  timer.unref();
}

export async function stopTradingGuild() {
  clearInterval(timer);
  await running;
}
