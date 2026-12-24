/**
 * НАКРУТКА ГИЛЬДИИ ПЕРСОНАЖЕЙ (docs/CHARACTERS_PLAN.md, «Гильдия персонажей»): тридцать суток жадного игрока на
 * настоящих маршрутах, станциях и PostgreSQL. Запускается только с TEST_GUILD_DATABASE_URL, в отдельной схеме.
 *
 * ЧАСЫ. Код спрашивает время в трёх местах: аргумент `now`, `Date.now()` и `NOW()` в SQL. Все три показывают `now`
 * этого файла: в схеме теста лежит своя функция now(), и стоит она в search_path раньше системной. Иначе «заходил за
 * неделю» и «куплено до вступления» считались бы по настоящим часам, а остальное — по сдвинутым.
 *
 * Рядом — та же жадность в обычной гильдии с лидером-игроком: персонажи не должны давать больше, чем она.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import express from 'express';
import { initAiConnectionTable } from '../ai-connection.js';
import { initChatTables } from '../chat.js';
import { initCharacterTables } from '../contact-character.js';
import { initContactTables } from '../contact.js';
import { setServerTuning } from '../game-params.js';
import { guildFeeDiscount } from '../guild-boosts.js';
import { createGuildRoutes, initGuildTables } from '../guilds.js';
import { initMarketTables } from '../market.js';
import { acquireMarketLock, beginTx, dbUnits, lockVaultRows, vaultCredit, VAULT_CREDITS } from '../market-vault.js';
import { initP2PLendingTables } from '../p2p-lending.js';
import { realtimeHub } from '../realtime.js';
import { initTradingGuild } from '../trading-guild/index.js';
import { createStations } from './index.js';
import { FOREMAN, ROSTER } from './roster.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Делит сутки нацело: усиление кончается ровно на шаге, и покупка без зазора видна как покупка без зазора. */
const STEP = 3 * HOUR;
const START = Date.UTC(2027, 0, 1);

/*
 * ПРЕДЕЛЫ, по значениям редактора по умолчанию.
 *
 * Персонажи вносят не больше 25 000 ₡ в сутки: за 30 суток — 750 000 ₡. «Общая смена» стоит не меньше 100 000 ₡, значит
 * на их деньги её не купить чаще 7 раз, это 7 суток из 30. Сила не больше +10 %, поэтому в среднем за месяц выходит не
 * больше 7 / 30 × 10 = 2,33 %. Сколько аккаунтов ни заводи, больше не станет: они поднимают только силу, до того же предела.
 * Самое дешёвое усиление — 50 000 ₡: покупок любых видов не больше 750 000 / 50 000 = 15.
 */
const DAILY = 25_000;
const BASE = { production: 100_000, research: 100_000, fee: 50_000 };
const MAX_PRODUCTION_DAYS = Math.floor((30 * DAILY) / BASE.production);
const MAX_PURCHASES = (30 * DAILY) / BASE.fee;
const MAX_AVERAGE = (MAX_PRODUCTION_DAYS / 30) * 10;

const CHARACTERS = [...Object.keys(ROSTER).filter((id) => ROSTER[id].trade), FOREMAN];

