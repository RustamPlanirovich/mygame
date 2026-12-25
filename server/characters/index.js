/**
 * СТАНЦИИ ПЕРСОНАЖЕЙ (docs/CHARACTERS_PLAN.md, раздел 6): счета, шаг хозяйства, реплики о заявках.
 *
 * Счёт — служебный (`users.service_account`): войти под ним нельзя, в рейтинги и «сейчас в игре» он не
 * попадает, опыта гильдиям его сделки не дают. Имя в игре — часть адреса до «@»: выдуманный адрес заводится
 * из имени (у игроков имя своё, см. player-names.js).
 *
 * Шаг — одна транзакция под локом биржи, как у гильдии торговцев: заявка, оплата и состояние либо
 * записаны вместе, либо не записаны вовсе. Что и почём делать, решает economy.js. У Старшей вместо
 * хозяйства — гильдия, её шаг в guild.js.
 */

import crypto from 'node:crypto';
import { postGlobalMessage } from '../chat.js';
import { serverNumber } from '../game-params.js';
import { pushGuildNotices } from '../guild-notices.js';
import { postGuildMessage } from '../guilds.js';
import { closeOrderAndRefund, placeMarketOrder } from '../market.js';
import { pushNotices } from '../notices.js';
import { acquireMarketLock, beginTx, dbUnits, lockVaultRows, vaultCredit, vaultDebit, VAULT_CREDITS } from '../market-vault.js';
import { pushLoanNotices } from '../p2p-notices.js';
import { closePlayerExchange } from '../player-exchange-cleanup.js';
import { realtimeHub } from '../realtime.js';
import { initialState, STEP_MS, stepHousehold } from './economy.js';
import { describeGuild, guildFacts, handOverGuild, initialShift, leadGuild, shiftMemory } from './guild.js';
import { stepLending, stopLending } from './lender.js';
import { BOOSTS, CAPITAL, FOREMAN, GOODS, phrase, ROSTER, say } from './roster.js';

export const TRADE_DAILY = serverNumber('character.trade_daily', { default: 10_000, min: 0, max: 1_000_000_000 });
export const CHAT_MINUTES = serverNumber('character.chat_minutes', { default: 60, min: 0, max: 1440 });
export const QUIET_ORDERS = serverNumber('character.quiet_orders', { default: 20, min: 1, max: 1000 });

const HOUR = 3_600_000;
/** Повод сказать о себе живёт два часа: дальше это уже не новость. */
const NEWS_LIFE = 2 * HOUR;
/** Когда в игре никого, реплик в шесть раз меньше: иначе вошедший увидел бы страницу разговоров с пустотой. */
const EMPTY_FACTOR = 6;
const DOMAIN = 'character.invalid';

const vaultKey = (resource) => (resource === 'credits' ? VAULT_CREDITS : resource);
const amount = (value) => dbUnits(value.toFixed(6));

