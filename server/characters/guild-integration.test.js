/**
 * Гильдия персонажей на настоящей PostgreSQL (docs/CHARACTERS_PLAN.md, этап 4): создание, взносы, покупка, гонки
 * со взносом и вступлением, пауза и удаление. Игроки ходят настоящими маршрутами guilds.js.
 * Запускается только с TEST_GUILD_DATABASE_URL, в отдельной схеме.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import express from 'express';
import { initChatTables } from '../chat.js';
import { initCharacterTables } from '../contact-character.js';
import { initContactTables } from '../contact.js';
import { setServerTuning } from '../game-params.js';
import { guildFeeDiscount } from '../guild-boosts.js';
import { createGuildRoutes, initGuildTables, lockGuild } from '../guilds.js';
import { initMarketTables, placeMarketOrder } from '../market.js';
import { acquireMarketLock, beginTx, dbUnits, lockVaultRows, vaultCredit, VAULT_CREDITS } from '../market-vault.js';
import { initP2PLendingTables } from '../p2p-lending.js';
import { realtimeHub } from '../realtime.js';
import { createStations, runCharacters } from './index.js';
import { BOOSTS, FOREMAN } from './roster.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe.skipIf(!url)('Гильдия персонажей — PostgreSQL', () => {
  let admin, pool, stations, server, base, now, ann, casts;
  const schema = `crew_test_${process.pid}_${Date.now()}`;
  const TRADERS = ['supplier', 'smelter', 'lender'];

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 12 });
    await pool.query("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'player')");
    for (const init of [initMarketTables, initGuildTables, initP2PLendingTables, initChatTables, initContactTables, initCharacterTables]) await init(pool);
    await pool.query('CREATE TABLE market_sim_resource_quotes (resource TEXT PRIMARY KEY, price NUMERIC)');
    stations = createStations(pool);
    const app = express();
    app.use(express.json());
    createGuildRoutes(app, pool, async (req, _res, next) => {
      req.userId = Number(req.get('Test-User'));
      req.userEmail = (await pool.query('SELECT email FROM users WHERE id = $1', [req.userId])).rows[0]?.email;
      next();
    });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}/api/guilds`;
    // Соединения открываем заранее: на холодном пуле запросы идут по одному, и гонки нет.
    await Promise.all(Array.from({ length: 12 }, () => pool.query('SELECT pg_sleep(0.1)')));
  }, 30_000);

  afterAll(async () => {
    setServerTuning(null);
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    setServerTuning(null);
    await pool.query('TRUNCATE users, guilds, market_vault_ledger, ai_characters CASCADE');
    await initCharacterTables(pool);
    now = Date.now();
    ann = await user('ann');
    casts = [];
    vi.spyOn(realtimeHub, 'broadcastToGuild').mockImplementation((id, event, payload) => { casts.push([id, event, payload]); });
    vi.spyOn(realtimeHub, 'setUserGuild').mockImplementation((id, guild) => { casts.push([id, 'guild', guild]); });
    vi.spyOn(realtimeHub, 'connectionCount', 'get').mockReturnValue(1);
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const one = async (sql, args) => (await pool.query(sql, args)).rows[0];
  const all = async (sql, args) => (await pool.query(sql, args)).rows;
  /** Живой игрок; `seen` — сколько назад заходил, null — ни разу. */
  const user = async (name, seen = 0) => (await one('INSERT INTO users (email, game_name, last_seen_at) VALUES ($1, $2, $3) RETURNING id',
    [`${name}-mail@test.invalid`, name, seen === null ? null : new Date(Date.now() - seen)])).id;
  const enable = (...ids) => pool.query('UPDATE ai_characters SET enabled = TRUE WHERE id = ANY($1)', [ids]);
  const disable = async (id) => { await pool.query('UPDATE ai_characters SET enabled = FALSE WHERE id = $1', [id]); await stations.pause(id); };
  const accountOf = async (id) => (await one('SELECT player_id FROM ai_characters WHERE id = $1', [id])).player_id;
  const api = async (method, path, who, body) => {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'Test-User': String(who) }, body: body && JSON.stringify(body) });
    return { status: response.status, ...(await response.json()) };
  };
  const step = (options = {}) => stations.step(FOREMAN, { now, ...options });
  /** Сдвинуть часы сервера: покупка и срок усиления считаются от них. */
  const later = (ms) => {
    now += ms;
    if (!vi.isFakeTimers()) vi.useFakeTimers({ toFake: ['Date'] });
    // Повторный useFakeTimers уже подменённые часы не переводит.
    vi.setSystemTime(now);
  };
  /** Все включены, счета есть, гильдия создана, торговцы в ней. */
  const crew = async (...traders) => {
    await enable(FOREMAN, ...traders);
    for (const id of traders) await stations.step(id, { now });
    await step();
    return guild();
  };
  const guild = () => one(`SELECT g.id, g.name, g.tag, g.treasury::float8 AS treasury, g.treasury_total::float8 AS total,
    g.experience::float8 AS experience, g.leader_id FROM guilds g JOIN ai_characters c ON c.player_id = g.leader_id WHERE c.id = $1`, [FOREMAN]);
  const members = async (id) => (await all(
    `SELECT COALESCE(u.ai_character, u.game_name) AS who FROM guild_members m JOIN users u ON u.id = m.player_id
      WHERE m.guild_id = $1 ORDER BY 1`, [id])).map((r) => r.who);
  const boosts = () => all('SELECT kind, strength::float8 AS strength, price::float8 AS price FROM guild_boosts ORDER BY id');
  const said = async (table = 'guild_chat') => (await all(`SELECT player_name, message FROM ${table} ORDER BY id`)).map((r) => [r.player_name, r.message.replaceAll('\u00a0', ' ')]);
  const fund = async (playerId, amount, resource = VAULT_CREDITS) => {
    const c = await beginTx(pool);
    await lockVaultRows(c, [{ playerId, resource }]);
    await vaultCredit(c, playerId, resource, dbUnits(String(amount)), 'test_deposit');
    await c.query('COMMIT');
    c.release();
  };
  const setTreasury = (amount) => pool.query('UPDATE guilds SET treasury = $1', [amount]);

  describe('создание и состав', () => {
    it('гильдия одна, даже если шаги пришли разом; опыт — с нуля, а не с пустого поля', async () => {
      await enable(FOREMAN);
      expect((await Promise.all([step(), step(), step()])).sort()).toEqual([false, false, true]);
      expect(await all('SELECT name, tag, level, treasury_total::float8 AS total FROM guilds')).toEqual([{ name: 'Третья смена', tag: 'SM', level: 1, total: 0 }]);
      expect(await one('SELECT m.role, u.ai_character FROM guild_members m JOIN users u ON u.id = m.player_id')).toEqual({ role: 'leader', ai_character: FOREMAN });
      expect(await one('SELECT email, service_account FROM users WHERE ai_character = $1', [FOREMAN])).toEqual({ email: 'Старшая смены@character.invalid', service_account: true });
      // После перезапуска сервера — та же гильдия.
      now += 6 * MIN;
      expect(await createStations(pool).step(FOREMAN, { now })).toBe(true);
      expect((await one('SELECT COUNT(*)::int AS n FROM guilds')).n).toBe(1);
    });

    it('название или тег заняты — номер', async () => {
      expect((await api('POST', '', ann, { name: 'третья Смена', tag: 'AAA' })).ok).toBe(true);
      expect((await api('POST', '', await user('bob'), { name: 'Просто гильдия', tag: 'sm2' })).ok).toBe(true);
      expect(await crew()).toMatchObject({ name: 'Третья смена 3', tag: 'SM3' });
    });

    it('название занимают в ту же секунду — следующий номер, шаг не падает', async () => {
      await enable(FOREMAN);
      const rival = await pool.connect();
      try {
        await rival.query('BEGIN');
        await rival.query("INSERT INTO guilds (name, tag, leader_id) VALUES ('Третья смена', 'ZZ', $1)", [ann]);
        const stepping = step();
        await new Promise((resolve) => { setTimeout(resolve, 200); });
        await rival.query('COMMIT');
        expect(await stepping).toBe(true);
      } finally { rival.release(); }
      expect(await guild()).toMatchObject({ name: 'Третья смена 2', tag: 'SM2' });
    });

    it('в составе включённые торговцы, выключенный выходит сразу, Связиста нет', async () => {
      await enable('signalman');
      await stations.speak('signalman', 'Слышу вас');
      const { id } = await crew(...TRADERS);
      expect(await members(id)).toEqual([FOREMAN, ...TRADERS].sort());
      expect((await one('SELECT COUNT(*)::int AS n FROM traders WHERE guild_id IS NOT NULL')).n).toBe(0);
      expect(await stations.guildOf()).toEqual({ id, characters: expect.arrayContaining([FOREMAN, ...TRADERS]) });
      await disable('smelter');
      expect(await members(id)).not.toContain('smelter');
      now += 6 * MIN;
      await step();
      expect(await members(id)).toEqual([FOREMAN, 'lender', 'supplier'].sort());
      // Сбой между выключателем и паузой: состав поправит шаг.
      await pool.query("UPDATE ai_characters SET enabled = FALSE WHERE id = 'lender'");
      await enable('smelter');
      now += 6 * MIN;
      await step();
      expect(await members(id)).toEqual([FOREMAN, 'smelter', 'supplier'].sort());
      // Удалённый исчезает вместе со счётом.
      await stations.remove('supplier');
      expect(await members(id)).toEqual([FOREMAN, 'smelter'].sort());
    });

    it('проход целиком: Старшая ходит после торговцев, и гильдия собрана с первого раза', async () => {
      await enable(FOREMAN, ...TRADERS);
      await runCharacters(pool, stations, { tick: async () => {} }, now);
      expect(await members((await guild()).id)).toHaveLength(4);
      // Счёт пропал вместе со строкой игрока, состояние осталось — шаг всё равно будет.
      await pool.query("UPDATE ai_characters SET player_id = NULL, state = '{}' WHERE id = 'lender'");
      await pool.query("DELETE FROM users WHERE ai_character = 'lender'");
      await runCharacters(pool, stations, { tick: async () => {} }, now + MIN);
      expect(await accountOf('lender')).not.toBeNull();
    });

    it('выключенная не делает ничего', async () => {
      expect(await step()).toBe(false);
      expect(await stations.overview(FOREMAN, now)).toBeNull();
      expect((await one('SELECT COUNT(*)::int AS n FROM guilds')).n).toBe(0);
    });
  });

  describe('взносы', () => {
    it('не больше предела за сутки и только до цены; опыта нет, сейф и журнал не тронуты', async () => {
      const vault = () => one(`SELECT (SELECT COUNT(*)::int FROM market_vault_ledger) AS lines,
        (SELECT SUM(available + locked)::text FROM market_vault) AS total`);
      await enable(FOREMAN, ...TRADERS);
      for (const id of TRADERS) await stations.step(id, { now });
      const before = await vault();
      await step();
      const { id } = await guild();
      expect(await guild()).toMatchObject({ treasury: 25_000, total: 0, experience: 0 });
      expect(await all('SELECT contribution::text AS c FROM guild_members')).toEqual(Array(4).fill({ c: '6250' }));
      for (let i = 0; i < 20; i += 1) { now += HOUR; await step(); }
      expect((await guild()).treasury).toBe(25_000);
      now += 4 * HOUR;
      await step();
      expect((await guild()).treasury).toBe(50_000);
      // Месяц простоя — один взнос, а не тридцать.
      now += 30 * DAY;
      await step();
      expect((await guild()).treasury).toBe(75_000);
      for (let i = 0; i < 5; i += 1) { now += DAY; await step(); }
      expect(await guild()).toMatchObject({ treasury: 100_000, total: 0, experience: 0 });
      expect(await vault()).toEqual(before);
      expect(await boosts()).toEqual([]);

      // Опыт — только от того, что внёс игрок, и с нуля, а не с казны персонажей.
      await fund(ann, 1000);
      expect((await api('POST', `/${id}/join`, ann)).ok).toBe(true);
      expect((await api('POST', `/${id}/treasury/deposit`, ann, { amount: '1000' })).ok).toBe(true);
      expect(await guild()).toMatchObject({ total: 1000, experience: 6 });
    });

    it('предел из «Редактора игры» — ноль: казна растёт только от игроков', async () => {
      setServerTuning({ 'character.guild_daily': 0 });
      await crew(...TRADERS);
      now += DAY;
      await step();
      expect((await guild()).treasury).toBe(0);
    });
  });

  describe('усиления', () => {
    const discount = async (who) => {
      const c = await pool.connect();
      try { return await guildFeeDiscount(c, who); } finally { c.release(); }
    };

    it('без живых активных не покупает; вступил — покупает, и усиление действует на него', async () => {
      const { id } = await crew(...TRADERS);
      await setTreasury(100_000);
      now += 6 * MIN;
      await step();
      const sleeper = await user('sleeper', 8 * DAY);
      await api('POST', `/${id}/join`, sleeper);
      now += 6 * MIN;
      await step();
      expect(await boosts()).toEqual([]);

      await api('POST', `/${id}/join`, ann);
      casts.length = 0;
      expect(await step({ want: 'fee' })).toBe(true);
      expect(await boosts()).toEqual([{ kind: 'fee', strength: 0.5, price: 50_000 }]);
      expect(await guild()).toMatchObject({ treasury: 50_000 });
      expect(await discount(ann)).toBe(0.5);
      const late = await user('late');
      await api('POST', `/${id}/join`, late);
      expect(await discount(late)).toBe(0);
      // Покупка и вступление `late`: открытая «Гильдия» перечитывается по каждому.
      expect(casts.filter(([, event]) => event === 'guild.changed')).toEqual([[id, 'guild.changed', {}], [id, 'guild.changed', {}]]);
      // Сообщает сама гильдия и называет, кто потратил казну; самим персонажам не пишем.
      expect(await all("SELECT player_id, title, message FROM player_notices WHERE title LIKE '%включила%' AND player_id <> $1", [sleeper])).toEqual([{
        player_id: ann, title: 'Гильдия включила «Торговая сеть»',
        message: 'Комиссия биржи ниже на 0,5 п. п. Из казны 50.00K ₡, решение: Старшая смены.',
      }]);
      const [name, text] = (await said()).at(-1);
      expect(name).toBe('Старшая смены');
      expect(text).toMatch(/«Торговая сеть».*на 0,5 п\. п\..* 24 ч/);
    });

    it('просьба меняет цель, не хватает — копит на неё; куплено — цель снова своя', async () => {
      const { id } = await crew(...TRADERS);
      await api('POST', `/${id}/join`, ann);
      const next = async () => (await stations.overview(FOREMAN, now)).guild.next;
      expect(await next()).toEqual({ kind: 'production', price: 100_000 });
      await step({ want: 'research' });
      expect(await next()).toEqual({ kind: 'research', price: 100_000 });
      await step({ want: 'fee' });
      expect(await next()).toEqual({ kind: 'fee', price: 50_000 });
      expect(await boosts()).toEqual([]);
      later(DAY);
      await pool.query('UPDATE users SET last_seen_at = $1 WHERE id = $2', [new Date(now), ann]);
      await step();
      expect((await boosts()).map((b) => b.kind)).toEqual(['fee']);
      expect((await guild()).treasury).toBe(0);
      // Цена выросла в полтора раза, действующее не продлевает.
      expect(await next()).toEqual({ kind: 'production', price: 150_000 });
      await setTreasury(75_000);
      await step({ want: 'research' });
      // Действующее просить незачем: цель, о которой просил другой, остаётся.
      await step({ want: 'fee' });
      expect(await boosts()).toHaveLength(1);
      expect(await stations.overview(FOREMAN, now)).toMatchObject({
        credits: 0, stock: {}, orders: [], loans: [], traded: 0,
        guild: { id, name: 'Третья смена', tag: 'SM', level: 1, players: 1, active: 1, seats: 10, characters: 4, treasury: 75_000,
          next: { kind: 'research', price: 150_000 }, boosts: [{ kind: 'fee', strength: 0.5, endsAt: now + DAY }] },
      });
      later(DAY + MIN);
      await step({ want: 'fee' });
      expect((await boosts()).map((b) => b.kind)).toEqual(['fee', 'fee']);
    });

    it('к концу шага объявление с названием усиления уже в чате гильдии: чат не отвечает второй раз', async () => {
      const { id } = await crew(...TRADERS);
      await api('POST', `/${id}/join`, ann);
      await step();
      for (const [kind, { title }] of Object.entries(BOOSTS)) {
        await setTreasury(1_000_000);
        await step({ want: kind });
        expect((await said()).at(-1)[1]).toContain(`«${title}»`);
        later(DAY + MIN);
      }
      expect((await boosts()).map((b) => b.kind)).toEqual(Object.keys(BOOSTS));
    });
  });

  describe('гонки', () => {
    /** Взнос игрока, застывший посередине: казна уже выросла, строка вклада — ещё нет. */
    const halfDeposit = async (who, guildId, amount) => {
      const c = await beginTx(pool);
      await lockVaultRows(c, [{ playerId: who, resource: VAULT_CREDITS }]);
      await c.query('UPDATE guilds SET treasury = treasury + $1, treasury_total = treasury_total + $1 WHERE id = $2', [amount, guildId]);
      return async () => {
        const { rowCount } = await c.query('UPDATE guild_members SET contribution = contribution + $1 WHERE guild_id = $2 AND player_id = $3', [amount, guildId, who]);
        await c.query(rowCount ? 'COMMIT' : 'ROLLBACK');
        c.release();
        return rowCount > 0;
      };
    };
    const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

    it('игрок вносит, пока Старшая решает: лишнего персонажи не внесут, казна сходится', async () => {
      const { id } = await crew(...TRADERS);
      await api('POST', `/${id}/join`, ann);
      await fund(ann, 40_000);
      await setTreasury(90_000);
      now += DAY;
      const finish = await halfDeposit(ann, id, 40_000);
      const stepping = step();
      await pause(200);
      expect(await finish()).toBe(true);
      expect(await stepping).toBe(true);
      expect(await boosts()).toHaveLength(1);
      expect(await guild()).toMatchObject({ treasury: 30_000, total: 40_000 });
    });

    it('исключает того, кто в этот миг вносит: взаимной блокировки нет', async () => {
      const { id } = await crew();
      await api('POST', `/${id}/join`, ann);
      await pool.query('UPDATE guilds SET max_members = 1');
      await pool.query('UPDATE users SET last_seen_at = $1 WHERE id = $2', [new Date(now - 40 * DAY), ann]);
      now += 6 * MIN;
      const finish = await halfDeposit(ann, id, 100);
      const stepping = step();
      await pause(200);
      expect(await finish()).toBe(true);
      expect(await stepping).toBe(true);
      expect(await members(id)).toEqual([FOREMAN]);
    });

    it('шаги, вступления, взносы, выходы и сделки вперемешку: ни отказа, ни потерянного кредита', async () => {
      const { id } = await crew(...TRADERS);
      const players = await Promise.all(Array.from({ length: 6 }, (_, i) => user(`p${i}`)));
      for (const p of players) { await fund(p, 100_000); await fund(p, 1000, 'ore'); }
      // Сделки участников пишут опыт в ту же строку guilds, которую держит шаг.
      const trade = async (type, who) => {
        const c = await beginTx(pool);
        try {
          await acquireMarketLock(c);
          await placeMarketOrder(c, { playerId: who, type, resource: 'ore', quantity: '10', pricePerUnit: '2', organization: true, durationMs: DAY });
          await c.query('COMMIT');
        } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
      };
      let deposited = 0;
      for (let round = 0; round < 12; round += 1) {
        later(5 * HOUR);
        await pool.query('UPDATE users SET last_seen_at = $1 WHERE ai_character IS NULL', [new Date(now)]);
        const results = await Promise.all([
          step(), step({ want: ['production', 'research', 'fee'][round % 3] }),
          ...players.map((p, i) => api('POST', `/${id}/${(round + i) % 4 === 3 ? 'leave' : 'join'}`, p)),
          ...players.map((p) => api('POST', `/${id}/treasury/deposit`, p, { amount: '1500' })),
          trade('buy', players[0]), trade('sell', players[1]),
        ]);
        const replies = results.filter((r) => typeof r === 'object');
        expect(replies.filter((r) => r?.status >= 500)).toEqual([]);
        deposited += replies.filter((r) => r?.message === 'DEPOSIT_SUCCESS').length * 1500;
      }
      const spent = (await boosts()).reduce((sum, b) => sum + b.price, 0);
      const { treasury, total } = await guild();
      const { state } = await one('SELECT state FROM ai_characters WHERE id = $1', [FOREMAN]);
      const crewGave = (await one(`SELECT SUM(m.contribution)::float8 AS n FROM guild_members m JOIN users u ON u.id = m.player_id WHERE u.ai_character IS NOT NULL`)).n;
      expect(deposited).toBeGreaterThan(0);
      expect(total).toBe(deposited);
      expect(treasury).toBe(deposited + crewGave - spent);
      // 60 часов — не больше трёх взносов каждого.
      expect(crewGave).toBeLessThanOrEqual(75_000);
      expect(state.goal === null || typeof state.goal === 'string').toBe(true);
    }, 60_000);
  });

  describe('чат и приглашение', () => {
    it('здоровается один раз — и после рестарта, и с вернувшимся', async () => {
      const { id } = await crew();
      const bob = await user('bob');
      for (const p of [ann, bob]) await api('POST', `/${id}/join`, p);
      now += 6 * MIN;
      await step();
      expect(await said()).toEqual([['Старшая смены', expect.stringContaining('ann и bob')]]);
      await api('POST', `/${id}/leave`, bob);
      await api('POST', `/${id}/join`, bob);
      now += 3 * HOUR;
      await createStations(pool).step(FOREMAN, { now });
      expect(await said()).toHaveLength(1);
      await api('POST', `/${id}/join`, await user('carl'));
      now += 6 * MIN;
      await step();
      expect((await said()).at(-1)[1]).toMatch(/: carl\./);
      expect(await said('global_chat')).toEqual([]);
    });

    it('зовёт раз в сутки, через общую очередь, и только пока места есть', async () => {
      const { id } = await crew();
      await api('POST', `/${id}/join`, ann);
      await stations.announce(now);
      expect(await said('global_chat')).toEqual([['Старшая смены', expect.stringMatching(/«Третья смена» \[SM\].*мест.?: 9\./)]]);
      for (let i = 0; i < 22; i += 1) { now += HOUR; await step(); await stations.announce(now); }
      expect(await said('global_chat')).toHaveLength(1);
      now += 3 * HOUR;
      await step();
      // Последнее место заняли между шагом и репликой.
      await pool.query('UPDATE guilds SET max_members = 1');
      expect(await stations.announce(now)).toBeNull();
      await pool.query('UPDATE guilds SET max_members = 10');
      expect(await stations.announce(now)).not.toBeNull();
      expect(await said('global_chat')).toHaveLength(2);
    });

    it('в игре никого — не зовёт, а ждёт первого, кто войдёт', async () => {
      await crew();
      const online = vi.spyOn(realtimeHub, 'connectionCount', 'get').mockReturnValue(0);
      for (let i = 0; i < 48; i += 1) { now += HOUR; await step(); await stations.announce(now); }
      expect(await said('global_chat')).toEqual([]);
      online.mockReturnValue(1);
      await stations.announce(now);
      expect(await said('global_chat')).toHaveLength(1);
    });

    it('выключили до реплики — не зовёт', async () => {
      await crew();
      await disable(FOREMAN);
      await enable(FOREMAN);
      expect(await stations.announce(now)).toBeNull();
    });
  });

  it('исключает отсутствующего только из полной гильдии, по одному, и он узнаёт об этом сразу', async () => {
    const { id } = await crew(...TRADERS);
    const [old, older] = [await user('old'), await user('older')];
    for (const p of [old, older, ann]) await api('POST', `/${id}/join`, p);
    await pool.query('UPDATE users SET last_seen_at = $1 WHERE id = $2', [new Date(now - 40 * DAY), old]);
    await pool.query('UPDATE users SET last_seen_at = $1 WHERE id = $2', [new Date(now - 50 * DAY), older]);
    now += 6 * MIN;
    await step();
    expect(await members(id)).toHaveLength(7);
    // Вносил — уходит вторым, хотя его не было дольше.
    await pool.query('UPDATE guild_members SET contribution = 10 WHERE player_id = $1', [older]);
    // Персонажи мест не занимают: из трёх мест заняты все три.
    await pool.query('UPDATE guilds SET max_members = 3');
    now += 6 * MIN;
    await step();
    expect(await members(id)).toEqual([FOREMAN, ...TRADERS, 'ann', 'older'].sort());
    expect(casts).toContainEqual([old, 'guild', null]);
    expect((await one('SELECT guild_id FROM traders WHERE player_id = $1', [old])).guild_id).toBeNull();
    // Не наказание: сказано, почему, и вернуться можно, как только освободится место.
    expect(await all("SELECT title, message FROM player_notices WHERE player_id = $1 AND tone = 'warning'", [old])).toEqual([{
      title: 'Вас исключили из гильдии «Третья смена»',
      message: 'Вас не было больше 30 дн., а мест в гильдии не осталось. Вернуться можно, когда будет место.',
    }]);
    expect(await all('SELECT 1 FROM guild_bans')).toEqual([]);
    now += 6 * MIN;
    await step();
    expect(await members(id)).toContain('older');
  });

  describe('выключение и удаление', () => {
    it('выключена: гильдия, казна и живые на месте, шагов нет', async () => {
      const { id } = await crew(...TRADERS);
      await api('POST', `/${id}/join`, ann);
      await disable(FOREMAN);
      now += 2 * DAY;
      expect(await step()).toBe(false);
      expect(await one('SELECT treasury::float8 AS treasury FROM guilds WHERE id = $1', [id])).toEqual({ treasury: 25_000 });
      expect(await members(id)).toContain('ann');
      await enable(FOREMAN);
      await step();
      expect(await guild()).toMatchObject({ id, treasury: 50_000 });
    });

    it('удалена: персонажи выходят, гильдия с казной — живому; вернувшаяся начинает новую и дважды не вносит', async () => {
      const { id } = await crew(...TRADERS);
      const bob = await user('bob');
      for (const p of [ann, bob]) await api('POST', `/${id}/join`, p);
      await pool.query("UPDATE guild_members SET contribution = 10 WHERE player_id = $1", [bob]);
      now += 6 * MIN;
      await step();
      expect(await said()).toHaveLength(1);
      casts.length = 0;

      expect(await stations.remove(FOREMAN)).toMatchObject({ name: 'Старшая смены', guild: { id, heirId: bob } });
      expect(await one('SELECT leader_id, treasury::float8 AS treasury FROM guilds')).toEqual({ leader_id: bob, treasury: 25_000 });
      expect(await all('SELECT player_id, role FROM guild_members ORDER BY role')).toEqual([{ player_id: bob, role: 'leader' }, { player_id: ann, role: 'member' }]);
      expect(casts).toEqual([[id, 'guild.changed', {}]]);
      expect(await all("SELECT player_id, title FROM player_notices WHERE title LIKE '%лидер%' ORDER BY id")).toEqual([
        { player_id: bob, title: 'Вы теперь лидер гильдии «Третья смена»' }, { player_id: ann, title: 'Новый лидер гильдии «Третья смена»: bob' },
      ]);
      expect(await stations.guildOf()).toBeNull();
      // Торговцы без Старшей работают как прежде.
      expect(await stations.step('supplier', { now })).toBe(true);

      await pool.query('UPDATE ai_characters SET removed = FALSE, enabled = TRUE WHERE id = $1', [FOREMAN]);
      // Первый шаг из админки сорвался — вернувшуюся подхватит общий проход.
      now += HOUR;
      await runCharacters(pool, stations, { tick: async () => {} }, now);
      const next = await guild();
      expect(next).toMatchObject({ name: 'Третья смена 2', tag: 'SM2', treasury: 0 });
      await api('POST', `/${id}/leave`, ann);
      await api('POST', `/${next.id}/join`, ann);
      now += 2 * HOUR;
      await step();
      expect(await all('SELECT message FROM guild_chat WHERE guild_id = $1', [next.id])).toEqual([]);
      now += DAY;
      await step();
      expect((await guild()).treasury).toBe(25_000);
    });

    it('удалена без живых — гильдия закрыта', async () => {
      await crew(...TRADERS);
      expect((await stations.remove(FOREMAN)).guild.heirId).toBeNull();
      expect((await one('SELECT COUNT(*)::int AS n FROM guilds')).n).toBe(0);
      expect((await one('SELECT COUNT(*)::int AS n FROM guild_members')).n).toBe(0);
    });

    it('последний живой выходит, пока Старшую удаляют: гильдия не достаётся ушедшему', async () => {
      const { id } = await crew();
      await api('POST', `/${id}/join`, ann);
      // Выход, застывший посередине: замок состава взят, строка участника удалена, но не записана.
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        await lockGuild(c, id);
        await c.query('DELETE FROM guild_members WHERE player_id = $1', [ann]);
        const removing = stations.remove(FOREMAN);
        await new Promise((resolve) => { setTimeout(resolve, 200); });
        await c.query('COMMIT');
        expect((await removing).guild.heirId).toBeNull();
      } finally { c.release(); }
      expect((await one('SELECT COUNT(*)::int AS n FROM guilds')).n).toBe(0);
    });
  });
});