// Весь файл — меньше полуминуты, но на занятой машине один месяц не укладывается в обычные пять секунд.
describe.skipIf(!url)('накрутка гильдии персонажей — PostgreSQL', { timeout: 60_000 }, () => {
  let admin, pool, server, base, routes, stations, now;
  const schema = `guild_abuse_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema},pg_catalog`, max: 8 });
    await pool.query('CREATE TABLE clock (at TIMESTAMPTZ NOT NULL)');
    await pool.query('INSERT INTO clock VALUES ($1)', [new Date(START)]);
    await pool.query(`CREATE FUNCTION now() RETURNS timestamptz LANGUAGE sql STABLE AS 'SELECT at FROM ${schema}.clock'`);
    await pool.query("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'player')");
    await initMarketTables(pool);
    await pool.query('CREATE TABLE market_sim_resource_quotes (resource TEXT PRIMARY KEY, price NUMERIC)');
    for (const init of [initTradingGuild, initGuildTables, initP2PLendingTables, initChatTables, initContactTables, initAiConnectionTable, initCharacterTables]) await init(pool);
    stations = createStations(pool);

    const app = express();
    app.use(express.json());
    createGuildRoutes(app, pool, async (req, _res, next) => {
      req.userId = Number(req.get('Test-User'));
      req.userEmail = (await pool.query('SELECT email FROM users WHERE id = $1', [req.userId])).rows[0]?.email;
      next();
    });
    // Маршруты берём у самого приложения: новый попадёт под проверку «кредиты не забрать» сам.
    routes = app.router.stack.flatMap(({ route }) => (route ? Object.keys(route.methods).map((m) => [m.toUpperCase(), route.path]) : []))
      .filter(([method, path]) => method !== 'GET' && path.includes(':id'));
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 30_000);

  afterAll(async () => {
    setServerTuning(null);
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    setServerTuning(null);
    // Номера не сбрасываем: лимит частоты чата помнит игроков между тестами.
    await pool.query('TRUNCATE users, guilds, market_vault_ledger, ai_characters CASCADE');
    await initCharacterTables(pool);
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    // В игре кто-то есть, пусть и не в гильдии: в пустую Старшая не зовёт.
    vi.spyOn(realtimeHub, 'connectionCount', 'get').mockReturnValue(1);
    await setTime(START);
  });
  afterEach(() => vi.restoreAllMocks());

  const setTime = async (t) => { now = t; await pool.query('UPDATE clock SET at = $1', [new Date(t)]); };
  const all = async (sql, args) => (await pool.query(sql, args)).rows;
  const one = async (sql, args) => (await all(sql, args))[0];

  const fund = async (id, credits) => {
    const client = await beginTx(pool);
    await acquireMarketLock(client);
    await lockVaultRows(client, [{ playerId: id, resource: VAULT_CREDITS }]);
    await vaultCredit(client, id, VAULT_CREDITS, dbUnits(String(credits)), 'test');
    await client.query('COMMIT');
    client.release();
  };
  let seq = 0;
  const player = async (credits = 0) => {
    seq += 1;
    const { id } = await one('INSERT INTO users (email, game_name) VALUES ($1, $2) RETURNING id', [`mail${seq}@test.invalid`, `player${seq}x`]);
    if (credits > 0) await fund(id, credits);
    return id;
  };
  const nameOf = async (id) => (await one('SELECT game_name AS name FROM users WHERE id = $1', [id])).name;
  const api = async (method, path, user, body) => {
    const response = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json', 'Test-User': String(user) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, ...(await response.json()) };
  };
  const call = (action, guildId, user, body = {}) => api('POST', `/api/guilds/${guildId}/${action}`, user, body);
  const join = async (guildId, ...ids) => {
    for (const id of ids) expect((await call('join', guildId, id)).error).toBeUndefined();
  };
  const deposit = async (guildId, user, amount) => {
    expect((await call('treasury/deposit', guildId, user, { amount: String(amount) })).error).toBeUndefined();
  };
  const seen = (...ids) => pool.query('UPDATE users SET last_seen_at = NOW() WHERE id = ANY($1::int[])', [ids]);
  const mine = async (user) => (await api('GET', '/api/guilds/my', user)).guild;
  const listed = async (guildId) => (await api('GET', '/api/guilds?limit=100', 0)).guilds.find((g) => g.id === guildId);

  const guildRow = (id) => one(
    `SELECT treasury::float8 AS treasury, treasury_total::float8 AS total, experience::float8 AS experience, level, leader_id
       FROM guilds WHERE id = $1`, [id]);
  const bought = async (id) => (await all(
    `SELECT kind, strength::float8 AS strength, price::float8 AS price, created_at, starts_at, ends_at
       FROM guild_boosts WHERE guild_id = $1 ORDER BY id`, [id]))
    .map((b) => ({ ...b, at: b.created_at.getTime(), from: b.starts_at.getTime(), to: b.ends_at.getTime() }));
  const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);
  const credits = async (user) =>
    (await one('SELECT COALESCE(SUM(available + locked), 0)::float8 AS n FROM market_vault WHERE player_id = $1 AND resource = $2', [user, VAULT_CREDITS])).n;
  /** Внесли персонажи за всё время: в казне осталось и потрачено минус то, что внесли живые. */
  const donated = async (id, byPlayers = 0) => (await guildRow(id)).treasury + sum(await bought(id), 'price') - byPlayers;
  /** Сутки из тридцати, в которые действовало усиление, и средняя прибавка от него, %. */
  const effect = (boosts, kind) => {
    const hits = boosts.filter((b) => b.kind === kind).map((b) => ({ ...b, days: (Math.min(b.to, START + 30 * DAY) - b.from) / DAY }));
    return { days: sum(hits, 'days'), average: hits.reduce((total, b) => total + b.days * b.strength, 0) / 30 };
  };
  const assertLedger = async () => {
    expect(await all(`SELECT v.* FROM market_vault v
      LEFT JOIN (SELECT player_id, resource, SUM(delta) AS total FROM market_vault_ledger GROUP BY 1, 2) l USING (player_id, resource)
      WHERE v.available + v.locked <> COALESCE(l.total, 0) OR v.available < 0 OR v.locked < 0`)).toEqual([]);
  };
  const foremanSaid = async (table) => (await all(
    `SELECT message, c.created_at FROM ${table} c JOIN users u ON u.id = c.player_id WHERE u.ai_character = $1 ORDER BY c.id`, [FOREMAN]))
    .map((m) => ({ text: m.message, at: m.created_at.getTime() }));

  /** Включить персонажей и дать Старшей собрать гильдию. */
  const hire = async () => {
    await pool.query('UPDATE ai_characters SET enabled = TRUE WHERE id = ANY($1)', [CHARACTERS]);
    for (const id of CHARACTERS) await stations.step(id, { now });
    const guild = await one('SELECT g.id FROM guilds g JOIN ai_characters c ON c.player_id = g.leader_id WHERE c.id = $1', [FOREMAN]);
    expect(guild, 'Старшая не завела гильдию: шаг foreman — часть A').toBeDefined();
    return guild.id;
  };
  /** Прожить `days` суток: `act` — что делают игроки перед шагом Старшей, его ответ — о чём они её просят. */
  const live = async (days, act = () => undefined, after = () => undefined) => {
    for (const end = now + days * DAY; now < end; await setTime(now + STEP)) {
      await stations.step(FOREMAN, { now, want: await act() });
      await after();
    }
  };
  /** Вызвать каждый изменяющий маршрут гильдии: на себя, на лидера, с отрицательными суммами и верной ценой. Уход и роспуск — последними. */
  const tryEverything = async (guildId, user, { leave = true } = {}) => {
    const { leader_id: leader } = await guildRow(guildId);
    const prices = (await mine(user)).boosts.offers;
    const final = ([method, path]) => method === 'DELETE' || path.endsWith('/leave');
    for (const [method, path] of [...routes.filter((r) => !final(r)), ...(leave ? routes.filter(final) : [])]) {
      for (const targetPlayerId of [user, leader]) {
        for (const amount of ['-1000000', '-0.000001', '1e400', -5]) {
          await api(method, path.replace(':id', guildId), user, {
            amount, targetPlayerId, message: 'верните кредиты', kind: 'fee', expectedPrice: prices.find((o) => o.kind === 'fee').price,
          });
        }
      }
    }
  };

  describe('обычная гильдия с тем же доходом', () => {
    const found = async (leader) => {
      const created = await api('POST', '/api/guilds', leader, { name: 'Гильдия игроков', tag: 'GG' });
      expect(created).toMatchObject({ ok: true });
      return created.guild.id;
    };

    it('25 000 ₡ в сутки и пять аккаунтов: «Общая смена» — не больше 7 суток из 30', async () => {
      const accounts = [await player(30 * DAILY), await player(), await player(), await player(), await player()];
      const id = await found(accounts[0]);
      await join(id, ...accounts.slice(1));
      for (; now < START + 30 * DAY; await setTime(now + DAY)) {
        await seen(...accounts);
        await deposit(id, accounts[0], DAILY);
        const { offers } = (await mine(accounts[0])).boosts;
        await call('boosts', id, accounts[0], { kind: 'production', expectedPrice: offers.find((o) => o.kind === 'production').price });
      }
      const boosts = await bought(id);
      const { days, average } = effect(boosts, 'production');
      expect(new Set(boosts.map((b) => b.strength))).toEqual(new Set([10]));
      expect(days).toBeGreaterThanOrEqual(MAX_PRODUCTION_DAYS - 1);
      expect(days).toBeLessThanOrEqual(MAX_PRODUCTION_DAYS);
      expect(average).toBeLessThanOrEqual(MAX_AVERAGE);
      await assertLedger();
    });

    it('кредиты не забрать ни рядовому, ни лидеру — никаким маршрутом, даже роспуском', async () => {
      const [leader, member] = [await player(1_000_000), await player(1_000_000)];
      const id = await found(leader);
      await join(id, member);
      await seen(leader, member);
      await deposit(id, leader, 600_000);
      await deposit(id, member, 400_000);
      expect(routes.length).toBeGreaterThanOrEqual(9);

      await tryEverything(id, member);
      expect(await guildRow(id)).toMatchObject({ treasury: 1_000_000, total: 1_000_000, leader_id: leader });
      expect(await credits(member)).toBe(600_000);
      expect((await mine(member)) ?? null).toBeNull();

      // Лидеру можно одно: включить усиление. Второе не встанет — место на первом уровне одно, — а продление кладёт до трёх суток.
      await tryEverything(id, leader, { leave: false });
      const spent = sum(await bought(id), 'price');
      expect(spent).toBe(50_000);
      expect((await guildRow(id)).treasury).toBe(1_000_000 - spent);
      expect(await credits(leader)).toBe(400_000);
      await tryEverything(id, leader);
      expect(await one('SELECT COUNT(*)::int AS n FROM guilds WHERE id = $1', [id])).toEqual({ n: 0 });
      expect(await credits(leader)).toBe(400_000);
      await assertLedger();
    });
  });

  it('один игрок, пять аккаунтов, 30 суток просит «Общую смену»: не больше 7 суток и +2,33 % в среднем', async () => {
    const id = await hire();
    const accounts = [];
    for (let i = 0; i < 5; i += 1) accounts.push(await player());
    await join(id, ...accounts);
    let day = 0;
    await live(30, async () => {
      await seen(...accounts);
      // Торговцы живут своей жизнью: их биржа не должна ни пополнять казну, ни страдать от неё.
      if (now >= START + day * DAY) { day += 1; for (const c of CHARACTERS.filter((x) => x !== FOREMAN)) await stations.step(c, { now }); }
      return 'production';
    });
    const boosts = await bought(id);
    const { days, average } = effect(boosts, 'production');
    // Просьбу выполняют, и пять аккаунтов дают полную силу — накрутка упирается не в неё, а в доход казны.
    expect(boosts.filter((b) => b.kind === 'production').map((b) => b.strength)).toEqual(Array(boosts.length).fill(10));
    expect(days).toBeGreaterThanOrEqual(MAX_PRODUCTION_DAYS - 2);
    expect(days).toBeLessThanOrEqual(MAX_PRODUCTION_DAYS);
    expect(average).toBeLessThanOrEqual(MAX_AVERAGE);
    expect(await donated(id)).toBeLessThanOrEqual(30 * DAILY);
    await assertLedger();
  });

  it('вступает и выходит каждый день: чужие усиления не его, приветствие одно, казна тратится как обычно', async () => {
    const id = await hire();
    const resident = await player();
    // Один бывает днём, другой ночью: в какой бы час Старшая ни покупала, кто-то из них застанет чужое усиление.
    const jumpers = [{ id: await player(), from: 6, to: 18 }, { id: await player(), from: 18, to: 6 }];
    await join(id, resident);
    let foreign = 0;
    const check = async () => {
      for (const jumper of jumpers.filter((j) => j.inside)) {
        const { active } = (await mine(jumper.id)).boosts;
        const own = (await bought(id)).filter((b) => b.to > now && b.at >= jumper.inside);
        expect(active.filter((b) => b.forMe).map((b) => b.kind)).toEqual(own.map((b) => b.kind));
        expect(await guildFeeDiscount(pool, jumper.id)).toBe(own.some((b) => b.kind === 'fee') ? 0.5 : 0);
        foreign += active.length - own.length;
      }
    };
    await live(30, async () => {
      const hour = ((now - START) % DAY) / HOUR;
      await seen(resident, ...jumpers.map((j) => j.id));
      for (const jumper of jumpers) {
        if (hour === jumper.to && jumper.inside) { expect((await call('leave', id, jumper.id)).ok).toBe(true); jumper.inside = null; }
        if (hour === jumper.from) { await join(id, jumper.id); jumper.inside = now; }
      }
    }, check);
    expect(foreign, 'ни разу не застали чужое усиление: проверять было нечего').toBeGreaterThan(20);

    const boosts = await bought(id);
    expect(boosts.length).toBeGreaterThanOrEqual(5);
    expect(boosts.length).toBeLessThanOrEqual(MAX_PURCHASES);
    // Казна убывает только на покупки: сколько внесли, столько потрачено или лежит.
    expect(sum(boosts, 'price') + (await guildRow(id)).treasury)
      .toBeCloseTo((await one('SELECT SUM(m.contribution)::float8 AS n FROM guild_members m JOIN users u ON u.id = m.player_id WHERE u.ai_character IS NOT NULL')).n, 4);
    expect(await donated(id)).toBeLessThanOrEqual(30 * DAILY);

    const said = await foremanSaid('guild_chat');
    for (const { id: jumper } of jumpers) {
      const name = await nameOf(jumper);
      expect(said.filter((m) => m.text.includes(name)), name).toHaveLength(1);
    }
    // Кроме трёх приветствий — по строке на усиление, и всё.
    expect(said.length).toBeLessThanOrEqual(boosts.length + 3);
  });

  it('десять новых аккаунтов разом: приветствие не чаще раза в час, до трёх имён, каждому одно', async () => {
    const id = await hire();
    const crowd = [];
    for (let i = 0; i < 10; i += 1) crowd.push(await player());
    await join(id, ...crowd);
    const names = await Promise.all(crowd.map(nameOf));
    for (const end = now + 12 * HOUR; now < end; await setTime(now + 5 * 60_000)) await stations.step(FOREMAN, { now });
    const greetings = (await foremanSaid('guild_chat')).map((m) => ({ ...m, names: names.filter((n) => m.text.includes(n)) })).filter((m) => m.names.length > 0);
    expect(greetings.flatMap((m) => m.names).sort()).toEqual([...names].sort());
    expect(Math.max(...greetings.map((m) => m.names.length))).toBeLessThanOrEqual(3);
    greetings.slice(1).forEach((m, i) => expect(m.at - greetings[i].at).toBeGreaterThanOrEqual(HOUR));
  });

  it('персонажи одни, потом с игроком: взносы в пределе, казна не выше цели, опыта нет, сейф не тронут', async () => {
    const id = await hire();
    const exchange = () => all('SELECT player_id, resource, available, locked FROM market_vault ORDER BY 1, 2');
    const before = [await exchange(), await all('SELECT COUNT(*) FROM market_vault_ledger')];
    const history = [];
    const watch = async () => {
      const guild = await guildRow(id);
      history.push(await donated(id));
      // Цель не дороже первой ступени самого дорогого усиления: за раз покупают одно, и цена выше 150 000 ₡ не поднимается.
      expect(guild.treasury).toBeLessThanOrEqual(1.5 * BASE.production);
      expect(guild).toMatchObject({ total: 0, experience: 0, level: 1 });
      await stations.announce(now);
    };
    await live(30, () => undefined, watch);
    // Никого живого нет — усилений не покупают, и копилка встаёт ровно на цене первого.
    expect(await bought(id)).toEqual([]);
    expect((await guildRow(id)).treasury).toBe(BASE.production);
    const invites = await foremanSaid('global_chat');
    expect(invites.length).toBeGreaterThan(20);
    expect(invites.length).toBeLessThanOrEqual(30);

    const resident = await player();
    await join(id, resident);
    history.length = 0;
    const saved = await donated(id);
    await live(30, () => seen(resident).then(() => undefined), watch);
    expect((await bought(id)).length).toBeGreaterThanOrEqual(5);
    expect(new Set((await bought(id)).map((b) => b.kind))).toEqual(new Set(Object.keys(BASE)));
    // За любые сутки, а не только в сумме: `perDay` шагов назад — ровно сутки.
    const perDay = DAY / STEP;
    history.forEach((value, i) => expect(value - (history[i - perDay] ?? saved)).toBeLessThanOrEqual(DAILY));
    expect(history.at(-1) - saved).toBeLessThanOrEqual(30 * DAILY);

    expect([await exchange(), await all('SELECT COUNT(*) FROM market_vault_ledger')]).toEqual(before);
    expect(await all('SELECT t.player_id FROM traders t JOIN users u ON u.id = t.player_id WHERE u.ai_character IS NOT NULL AND t.guild_id IS NOT NULL')).toEqual([]);
    await assertLedger();
  });

  it('персонажи «в игре» силу не поднимают, мест не занимают, но одиннадцатого живого не пустят', async () => {
    const id = await hire();
    const crowd = [];
    for (let i = 0; i < 10; i += 1) crowd.push(await player());
    await join(id, ...crowd);
    const late = await player();
    expect(await call('join', id, late)).toMatchObject({ ok: false, error: 'GUILD_FULL' });
    expect(await listed(id)).toMatchObject({ memberCount: 10 + CHARACTERS.length, maxMembers: 10 + CHARACTERS.length });

    // Из живых заходил один, а персонажи — все: сила как у гильдии из одного.
    await seen(crowd[0]);
    await pool.query('UPDATE users SET last_seen_at = NOW() WHERE ai_character IS NOT NULL');
    const { boosts } = await mine(crowd[0]);
    expect(boosts.activeMembers).toBe(1);
    expect(boosts.offers.map((o) => [o.kind, o.strength])).toEqual([['production', 2], ['research', 3], ['fee', 0.5]]);
    await fund(crowd[0], 100_000);
    await deposit(id, crowd[0], 100_000);
    await stations.step(FOREMAN, { now, want: 'production' });
    expect((await bought(id)).map((b) => [b.kind, b.strength])).toEqual([['production', 2]]);

    // Брошенные аккаунты держат места не вечно: за шаг уходит один, и только пока гильдия полна.
    await setTime(START + 31 * DAY);
    await seen(crowd[0]);
    for (let i = 0; i < 3; i += 1) { await stations.step(FOREMAN, { now }); await setTime(now + STEP); }
    const left = (await all('SELECT player_id FROM guild_members m JOIN users u ON u.id = m.player_id WHERE u.ai_character IS NULL')).map((m) => m.player_id);
    expect(left).toHaveLength(9);
    expect(left).toContain(crowd[0]);
    await join(id, late);
  });

  it('миллиард в казне: по одному усилению на место, каждое дороже в полтора раза, и назад ни кредита', async () => {
    const GIFT = 1e9;
    const id = await hire();
    const donor = await player(GIFT + 1000);
    await join(id, donor);
    const gathered = await donated(id);
    await deposit(id, donor, GIFT);
    // Опыт — логарифм внесённого живыми: ⌊2 × lg(10⁹ + 1)⌋ = 18, до второго уровня нужна тысяча.
    expect(await guildRow(id)).toMatchObject({ total: GIFT, experience: 18, level: 1 });

    const { leader_id: foreman } = await guildRow(id);
    await seen(donor);
    await tryEverything(id, donor);
    expect(await guildRow(id)).toMatchObject({ treasury: GIFT + gathered, total: GIFT, leader_id: foreman });
    expect(await bought(id)).toEqual([]);
    expect(await credits(donor)).toBe(1000);
    // Вышел и вернулся: вклад обнулился, кредиты — нет.
    await join(id, donor);
    expect(await mine(donor)).toMatchObject({ myRole: 'member', myContribution: '0' });
    expect(await credits(donor)).toBe(1000);

    const asks = Object.keys(BASE);
    let slots = 1;
    const check = async () => {
      // Просит всё сразу и на каждом шаге: мест от этого не прибавляется.
      for (const want of asks) await stations.step(FOREMAN, { now, want });
      expect((await bought(id)).filter((b) => b.to > now).length).toBeLessThanOrEqual(slots);
    };
    const visit = () => seen(donor).then(() => undefined);
    await live(10, visit, check);
    expect(await bought(id)).toHaveLength(10);
    // С четвёртого уровня мест два — и покупок в сутки две.
    await pool.query('UPDATE guilds SET level = 4 WHERE id = $1', [id]);
    slots = 2;
    await live(20, visit, check);

    const boosts = await bought(id);
    /*
     * Цена n-й покупки подряд — основа × 1,5ⁿ: суток без покупок нет, и ступень не падает. Первые 20 покупок стоят не
     * больше 100 000 × 2 × 1,5²⁰ ≈ 665 млн — на них миллиарда хватает точно, а 25-я одна дороже 1,1 млрд. Дальше цена
     * падает на ступень в сутки, и остаток уходит редкими покупками.
     */
    boosts.slice(0, 20).forEach((b, n) => expect(b.price, `${n + 1}-я`).toBe(Math.round(BASE[b.kind] * 1.5 ** n)));
    expect(boosts.length).toBeLessThanOrEqual(10 + 2 * 20);
    const { treasury, total, experience } = await guildRow(id);
    expect([total, experience]).toEqual([GIFT, 18]);
    expect(treasury).toBeGreaterThanOrEqual(0);
    expect(await donated(id, GIFT)).toBeLessThanOrEqual(30 * DAILY);
    expect(await credits(donor)).toBe(1000);
    await assertLedger();
  });

  describe('Старшая исчезает', () => {
    const switchOff = async () => {
      await pool.query('UPDATE ai_characters SET enabled = FALSE WHERE id = $1', [FOREMAN]);
      await stations.pause(FOREMAN);
    };

    it('выключена на десять суток: ни вступить, ни внести, купленное действует, долга по взносам нет', async () => {
      const id = await hire();
      const [ann, stranger] = [await player(300_000), await player()];
      await join(id, ann);
      await seen(ann);
      await deposit(id, ann, 100_000);
      await live(0.5, () => 'production');
      expect(await bought(id)).toHaveLength(1);

      await switchOff();
      const before = await guildRow(id);
      expect(await listed(id)).toBeUndefined();
      expect(await call('join', id, stranger)).toMatchObject({ status: 403, error: 'GUILD_PAUSED' });
      expect(await call('treasury/deposit', id, ann, { amount: '100000' })).toMatchObject({ status: 403, error: 'GUILD_PAUSED' });
      expect(await credits(ann)).toBe(200_000);
      expect((await mine(ann)).boosts.active).toEqual([expect.objectContaining({ kind: 'production', strength: 2, forMe: true })]);
      expect(await call('chat', id, ann, { message: 'есть кто?' })).toMatchObject({ ok: true });
      await live(10, () => seen(ann).then(() => 'production'));
      expect(await guildRow(id)).toEqual(before);
      expect(await bought(id)).toHaveLength(1);
      expect((await mine(ann)).myRole).toBe('member');

      // Считаем внесённое, а не остаток: накопленное Старшая тут же потратит.
      const paid = await donated(id, 100_000);
      await pool.query('UPDATE ai_characters SET enabled = TRUE WHERE id = $1', [FOREMAN]);
      for (let i = 0; i < 5; i += 1) { await stations.step(FOREMAN, { now }); await setTime(now + 5 * 60_000); }
      expect(await donated(id, 100_000) - paid).toBe(DAILY);
      expect(await listed(id)).toBeDefined();
      await join(id, stranger);
      await assertLedger();
    });

    it('удалена посреди копилки: казна и гильдия — живым, вернувшаяся начинает новую', async () => {
      const id = await hire();
      const [ann, bob] = [await player(400_000), await player(1000)];
      await join(id, bob, ann);
      await seen(ann, bob);
      await deposit(id, bob, 1000);
      await deposit(id, ann, 300_000);
      await live(2, () => seen(ann, bob).then(() => undefined));
      const before = await guildRow(id);
      const value = async () => (await guildRow(id)).treasury + sum(await bought(id), 'price');
      const worth = await value();

      expect(await stations.remove(FOREMAN)).toMatchObject({ name: ROSTER[FOREMAN].name });
      expect(await guildRow(id)).toEqual({ ...before, leader_id: ann });
      expect(await all('SELECT player_id, role FROM guild_members WHERE guild_id = $1 ORDER BY role', [id]))
        .toEqual([{ player_id: ann, role: 'leader' }, { player_id: bob, role: 'member' }]);
      expect(await credits(ann)).toBe(100_000);
      expect(await listed(id)).toMatchObject({ leaderName: await nameOf(ann), memberCount: 2, maxMembers: 10 });
      // Новый лидер тоже может только включить усиление, но не забрать.
      await deposit(id, ann, 100_000);
      await tryEverything(id, ann, { leave: false });
      expect(await credits(ann)).toBe(0);
      expect(await value()).toBeCloseTo(worth + 100_000, 4);

      await pool.query('UPDATE ai_characters SET removed = FALSE WHERE id = $1', [FOREMAN]);
      const next = await hire();
      expect(next).not.toBe(id);
      expect(await one('SELECT name, tag FROM guilds WHERE id = $1', [next])).toEqual({ name: 'Третья смена 2', tag: 'SM2' });
      expect((await guildRow(id)).leader_id).toBe(ann);
      await assertLedger();
    });

    it('удалена, а живых нет: гильдия закрыта, персонажу она не достаётся', async () => {
      const id = await hire();
      await live(2);
      await stations.remove(FOREMAN);
      expect(await guildRow(id)).toBeUndefined();
      expect(await all('SELECT 1 FROM guild_members m JOIN users u ON u.id = m.player_id WHERE u.ai_character IS NOT NULL')).toEqual([]);
    });
  });
});