/** @param {import('pg').Pool} pool */
export function createStations(pool) {
  async function transaction(action) {
    const client = await beginTx(pool);
    // Игрокам, чьи заявки станция исполнила: записаны вместе со сделкой, уходят после COMMIT.
    const notices = [];
    try {
      await acquireMarketLock(client);
      const result = await action(client, notices);
      await client.query('COMMIT');
      await pushLoanNotices(client);
      pushNotices(notices);
      return result;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  const lockRow = async (client, id) => (await client.query(
    'SELECT id, name, enabled, player_id, state FROM ai_characters WHERE id = $1 AND NOT removed FOR UPDATE', [id])).rows[0] ?? null;

  /** Завести счёт с начальным запасом. Капитал выдаётся один раз: дальше счёт только живёт. */
  async function openAccount(client, row, now) {
    const { rows: [{ id: playerId }] } = await client.query(
      "INSERT INTO users (email, password, service_account, ai_character) VALUES ($1, '', TRUE, $2) RETURNING id",
      [`${row.name}@${DOMAIN}`, row.id]);
    const { trade, guild } = ROSTER[row.id];
    let state = guild ? { ...initialShift(now), ...row.state } : null;
    if (trade) {
      await client.query('INSERT INTO traders (player_id, player_name) VALUES ($1, $2)', [playerId, row.name]);
      const start = { ...trade.stock, credits: CAPITAL };
      await lockVaultRows(client, Object.keys(start).map((resource) => ({ playerId, resource: vaultKey(resource) })));
      for (const [resource, value] of Object.entries(start)) {
        await vaultCredit(client, playerId, vaultKey(resource), amount(value), 'character_initial_capital');
      }
      state = initialState(now, crypto.randomInt(0, 2147483647));
    }
    await client.query('UPDATE ai_characters SET player_id = $2, state = $3::jsonb WHERE id = $1', [row.id, playerId, state && JSON.stringify(state)]);
    return { ...row, player_id: playerId, state };
  }

  /** Строка персонажа под замком, при нужде — с новым счётом. null — выключен или шаг ещё не пора делать. */
  async function wake(client, id, now, want) {
    let row = await lockRow(client, id);
    if (!row?.enabled) return null;
    if (!row.player_id) row = await openAccount(client, row, now);
    return want || now >= row.state.lastAt + STEP_MS ? row : null;
  }

  const saveState = (client, id, state) => client.query('UPDATE ai_characters SET state = $2::jsonb WHERE id = $1', [id, JSON.stringify(state)]);

  /** Всё, от чего зависит решение хозяйства, — одним снимком под локом. */
  async function readMarket(client, playerId, profile, now) {
    const resources = [...new Set([...Object.keys(profile.buys), ...Object.keys(profile.sells), ...Object.keys(profile.peer)])];
    const at = new Date(now);
    const vault = await client.query(
      'SELECT resource, available::float8 AS available, locked::float8 AS locked FROM market_vault WHERE player_id = $1', [playerId]);
    const quotes = await client.query('SELECT resource, price::float8 AS price FROM market_sim_resource_quotes WHERE resource = ANY($1::text[])', [resources]);
    const orders = await client.query(
      `SELECT o.id, o.player_id, o.order_type AS type, o.resource, u.service_account, u.ai_character AS character,
              (o.quantity - o.quantity_filled)::float8 AS remaining, o.price_per_unit::float8 AS price,
              (EXTRACT(EPOCH FROM ($3::timestamptz - o.created_at)) * 1000)::float8 AS age_ms
         FROM market_orders o JOIN users u ON u.id = o.player_id
        WHERE o.status IN ('open', 'partial') AND o.expires_at > $3 AND o.resource = ANY($1::text[])
          AND (o.player_id = $2 OR NOT u.service_account OR u.ai_character IS NOT NULL)
        ORDER BY o.created_at LIMIT 500`, [resources, playerId, at]);
    const { rows: [totals] } = await client.query(
      `SELECT (SELECT COUNT(*)::int FROM market_orders o JOIN users u ON u.id = o.player_id
                WHERE o.status IN ('open', 'partial') AND o.expires_at > $2 AND NOT u.service_account) AS live,
              COALESCE((SELECT SUM(t.total_amount) FROM market_trades t
                JOIN users u ON u.id = CASE WHEN t.buyer_id = $1 THEN t.seller_id ELSE t.buyer_id END
                WHERE (t.buyer_id = $1 OR t.seller_id = $1) AND t.executed_at > $2::timestamptz - INTERVAL '24 hours'
                  AND NOT u.service_account), 0)::float8 AS traded,
              COALESCE((SELECT SUM(remaining_balance) FROM p2p_loans WHERE lender_id = $1 AND status = 'active'), 0)::float8 AS lent`,
      [playerId, at]);
    const credits = vault.rows.find((r) => r.resource === VAULT_CREDITS);
    const mine = orders.rows.filter((o) => o.player_id === playerId);
    return {
      balances: Object.fromEntries([...resources.map((r) => [r, 0]), ...vault.rows.map((r) => [r.resource, r.available]), ['credits', credits?.available ?? 0]]),
      creditsInWork: (credits?.locked ?? 0) + totals.lent,
      quotes: Object.fromEntries(quotes.rows.map((r) => [r.resource, r.price])),
      own: mine,
      players: orders.rows.filter((o) => !o.service_account).map((o) => ({ ...o, ageMs: o.age_ms })),
      peers: orders.rows.filter((o) => o.character && o.player_id !== playerId && o.type === 'sell'),
      liveOrders: totals.live,
      traded: totals.traded,
      room: TRADE_DAILY.get() - totals.traded - mine.reduce((sum, o) => sum + o.remaining * o.price, 0),
    };
  }

  async function closeOrders(client, playerId, status, before = null) {
    const { rows } = await client.query(
      `SELECT * FROM market_orders WHERE player_id = $1 AND status IN ('open', 'partial')
          AND ($2::timestamptz IS NULL OR expires_at <= $2) ORDER BY id FOR UPDATE`, [playerId, before]);
    for (const order of rows) await closeOrderAndRefund(client, order, status);
  }

  /** Поставить заявку. Возвращает новость для чата и сделки, случившиеся сразу. */
  async function placeOrder(client, playerId, order, now, notices) {
    const { newOrder, executedTrades } = await placeMarketOrder(client, {
      playerId, type: order.type, resource: order.resource, quantity: String(order.quantity), pricePerUnit: String(order.price),
      organization: true, durationMs: order.take ? undefined : order.hours * HOUR, now, notices,
    });
    const base = { resource: order.resource, q: order.quantity, p: order.price, sum: Math.round(order.quantity * order.price) };
    if (!order.take) return { news: { kind: order.type, orderId: newOrder.id, ...base }, posted: { ...newOrder, ...base } };
    // Заявку, под которую ставили, могли забрать раньше: лишнее в книге не оставляем.
    const { rows: [left] } = await client.query('SELECT * FROM market_orders WHERE id = $1 FOR UPDATE', [newOrder.id]);
    if (['open', 'partial'].includes(left.status)) await closeOrderAndRefund(client, left, 'cancelled');
    if (executedTrades.length === 0) return {};
    const q = executedTrades.reduce((sum, t) => sum + Number(t.quantity), 0);
    const sum = executedTrades.reduce((all, t) => all + Number(t.totalAmount), 0);
    const kind = order.peer ? 'deal' : order.type === 'buy' ? 'bought' : 'sold';
    return { news: { kind, peer: order.peer, resource: order.resource, q, p: sum / q, sum: Math.round(sum) } };
  }

  /** Шаг Старшей. О сделанном игроки узнают после записи: сначала состав и усиление, потом её слова. */
  async function leadStep(id, now, want) {
    const done = await transaction(async (client) => {
      const row = await wake(client, id, now, want);
      if (!row) return null;
      const result = await leadGuild(client, row, { now, want });
      await saveState(client, id, result.state);
      return result;
    });
    if (!done) return false;
    const { guildId, bought, welcome, kick, notices } = done;
    pushGuildNotices(notices);
    if (kick) realtimeHub.setUserGuild(kick, null);
    if (kick || bought) realtimeHub.broadcastToGuild(guildId, 'guild.changed', {});
    if (welcome.length > 0) await speak(id, phrase(id, 'welcome', { names: new Intl.ListFormat('ru').format(welcome) }), { now, guildId });
    if (bought) {
      const { title, gives } = BOOSTS[bought.kind];
      await speak(id, phrase(id, 'boost', { ...bought, title, gives: gives(bought.strength) }), { now, guildId });
    }
    return true;
  }

  /**
   * Шаг одной станции. `want` — игрок спросил о ресурсе: заявку на него ставим сразу, если она возможна. Для
   * Старшей `want` — усиление, о котором попросили.
   * @returns {Promise<boolean>} сделан ли шаг
   */
  async function step(id, { now = Date.now(), want } = {}) {
    const { trade: profile, lends, guild } = ROSTER[id] ?? {};
    if (guild) return leadStep(id, now, want);
    if (!profile) return false;
    const posted = await transaction(async (client, notices) => {
      const row = await wake(client, id, now, want);
      if (!row) return null;
      const playerId = row.player_id;
      const dailyLimit = TRADE_DAILY.get();

      await closeOrders(client, playerId, dailyLimit > 0 ? 'expired' : 'cancelled', dailyLimit > 0 ? new Date(now) : null);
      const market = await readMarket(client, playerId, profile, now);
      const next = stepHousehold(profile, row.state, { ...market, dailyLimit, quietOrders: QUIET_ORDERS.get(), now, want });
      if (!next) return null;

      await lockVaultRows(client, next.changes.map((c) => ({ playerId, resource: vaultKey(c.resource) })));
      for (const c of next.changes) {
        await (c.amount > 0 ? vaultCredit : vaultDebit)(client, playerId, vaultKey(c.resource), amount(Math.abs(c.amount)), c.reason);
      }
      // Заявку станции исполнил живой игрок, пока она спала, — тоже новость.
      const { rows: [filled] } = await client.query(
        `SELECT t.resource, t.buyer_id = $1 AS bought, SUM(t.quantity)::float8 AS q, SUM(t.total_amount)::float8 AS sum
           FROM market_trades t JOIN users u ON u.id = CASE WHEN t.buyer_id = $1 THEN t.seller_id ELSE t.buyer_id END
          WHERE (t.buyer_id = $1 OR t.seller_id = $1) AND NOT u.service_account AND t.executed_at > $2
          GROUP BY 1, 2 ORDER BY sum DESC LIMIT 1`, [playerId, new Date(row.state.lastAt)]);
      let news = filled
        ? { kind: filled.bought ? 'bought' : 'sold', resource: filled.resource, q: filled.q, p: filled.sum / filled.q, sum: Math.round(filled.sum) }
        : null;
      const resting = [];
      for (const order of next.orders) {
        const made = await placeOrder(client, playerId, order, now, notices);
        news = made.news ?? news;
        if (made.posted) resting.push({ ...made.posted, playerName: row.name });
      }
      if (lends) {
        if (dailyLimit > 0) news = (await stepLending(client, playerId, next.state, now)) ?? news;
        else await stopLending(client, playerId);
      }
      if (news) next.state.news = { ...news, at: now };
      await saveState(client, id, next.state);
      return resting;
    });
    // Тост о новой заявке — как у игроков, и тоже только после записи.
    for (const o of posted ?? []) {
      realtimeHub.broadcast('market.order.created', {
        id: o.id, playerName: o.playerName, type: o.order_type, resource: o.resource, quantity: o.quantity,
        quantityRemaining: o.quantity, pricePerUnit: o.price_per_unit, createdAt: new Date(o.created_at).getTime(),
      });
    }
    return posted !== null;
  }

  /** Гильдия персонажей: её номер и кто из включённых персонажей в ней состоит. null — её нет. */
  async function guildOf() {
    const { rows } = await pool.query(
      `SELECT g.id, c.id AS character
         FROM ai_characters f JOIN guilds g ON g.leader_id = f.player_id
         JOIN guild_members m ON m.guild_id = g.id JOIN ai_characters c ON c.player_id = m.player_id AND c.enabled
        WHERE f.id = $1 AND NOT f.removed`, [FOREMAN]);
    return rows[0] ? { id: rows[0].id, characters: rows.map((r) => r.character) } : null;
  }

  /**
   * Сказать в общий чат или, если указана гильдия, в её чат. Счёт заводится при первой реплике: у Связиста
   * хозяйства нет.
   */
  async function speak(id, message, { now = Date.now(), guildId = null } = {}) {
    let row = (await pool.query('SELECT id, name, enabled, player_id FROM ai_characters WHERE id = $1 AND NOT removed', [id])).rows[0];
    if (!row?.enabled) return null;
    if (!row.player_id) {
      row = await transaction(async (client) => {
        const locked = await lockRow(client, id);
        return locked && !locked.player_id ? openAccount(client, locked, now) : locked;
      });
      if (!row) return null;
    }
    const said = { playerId: row.player_id, message };
    return guildId ? postGuildMessage(pool, { guildId, ...said }) : postGlobalMessage(pool, said);
  }

  const remember = (id, patch) => pool.query('UPDATE ai_characters SET state = state || $2::jsonb WHERE id = $1', [id, JSON.stringify(patch)]);

  /** Новость, которая ещё правда: заявка стоит, предложение не разобрали. Числа — нынешние. */
  async function freshNews(row, now) {
    const { news } = row.state;
    if (!news || now - news.at > NEWS_LIFE) return null;
    if (news.orderId) {
      const { rows: [order] } = await pool.query(
        `SELECT (quantity - quantity_filled)::float8 AS q, EXTRACT(EPOCH FROM (expires_at - $2::timestamptz))::float8 / 3600 AS h
           FROM market_orders WHERE id = $1 AND status IN ('open', 'partial')`, [news.orderId, new Date(now)]);
      if (!order || order.h < 1) return null;
      return { ...news, q: order.q, h: Math.round(order.h), sum: Math.round(order.q * news.p) };
    }
    if (news.loanId) {
      const table = news.kind === 'lend' ? 'p2p_loan_offers' : 'p2p_loan_requests';
      const { rowCount } = await pool.query(`SELECT 1 FROM ${table} WHERE id = $1 AND status = 'open'`, [news.loanId]);
      return rowCount > 0 ? news : null;
    }
    if (news.kind === 'invite') {
      // Звать некого — ждём первого, кто войдёт: иначе за пустой месяц в чате копятся тридцать одинаковых зазываний.
      if (realtimeHub.connectionCount === 0) return null;
      const guild = await describeGuild(pool, row.player_id, row.state, now);
      return guild && guild.players < guild.seats ? { ...news, guild: guild.name, tag: guild.tag, seats: guild.seats - guild.players } : null;
    }
    return news;
  }

  /**
   * Одна реплика о деле: не чаще раза в час на всех, и только если за ней стоит настоящая заявка или сделка.
   * После сделки между персонажами второй отвечает одной фразой — и на этом их разговор кончается.
   */
  async function announce(now = Date.now()) {
    const minutes = CHAT_MINUTES.get();
    if (minutes === 0) return null;
    const { rows } = await pool.query(
      'SELECT id, name, player_id, state FROM ai_characters WHERE enabled AND NOT removed AND state IS NOT NULL ORDER BY id');

    const answering = rows.find((r) => r.state.reply && r.state.reply.at <= now);
    if (answering) {
      await remember(answering.id, { reply: null });
      const text = now - answering.state.reply.at < HOUR && phrase(answering.id, 'reply', {});
      return text ? speak(answering.id, text, { now }) : null;
    }

    const quietMs = minutes * 60_000 * (realtimeHub.connectionCount > 0 ? 1 : EMPTY_FACTOR);
    if (rows.some((r) => now - (r.state.saidAt ?? 0) < quietMs)) return null;
    for (const row of rows.sort((a, b) => (a.state.saidAt ?? 0) - (b.state.saidAt ?? 0))) {
      const news = await freshNews(row, now);
      const peer = news?.peer && rows.find((r) => r.id === news.peer);
      const text = news && (!news.peer || peer) && phrase(row.id, news.kind, { ...news, name: row.name, peer: peer?.name });
      if (!text) continue;
      await remember(row.id, { news: null, saidAt: now });
      if (peer) await remember(peer.id, { reply: { at: now + 60_000 + Math.floor(Math.random() * 120_000) } });
      return speak(row.id, text, { now });
    }
    return null;
  }

  /** Что сейчас на станции: для ответа в чате и для админки. null — хозяйства ещё нет. */
  async function overview(id, now = Date.now()) {
    const { trade, guild } = ROSTER[id] ?? {};
    const { rows: [row] } = await pool.query('SELECT player_id, state FROM ai_characters WHERE id = $1 AND NOT removed', [id]);
    if (!(trade || guild) || !row?.player_id) return null;
    if (guild) return { credits: 0, stock: {}, orders: [], loans: [], traded: 0, guild: await describeGuild(pool, row.player_id, row.state, now) };
    const [vault, orders, loans, traded] = await Promise.all([
      pool.query('SELECT resource, (available + locked)::float8 AS total FROM market_vault WHERE player_id = $1', [row.player_id]),
      pool.query(
        `SELECT order_type AS type, resource, (quantity - quantity_filled)::float8 AS q, price_per_unit::float8 AS p,
                EXTRACT(EPOCH FROM (expires_at - $2::timestamptz))::float8 / 3600 AS h
           FROM market_orders WHERE player_id = $1 AND status IN ('open', 'partial') AND expires_at > $2 ORDER BY created_at`,
        [row.player_id, new Date(now)]),
      pool.query(
        `SELECT amount::float8 AS q, interest_rate::float8 * 100 AS rate, term_days AS days, requires_collateral AS collateral,
                min_credit_score AS score FROM p2p_loan_offers WHERE lender_id = $1 AND status = 'open' ORDER BY amount DESC`, [row.player_id]),
      pool.query(
        `SELECT COALESCE(SUM(t.total_amount), 0)::float8 AS sum FROM market_trades t
           JOIN users u ON u.id = CASE WHEN t.buyer_id = $1 THEN t.seller_id ELSE t.buyer_id END
          WHERE (t.buyer_id = $1 OR t.seller_id = $1) AND t.executed_at > $2::timestamptz - INTERVAL '24 hours' AND NOT u.service_account`,
        [row.player_id, new Date(now)]),
    ]);
    const stock = Object.fromEntries(vault.rows.map((r) => [r.resource, Math.floor(r.total)]));
    const { [VAULT_CREDITS]: credits = 0, ...goods } = stock;
    return { credits, stock: goods, orders: orders.rows, loans: loans.rows, traded: Math.round(traded.rows[0].sum) };
  }

  return {
    step,
    speak,
    guildOf,
    announce,
    overview,

    /**
     * Выключить: заявки сняты, всё вложенное возвращается на счёт станции, торговец выходит из гильдии. Гильдия
     * Старшей остаётся: на паузу её ставит сам выключатель (guilds.js).
     */
    async pause(id) {
      await transaction(async (client) => {
        const row = await lockRow(client, id);
        if (!row?.player_id) return;
        if (ROSTER[id].trade) {
          await closeOrders(client, row.player_id, 'cancelled');
          await stopLending(client, row.player_id);
          await client.query('DELETE FROM guild_members WHERE player_id = $1', [row.player_id]);
        }
        await client.query("UPDATE ai_characters SET state = state || '{\"news\": null, \"reply\": null}'::jsonb WHERE id = $1", [id]);
      });
    },

    /** Имя — часть адреса счёта, по нему его показывают биржа, займы и чат. */
    async rename(client, id, name) {
      await client.query('UPDATE users SET email = $2 WHERE ai_character = $1', [id, `${name}@${DOMAIN}`]);
      await client.query('UPDATE traders SET player_name = $2 WHERE player_id = (SELECT player_id FROM ai_characters WHERE id = $1)', [id, name]);
    },

    /** Удалить вместе со счётом: сделки закрыты, долги игрокам выплачены, гильдия Старшей передана живым. */
    async remove(id) {
      const removed = await transaction(async (client) => {
        const row = await lockRow(client, id);
        if (!row) return null;
        const leads = Boolean(ROSTER[id]?.guild);
        let exchange = null;
        let guild = null;
        if (row.player_id) {
          exchange = await closePlayerExchange(client, row.player_id, { character: true });
          if (leads) guild = await handOverGuild(client, row.player_id);
          await client.query('DELETE FROM users WHERE id = $1', [row.player_id]);
        }
        await client.query('UPDATE ai_characters SET removed = TRUE, enabled = FALSE, player_id = NULL, state = $2::jsonb WHERE id = $1',
          [id, leads && row.state ? JSON.stringify(shiftMemory(row.state)) : null]);
        return { name: row.name, exchange, guild };
      });
      if (!removed) return null;
      const { guild, ...summary } = removed;
      if (!guild) return summary;
      // Новый лидер видит свои права сразу, а не после перезагрузки.
      pushGuildNotices(guild.notices);
      if (guild.heirId) realtimeHub.broadcastToGuild(guild.id, 'guild.changed', {});
      return { ...summary, guild: { id: guild.id, heirId: guild.heirId } };
    },
  };
}

/** Состояние станции словами — единственный источник чисел о торговле и о гильдии для нейросети. */
export function stationFacts(id, state, now = Date.now()) {
  if (!state) return '';
  if (ROSTER[id].guild) return guildFacts(state.guild, now);
  const lines = [];
  for (const o of state.orders) {
    lines.push(`Твоя заявка на бирже: ${o.type === 'buy' ? 'покупаешь' : 'продаёшь'} ${say(o.q)} ${GOODS[o.resource].gen} по ${say(o.p)} ₡ за штуку, стоит ещё ${Math.max(1, Math.round(o.h))} ч.`);
  }
  for (const l of state.loans) {
    lines.push(`Твоё предложение займа: ${say(l.q)} ₡ на ${l.days} дн. под ${say(l.rate)}% годовых, ${l.collateral ? 'с залогом кредитами на всю сумму долга' : `без залога, нужен рейтинг ${l.score}`}.`);
  }
  const { trade, lends } = ROSTER[id];
  const buys = Object.keys(trade.buys).map((r) => GOODS[r].acc).join(', ');
  const sells = Object.keys(trade.sells).map((r) => GOODS[r].acc).join(', ');
  if (sells) lines.push(`Продаёшь ${sells}, на складе ${Object.keys(trade.sells).map((r) => say(state.stock[r] ?? 0)).join(', ')}. Остального не продаёшь.`);
  if (buys) lines.push(`Покупаешь ${buys}. Остального не покупаешь.`);
  if (lends) lines.push('Ресурсами не торгуешь, только займы. Их берут не на рынке: раздел «Финансы», вкладка «Займы», «У игроков», кнопка «Взять» у твоего предложения.');
  if (state.orders.length + state.loans.length === 0) lines.push('Открытых заявок сейчас нет.');
  return lines.join('\n');
}

let timer;
let running;

/** Один проход: хозяйства, которым пора, ответы в чате и реплика о деле. Сбой одного не мешает остальным. */
export async function runCharacters(pool, stations, chat, now = Date.now()) {
  const attempt = (name, action) => action().catch((e) => console.error(`[characters] ${name}:`, e?.message ?? e));
  // Порядок списка: Старшая последней — к её шагу у торговцев уже есть счета, и в гильдию они входят сразу.
  const { rows } = await pool.query(
    `SELECT id FROM ai_characters WHERE enabled AND NOT removed AND id = ANY($1::text[])
        AND (player_id IS NULL OR (state->>'lastAt')::float8 <= $2) ORDER BY array_position($1::text[], id)`,
    [Object.keys(ROSTER).filter((id) => ROSTER[id].trade || ROSTER[id].guild), now - STEP_MS]);
  for (const { id } of rows) await attempt(`шаг станции ${id}`, () => stations.step(id, { now }));
  await attempt('чат', () => chat.tick(now));
  await attempt('реплика', () => stations.announce(now));
}

export function startCharacters(pool, stations, chat) {
  clearInterval(timer);
  timer = setInterval(() => {
    running ??= runCharacters(pool, stations, chat)
      .catch((e) => console.error('[characters] проход не выполнен:', e?.message ?? e))
      .finally(() => { running = null; });
  }, 10_000);
  timer.unref();
}

export async function stopCharacters() {
  clearInterval(timer);
  await running;
}
