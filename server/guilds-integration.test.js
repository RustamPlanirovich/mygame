/**
 * Гильдии на настоящей PostgreSQL (аудит 12.2026, пп. 30, 53, 94, 95, 104).
 *
 * Запускается только с явно заданной TEST_GUILD_DATABASE_URL, таблицы — в отдельной схеме.
 * Гонки проверяются настоящими параллельными запросами: оба правила («игрок в одной гильдии» и
 * «не больше N участников») раньше держались на «прочитал — проверил — записал», и чистой
 * функцией эту ошибку не поймать.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import express from 'express';
import { initMarketTables, placeMarketOrder } from './market.js';
import { buyGuildBoost, guildFeeDiscount } from './guild-boosts.js';
import { maintainGuilds } from './guild-notices.js';
import { depositExperience } from './guild-bonuses.js';
import { fillGuildNameKeys } from './guild-rules.js';
import { createGuildRoutes, initGuildTables, lockGuild, postGuildMessage, replaceLeader } from './guilds.js';
import { realtimeHub } from './realtime.js';
import { ROSTER } from './characters/roster.js';
import { initCharacterTables } from './contact-character.js';
import { initContactTables } from './contact.js';
import { initTradingGuild } from './trading-guild/index.js';
import { beginTx, dbUnits, lockVaultRows, vaultCredit, VAULT_CREDITS } from './market-vault.js';

const url = process.env.TEST_GUILD_DATABASE_URL;

describe.skipIf(!url)('Гильдии — PostgreSQL', () => {
  let admin, pool, server, base;
  const schema = `guilds_test_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 20 });
    await pool.query('CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT)');
    await initMarketTables(pool);
    // Список гильдий читает и состояние торговой гильдии — её таблицы должны быть.
    await pool.query('CREATE TABLE market_sim_resource_quotes (resource TEXT PRIMARY KEY, price NUMERIC)');
    await initTradingGuild(pool);
    await initGuildTables(pool);
    // Паузу гильдии список и вступление узнают из таблицы персонажей.
    await initContactTables(pool);
    await initCharacterTables(pool);
    const app = express();
    app.use(express.json());
    createGuildRoutes(app, pool, async (req, _res, next) => {
      req.userId = Number(req.get('Test-User'));
      req.userEmail = (await pool.query('SELECT email FROM users WHERE id = $1', [req.userId])).rows[0]?.email;
      next();
    });
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${server.address().port}/api/guilds`;
    // Соединения открываем заранее: на холодном пуле запросы идут по одному, и гонки нет.
    await Promise.all(Array.from({ length: 20 }, () => pool.query('SELECT pg_sleep(0.1)')));
  }, 30000);

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) {
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    }
  });

  // Номера игроков не сбрасываем: лимит частоты чата помнит их между тестами.
  beforeEach(() => pool.query('TRUNCATE users, guilds, market_vault_ledger CASCADE'));

  let seq = 0;
  const player = async (credits = 0) => {
    seq += 1;
    const { rows } = await pool.query('INSERT INTO users (email) VALUES ($1) RETURNING id', [`игрок${seq}@секрет.test`]);
    const id = rows[0].id;
    if (credits > 0) {
      const client = await beginTx(pool);
      await lockVaultRows(client, [{ playerId: id, resource: VAULT_CREDITS }]);
      await vaultCredit(client, id, VAULT_CREDITS, dbUnits(String(credits)), 'test');
      await client.query('COMMIT');
      client.release();
    }
    return id;
  };
  const api = async (method, path, user, body) => {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'Test-User': String(user) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, ...(await response.json()) };
  };
  const guild = async (leader) => {
    seq += 1;
    const created = await api('POST', '', leader, { name: `Гильдия ${seq}`, tag: `T${seq.toString(36)}`.toUpperCase().slice(0, 4) });
    expect(created.ok, JSON.stringify(created)).toBe(true);
    return created.guild?.id ?? (await api('GET', '/my', leader)).guild.id;
  };
  const members = async (id) =>
    (await pool.query('SELECT player_id, role FROM guild_members WHERE guild_id = $1 ORDER BY player_id', [id])).rows;
  const vault = async (id) =>
    Number((await pool.query('SELECT available FROM market_vault WHERE player_id = $1 AND resource = $2', [id, VAULT_CREDITS])).rows[0]?.available ?? 0);

  describe('гонки', () => {
    it('параллельные вступления в разные гильдии оставляют игрока в одной', async () => {
      const guilds = [];
      for (let i = 0; i < 8; i += 1) guilds.push(await guild(await player()));
      for (let round = 0; round < 5; round += 1) {
        const joiner = await player();
        const results = await Promise.all(guilds.map((id) => api('POST', `/${id}/join`, joiner)));
        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect(results.filter((r) => !r.ok).every((r) => r.error === 'ALREADY_IN_GUILD')).toBe(true);
        const rows = await pool.query('SELECT guild_id FROM guild_members WHERE player_id = $1', [joiner]);
        expect(rows.rowCount).toBe(1);
      }
    });

    it('параллельные вступления не превышают лимит участников', async () => {
      const id = await guild(await player());
      await pool.query('UPDATE guilds SET max_members = 4 WHERE id = $1', [id]);
      const joiners = await Promise.all(Array.from({ length: 12 }, () => player()));
      const results = await Promise.all(joiners.map((j) => api('POST', `/${id}/join`, j)));
      expect(results.filter((r) => r.ok)).toHaveLength(3);
      expect(await members(id)).toHaveLength(4);
      expect(new Set(results.filter((r) => !r.ok).map((r) => r.error))).toEqual(new Set(['GUILD_FULL']));
    });

    it('параллельные взносы не тратят больше, чем есть в сейфе', async () => {
      const leader = await player(500);
      const id = await guild(leader);
      const before = await vault(leader);
      const results = await Promise.all(Array.from({ length: 10 }, () => api('POST', `/${id}/treasury/deposit`, leader, { amount: '100' })));
      expect(before).toBe(500);
      expect(results.filter((r) => r.ok)).toHaveLength(5);
      expect(await vault(leader)).toBe(0);
      const treasury = await pool.query('SELECT treasury FROM guilds WHERE id = $1', [id]);
      expect(Number(treasury.rows[0].treasury)).toBe(500);
    });

    it('опыт за взносы зависит от их суммы, а не от числа (аудит 12.2026, п. 204)', async () => {
      const experience = async (amounts) => {
        const leader = await player(1000);
        const id = await guild(leader);
        const results = await Promise.all(amounts.map((amount) => api('POST', `/${id}/treasury/deposit`, leader, { amount })));
        expect(results.every((r) => r.ok)).toBe(true);
        return Number((await pool.query('SELECT experience FROM guilds WHERE id = $1', [id])).rows[0].experience);
      };
      const once = await experience(['1000']);
      expect(once).toBe(6);
      expect(await experience(Array(20).fill('50'))).toBe(once);
    });

    it('роспуск во время вступления не оставляет участника без гильдии', async () => {
      for (let i = 0; i < 5; i += 1) {
        const leader = await player();
        const id = await guild(leader);
        const joiner = await player();
        await Promise.all([api('DELETE', `/${id}`, leader), api('POST', `/${id}/join`, joiner)]);
        const trader = await pool.query('SELECT guild_id FROM traders WHERE player_id = $1', [joiner]);
        expect(trader.rows[0]?.guild_id ?? null).toBeNull();
        expect(await members(id)).toHaveLength(0);
      }
    });
  });

  describe('взнос в казну', () => {
    it('непригодная сумма не меняет ничего', async () => {
      const leader = await player(500);
      const id = await guild(leader);
      for (const amount of ['1e400', 'Infinity', 'NaN', -5, 0, '0.0000001', null, {}, 'сто']) {
        const result = await api('POST', `/${id}/treasury/deposit`, leader, { amount });
        expect([amount, result.status, result.error]).toEqual([amount, 400, 'INVALID_AMOUNT']);
      }
      expect(await vault(leader)).toBe(500);
      const row = await pool.query('SELECT treasury, experience FROM guilds WHERE id = $1', [id]);
      expect([Number(row.rows[0].treasury), Number(row.rows[0].experience)]).toEqual([0, 0]);
    });

    it('чужая гильдия: сейф не тронут', async () => {
      const id = await guild(await player());
      const stranger = await player(500);
      const result = await api('POST', `/${id}/treasury/deposit`, stranger, { amount: 100 });
      expect(result.error).toBe('NOT_IN_GUILD');
      expect(await vault(stranger)).toBe(500);
    });
  });

  describe('усиления за казну', () => {
    const DAY = 24 * 60 * 60 * 1000;
    /** Гильдия с казной и уровнем; участники активны, вступили час назад. */
    const richGuild = async ({ treasury = 10_000_000, level = 1, extra = 0 } = {}) => {
      const leader = await player();
      const id = await guild(leader);
      const others = await Promise.all(Array.from({ length: extra }, () => player()));
      for (const other of others) expect((await api('POST', `/${id}/join`, other)).ok).toBe(true);
      await pool.query('UPDATE guilds SET treasury = $2, treasury_total = $2, level = $3 WHERE id = $1', [id, treasury, level]);
      await pool.query('UPDATE users SET last_seen_at = NOW()');
      await pool.query("UPDATE guild_members SET joined_at = NOW() - INTERVAL '1 hour'");
      return { id, leader, others };
    };
    const buy = (id, user, kind, expectedPrice) => api('POST', `/${id}/boosts`, user, { kind, expectedPrice });
    const boosts = async (user) => (await api('GET', '/my', user)).guild.boosts;
    const offer = async (user, kind) => (await boosts(user)).offers.find((o) => o.kind === kind);
    const treasury = async (id) => Number((await pool.query('SELECT treasury FROM guilds WHERE id = $1', [id])).rows[0].treasury);
    const discount = async (user) => {
      const client = await pool.connect();
      try {
        return await guildFeeDiscount(client, user);
      } finally {
        client.release();
      }
    };
    /** Сдвинуть всё купленное и отметку цены в прошлое. */
    const timePasses = async (id, ms) => {
      await pool.query(
        `UPDATE guild_boosts SET created_at = created_at - $2 * INTERVAL '1 ms', starts_at = starts_at - $2 * INTERVAL '1 ms',
                ends_at = ends_at - $2 * INTERVAL '1 ms' WHERE guild_id = $1`, [id, ms]);
      await pool.query("UPDATE guilds SET boost_bought_at = boost_bought_at - $2 * INTERVAL '1 ms' WHERE id = $1", [id, ms]);
    };

    it('лидер покупает: казна убыла на цену, действует на всех, запись в журнале, следующая дороже', async () => {
      const { id, leader, others } = await richGuild({ extra: 2 });
      expect(await offer(leader, 'production')).toEqual({ kind: 'production', price: '100000', strength: 6 });
      const bought = await buy(id, leader, 'production', '100000');
      expect(bought).toMatchObject({ ok: true, strength: 6, price: '100000' });
      expect(bought.endsAt - bought.startsAt).toBe(DAY);
      expect(await treasury(id)).toBe(9_900_000);
      const seen = await boosts(others[0]);
      expect(seen.active).toEqual([expect.objectContaining({ kind: 'production', strength: 6, forMe: true })]);
      expect(seen.log).toEqual([expect.objectContaining({ kind: 'production', price: '100000' })]);
      expect(seen.offers.map((o) => o.price)).toEqual(['150000', '150000', '75000']);
    });

    it('две покупки сразу: проходит одна, вторая узнаёт новую цену', async () => {
      const { id, leader, others } = await richGuild({ extra: 1 });
      expect((await api('POST', `/${id}/promote`, leader, { targetPlayerId: String(others[0]), expectedRole: 'member' })).ok).toBe(true);
      const results = await Promise.all([leader, others[0], leader, others[0]].map((u) => buy(id, u, 'research', '100000')));
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      for (const r of results.filter((x) => !x.ok)) expect([r.status, r.error, r.price]).toEqual([409, 'PRICE_CHANGED', '150000']);
      expect(await treasury(id)).toBe(9_900_000);
    });

    it('рядовой, чужой и пустая казна: казна не тронута, усиления нет', async () => {
      const { id, leader, others } = await richGuild({ treasury: 99_999, extra: 1 });
      expect((await buy(id, others[0], 'production', '100000')).error).toBe('TREASURY_FORBIDDEN');
      expect((await buy(id, await player(), 'production', '100000')).error).toBe('NOT_IN_GUILD');
      expect((await buy(id, leader, 'production', '100000')).error).toBe('TREASURY_LOW');
      expect((await buy(id, leader, 'constructor', '100000')).error).toBe('UNKNOWN_BOOST');
      expect((await buy(id, leader, 'production', undefined)).error).toBe('PRICE_CHANGED');
      expect(await treasury(id)).toBe(99_999);
      expect((await boosts(leader)).log).toEqual([]);
    });

    it('слоты по уровню: на 1-м второе усиление не купить, на 4-м можно два, на 8-м три', async () => {
      const kinds = ['production', 'research', 'fee'];
      for (const [level, expected] of [[1, 1], [4, 2], [8, 3]]) {
        const { id, leader } = await richGuild({ level });
        const results = [];
        for (const kind of kinds) results.push(await buy(id, leader, kind, (await offer(leader, kind)).price));
        expect(results.map((r) => (r.ok ? 'ok' : r.error))).toEqual(kinds.map((_, i) => (i < expected ? 'ok' : 'BOOST_SLOTS_FULL')));
      }
    });

    it('повторная покупка встаёт следом, запас — не больше 72 ч', async () => {
      const { id, leader } = await richGuild();
      const results = [];
      for (let i = 0; i < 4; i += 1) results.push(await buy(id, leader, 'production', (await offer(leader, 'production')).price));
      expect(results.map((r) => r.ok || r.error)).toEqual([true, true, true, 'BOOST_QUEUE_FULL']);
      expect(results[1].startsAt).toBe(results[0].endsAt);
      expect(results[2].startsAt).toBe(results[1].endsAt);
    });

    it('цена опускается за сутки без покупок, но не за сутки самой покупки', async () => {
      const { id, leader } = await richGuild();
      await buy(id, leader, 'production', '100000');
      await timePasses(id, 1.5 * DAY);
      expect((await offer(leader, 'production')).price).toBe('150000');
      await timePasses(id, 1 * DAY);
      expect((await offer(leader, 'production')).price).toBe('100000');
    });

    it('купленное до вступления на новичка не действует, у ушедшего пропадает', async () => {
      const { id, leader, others } = await richGuild({ extra: 1 });
      expect((await buy(id, leader, 'fee', '50000')).ok).toBe(true);
      const late = await player();
      await api('POST', `/${id}/join`, late);
      expect((await boosts(late)).active).toEqual([expect.objectContaining({ kind: 'fee', forMe: false })]);
      expect([await discount(others[0]), await discount(late)]).toEqual([0.5, 0]);
      await api('POST', `/${id}/leave`, others[0]);
      expect(await discount(others[0])).toBe(0);
      expect((await api('GET', '/my', others[0])).guild ?? null).toBeNull();
    });

    it('истёкшее не действует', async () => {
      const { id, leader } = await richGuild();
      await buy(id, leader, 'fee', '50000');
      expect(await discount(leader)).toBe(0.5);
      await timePasses(id, DAY + 1000);
      // Вступил раньше покупки: без этого скидка пропала бы из-за правила о новичках.
      await pool.query("UPDATE guild_members SET joined_at = NOW() - INTERVAL '9 days'");
      expect(await discount(leader)).toBe(0);
      expect((await boosts(leader)).active).toEqual([]);
    });

    it('скидка попадает в комиссию ордера', async () => {
      const feeOf = async (user) => {
        const client = await beginTx(pool);
        try {
          const placed = await placeMarketOrder(client, { playerId: user, type: 'buy', resource: 'steel', quantity: 10, pricePerUnit: 1 });
          await client.query('ROLLBACK');
          return Number(placed.newOrder.fee_percent);
        } finally {
          client.release();
        }
      };
      const leader = await player(100_000);
      const id = await guild(leader);
      await pool.query('UPDATE guilds SET treasury = 1000000 WHERE id = $1', [id]);
      const before = await feeOf(leader);
      expect((await buy(id, leader, 'fee', '50000')).ok).toBe(true);
      expect(await feeOf(leader)).toBeCloseTo(before - 0.5, 9);
    });

    it('потратили всё и внесли снова — опыт не начисляется второй раз', async () => {
      const leader = await player(200_000);
      const id = await guild(leader);
      const state = async () => {
        const { rows } = await pool.query('SELECT experience, treasury, treasury_total FROM guilds WHERE id = $1', [id]);
        return [Number(rows[0].experience), Number(rows[0].treasury), Number(rows[0].treasury_total)];
      };
      const deposit = () => api('POST', `/${id}/treasury/deposit`, leader, { amount: '100000' });
      await deposit();
      const [once] = await state();
      expect(once).toBeGreaterThan(5);
      expect((await buy(id, leader, 'production', '100000')).ok).toBe(true);
      expect(await state()).toEqual([once, 0, 100_000]);
      await deposit();
      // Удвоение взносов по логарифму опыта не добавляет, а счёт от пустой казны выдал бы всё заново.
      expect(await state()).toEqual([once, 100_000, 200_000]);
    });

    it('казна гильдии торговцев неприкосновенна', async () => {
      const { id, leader } = await richGuild();
      await pool.query("UPDATE guilds SET organization_key = 'test' WHERE id = $1", [id]);
      expect((await buy(id, leader, 'production', '100000')).error).toBe('GUILD_CLOSED');
      expect(await boosts(leader)).toBeNull();
      expect(await treasury(id)).toBe(10_000_000);
    });
  });

  /* Гильдия сообщает о себе, и вступают в неё не наугад (bigplan 77). */
  describe('что узнаёт игрок', () => {
    const named = async (name, credits = 0) => {
      const id = await player(credits);
      await pool.query('UPDATE users SET game_name = $2, last_seen_at = NOW() WHERE id = $1', [id, name]);
      return id;
    };
    const notices = async (id) => (await pool.query(
      'SELECT tone, title, message, link FROM player_notices WHERE player_id = $1 ORDER BY id', [id])).rows;
    const titles = async (id) => (await notices(id)).map((n) => n.title);
    const forget = () => pool.query('TRUNCATE player_notices');
    /** «Северный узел»: лидер Гром, офицер Заря, рядовой Ветер; в казне миллион. */
    const crew = async () => {
      const [leader, officer, member] = [await named('Гром'), await named('Заря'), await named('Ветер')];
      const { guild: { id } } = await api('POST', '', leader, { name: 'Северный узел', tag: 'SEV' });
      for (const p of [officer, member]) expect((await api('POST', `/${id}/join`, p)).ok).toBe(true);
      expect((await api('POST', `/${id}/promote`, leader, { targetPlayerId: officer })).ok).toBe(true);
      await pool.query('UPDATE guilds SET treasury = 1000000, treasury_total = 1000000');
      return { id, leader, officer, member };
    };
    const buy = (id, user, kind, expectedPrice) => api('POST', `/${id}/boosts`, user, { kind, expectedPrice });

    it('вступление и назначение: лидеру — о новичке, офицеру — что ему доверили', async () => {
      const { leader, officer, member } = await crew();
      expect(await titles(leader)).toEqual(['В гильдии новый участник: Заря', 'В гильдии новый участник: Ветер']);
      expect((await notices(officer)).at(-1)).toMatchObject({
        tone: 'success', title: 'Вы теперь офицер гильдии «Северный узел»', link: { to: 'guild', tab: 'mine' },
        message: 'Можно тратить казну на усиления, исключать рядовых участников и назначать офицеров. Решение: Гром.',
      });
      expect(await notices(member)).toEqual([]);
    });

    it('казну потратил офицер: лидер видит, кто, на что и сколько; продление названо продлением', async () => {
      const { id, leader, officer, member } = await crew();
      await forget();
      expect((await buy(id, officer, 'research', '100000')).extended).toBe(false);
      expect((await buy(id, officer, 'research', '150000')).extended).toBe(true);
      for (const p of [leader, officer, member]) {
        expect((await notices(p)).map((n) => [n.title, n.message])).toEqual([
          ['Гильдия включила «Общий архив»', 'Исследования быстрее на 9%. Из казны 100.00K ₡, решение: Заря.'],
          ['Гильдия продлила «Общий архив» ещё на 24 ч', 'В это время исследования быстрее на 9%. Из казны 150.00K ₡, решение: Заря.'],
        ]);
      }
    });

    it('исключённый узнаёт, что потерял и когда может вернуться; сутки не пускают, потом — можно', async () => {
      const { id, leader, officer, member } = await crew();
      await buy(id, leader, 'research', '100000');
      await forget();
      expect((await api('POST', `/${id}/kick`, officer, { targetPlayerId: member })).ok).toBe(true);
      expect(await notices(member)).toEqual([{
        tone: 'warning', title: 'Вас исключили из гильдии «Северный узел»', link: { to: 'guild', tab: 'find' },
        message: 'Усиление «Общий архив» на вас больше не действует. Вернуться в эту гильдию можно через 24 ч.',
      }]);
      // Лидеру — чьё это решение; самому офицеру повторять незачем.
      expect((await notices(leader)).map((n) => [n.title, n.message])).toEqual([['Больше не в гильдии: Ветер', 'Исключение. Решение: Заря.']]);
      expect(await notices(officer)).toEqual([]);

      const mine = await api('GET', '/my', member);
      expect(mine).toMatchObject({ guild: null, bans: [{ guildId: id }] });
      expect(mine.bans[0].until - mine.serverNow).toBeGreaterThan(23.9 * 3_600_000);
      expect(await api('POST', `/${id}/join`, member)).toMatchObject({ status: 403, error: 'GUILD_BAN' });
      // В чужую — пожалуйста: запрет только на эту.
      const other = await guild(await player());
      expect((await api('POST', `/${other}/join`, member)).ok).toBe(true);
      await api('POST', `/${other}/leave`, member);

      await pool.query("UPDATE guild_bans SET until = NOW() - INTERVAL '1 second'");
      expect((await api('POST', `/${id}/join`, member)).ok).toBe(true);
    });

    it('вышедшему сам — ни уведомления, ни запрета; лидер узнаёт', async () => {
      const { id, leader, member } = await crew();
      await forget();
      await api('POST', `/${id}/leave`, member);
      expect(await notices(member)).toEqual([]);
      expect(await titles(leader)).toEqual(['Больше не в гильдии: Ветер']);
      expect((await api('POST', `/${id}/join`, member)).ok).toBe(true);
    });

    it('передача лидерства и роспуск: знают все, кого это коснулось', async () => {
      const { id, leader, officer, member } = await crew();
      await forget();
      await api('POST', `/${id}/promote`, leader, { targetPlayerId: officer, expectedRole: 'officer' });
      expect(await titles(officer)).toEqual(['Вы теперь лидер гильдии «Северный узел»']);
      expect(await titles(member)).toEqual(['Новый лидер гильдии «Северный узел»: Заря']);
      expect(await notices(leader)).toEqual([]);

      await buy(id, officer, 'production', '100000');
      // Вступивший после покупки усиления не терял: говорить ему о нём нельзя.
      const late = await named('Искра');
      await api('POST', `/${id}/join`, late);
      await forget();
      await api('DELETE', `/${id}`, officer);
      expect((await notices(member))[0]).toMatchObject({
        title: 'Гильдию «Северный узел» распустили', link: { to: 'guild', tab: 'find' },
        message: 'Решение лидера. Усиление «Общая смена» на вас больше не действует. Можно вступить в другую или создать свою.',
      });
      expect((await notices(late))[0].message).toBe('Решение лидера. Можно вступить в другую или создать свою.');
      expect(await notices(officer)).toEqual([]);
    });

    it('усиление кончилось — один раз и тем, на кого оно действовало; продлённое не кончается', async () => {
      const { id, leader, member } = await crew();
      await buy(id, leader, 'production', '100000');
      const late = await named('Искра');
      await api('POST', `/${id}/join`, late);
      await buy(id, leader, 'production', '150000');
      const newcomer = await named('Новик');
      await api('POST', `/${id}/join`, newcomer);
      await forget();
      const later = async (hours) => {
        const back = "- $1 * INTERVAL '1 hour'";
        await pool.query(`UPDATE guild_boosts SET created_at = created_at ${back}, starts_at = starts_at ${back}, ends_at = ends_at ${back}`, [hours]);
        await pool.query(`UPDATE guild_members SET joined_at = joined_at ${back}`, [hours]);
      };
      expect(await maintainGuilds(pool)).toBe(0);
      await later(24.5);
      expect(await maintainGuilds(pool)).toBe(0);
      await later(24);
      // Четверо были в гильдии, когда продлевали; вступившему после терять нечего.
      expect(await maintainGuilds(pool)).toBe(4);
      expect(await titles(member)).toEqual(['Усиление «Общая смена» закончилось']);
      expect(await titles(late)).toEqual(['Усиление «Общая смена» закончилось']);
      expect(await notices(newcomer)).toEqual([]);
      expect(await maintainGuilds(pool)).toBe(0);
    });

    it('отказ ничего не сообщает: казны не хватило, прав нет', async () => {
      const { id, leader, officer, member } = await crew();
      await pool.query('UPDATE guilds SET treasury = 10');
      await forget();
      expect((await buy(id, leader, 'production', '100000')).error).toBe('TREASURY_LOW');
      expect((await api('POST', `/${id}/kick`, member, { targetPlayerId: officer })).status).toBe(403);
      expect((await pool.query('SELECT 1 FROM player_notices')).rowCount).toBe(0);
    });

    it('открытая у других «Гильдия» перечитывается сразу: состав, роли, казна, набор', async () => {
      const { id, leader, officer, member } = await crew();
      const cast = vi.spyOn(realtimeHub, 'broadcastToGuild');
      const told = async (action) => {
        cast.mockClear();
        expect((await action()).ok).toBe(true);
        return cast.mock.calls;
      };
      const changed = [[id, 'guild.changed', {}]];
      const joiner = await player(100);
      expect(await told(() => api('POST', `/${id}/join`, joiner))).toEqual(changed);
      expect(await told(() => api('POST', `/${id}/treasury/deposit`, joiner, { amount: 10 }))).toEqual(changed);
      expect(await told(() => api('POST', `/${id}/leave`, joiner))).toEqual(changed);
      expect(await told(() => api('POST', `/${id}/demote`, leader, { targetPlayerId: officer }))).toEqual(changed);
      expect(await told(() => api('POST', `/${id}/recruiting`, leader, { open: false }))).toEqual(changed);
      expect(await told(() => api('POST', `/${id}/kick`, leader, { targetPlayerId: member }))).toEqual(changed);
      cast.mockRestore();
    });

    it('набор закрывает только лидер; в закрытую не вступить, в списке это видно', async () => {
      const { id, leader, officer } = await crew();
      expect((await api('POST', `/${id}/recruiting`, officer, { open: false })).status).toBe(403);
      expect((await api('POST', `/${id}/recruiting`, leader, { open: 'нет' })).status).toBe(400);
      expect((await api('POST', `/${id}/recruiting`, leader, { open: false })).ok).toBe(true);
      const stranger = await player();
      expect(await api('POST', `/${id}/join`, stranger)).toMatchObject({ status: 403, error: 'GUILD_RECRUITING_CLOSED' });
      expect((await api('GET', '', stranger)).guilds.find((g) => g.id === id).recruiting).toBe(false);
      await api('POST', `/${id}/recruiting`, leader, { open: true });
      expect((await api('POST', `/${id}/join`, stranger)).ok).toBe(true);
    });

    it('список говорит, что включено сейчас и сколько активных; числа правил — с сервера', async () => {
      const { id, leader, officer, member } = await crew();
      await pool.query("UPDATE users SET last_seen_at = NOW() - INTERVAL '8 days' WHERE id = $1", [member]);
      await buy(id, leader, 'production', '100000');
      const bought = await buy(id, officer, 'production', '150000');
      const list = await api('GET', '', leader);
      expect(list.guilds.find((g) => g.id === id)).toMatchObject({
        activeMembers: 2, recruiting: true, liveBoosts: [{ kind: 'production', strength: 4, endsAt: bought.endsAt }],
      });
      expect(list.rules).toMatchObject({
        fee: { base: 2, member: 1.5, bulkOff: 0.5, bulkFrom: 100_000 }, tradeXp: 5, kickHours: 24,
        boosts: { secondLevel: 4, thirdLevel: 8, priceGrowth: 1.5, kinds: { production: { perMember: 2, limit: 10 }, fee: { flat: 0.5 } } },
      });
      expect(list.rules.levels.map((l) => [l.level, l.experience, l.seats, l.opens.join()])).toEqual([
        [1, 0, 10, 'trade_fee_reduction'], [2, 1000, 15, ''], [3, 4000, 20, 'priority_orders'], [4, 9000, 25, 'second_boost'], [5, 16000, 30, 'bulk_discount'],
        [6, 25000, 35, ''], [7, 36000, 40, 'extended_order_time'], [8, 49000, 45, 'third_boost'], [9, 64000, 50, ''], [10, 81000, 55, ''],
      ]);
    });

    it('опыт за взнос назван и совпал с начисленным', async () => {
      const leader = await named('Гром', 1000);
      const { guild: { id } } = await api('POST', '', leader, { name: 'Проба пера', tag: 'PRB' });
      expect(await api('POST', `/${id}/treasury/deposit`, leader, { amount: 1000 })).toMatchObject({ experience: depositExperience('0', '1000') });
      expect((await api('GET', '/my', leader)).guild).toMatchObject({ experience: '6', treasuryTotal: '1000' });
    });
  });

  describe('название', () => {
    const create = async (name, tag) => (await api('POST', '', await player(), { name, tag })).error ?? 'ok';
    const found = async (search) => (await api('GET', `?search=${encodeURIComponent(search)}`, 1)).guilds.map((g) => g.name);

    it('двойник, отличающийся регистром, пробелами или похожей буквой, не создаётся', async () => {
      expect(await create('Третья смена', 'SM')).toBe('ok');
      for (const twin of ['ТРЕТЬЯ СМЕНА', 'третья  смена', 'Tpeтья смeна', 'Третья-смена']) {
        expect([twin, await create(twin, 'SM2')]).toEqual([twin, 'GUILD_NAME_OR_TAG_EXISTS']);
      }
      expect(await create('Четвёртая смена', 'SM4')).toBe('ok');
    });

    it('поиск не смотрит на регистр; одни знаки не находят всех подряд', async () => {
      await create('Северный узел', 'SEV');
      await create('Проба пера', 'PRB');
      expect(await found('север')).toEqual(['Северный узел']);
      expect(await found('СЕВЕРНЫЙ У')).toEqual(['Северный узел']);
      expect(await found('prb')).toEqual(['Проба пера']);
      expect(await found('-')).toEqual([]);
      expect(await found('%')).toEqual([]);
    });

    it('двойники, созданные раньше, остаются: оба находятся, третьего не создать', async () => {
      const [a, b] = [await player(), await player()];
      await pool.query("INSERT INTO guilds (name, tag, leader_id, created_at) VALUES ('ТРЕТЬЯ СМЕНА', 'SM2', $1, NOW()), ('Третья смена', 'SM', $2, NOW() - INTERVAL '1 day')", [a, b]);
      expect(await fillGuildNameKeys(pool)).toBe(2);
      expect(await fillGuildNameKeys(pool)).toBe(0);
      expect((await found('третья')).sort()).toEqual(['ТРЕТЬЯ СМЕНА', 'Третья смена']);
      expect(await create('третья смена', 'SM3')).toBe('GUILD_NAME_OR_TAG_EXISTS');
    });
  });

  /*
   * Гильдия персонажей (docs/CHARACTERS_PLAN.md, этап 4). Счета и состав заводим прямо в базе: здесь
   * проверяется, что персонажи ничего не дают гильдии, а не то, как их туда приводит Старшая.
   */
  describe('гильдия персонажей', () => {
    const TRADERS = ['supplier', 'smelter', 'lender'];
    const tx = async (action) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await action(client);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    };
    const character = async (id) => {
      const { rows } = await pool.query(
        'INSERT INTO users (email, service_account, ai_character) VALUES ($1, TRUE, $2) RETURNING id', [`${ROSTER[id].name}@character.invalid`, id]);
      await pool.query('INSERT INTO ai_characters (id, name, enabled, player_id) VALUES ($1, $1, TRUE, $2)', [id, rows[0].id]);
      return rows[0].id;
    };
    const enlist = (db, id, playerId, role = 'member') =>
      db.query('INSERT INTO guild_members (guild_id, player_id, role) VALUES ($1, $2, $3)', [id, playerId, role]);
    /** Гильдия Старшей: персонажи `crew` в составе, `living` живых вступили обычной кнопкой. */
    const shift = async ({ crew = TRADERS, living = 0, seats = 10, treasury = 0 } = {}) => {
      const foreman = await character('foreman');
      const { rows } = await pool.query(
        `INSERT INTO guilds (name, tag, leader_id, max_members, treasury, treasury_total)
         VALUES ('Третья смена', 'SM', $1, $2, $3, 0) RETURNING id`, [foreman, seats, treasury]);
      const { id } = rows[0];
      await enlist(pool, id, foreman, 'leader');
      const traders = [];
      for (const name of crew) traders.push(await character(name));
      for (const trader of traders) await enlist(pool, id, trader);
      const people = [];
      for (let i = 0; i < living; i += 1) people.push(await player(1000));
      for (const person of people) expect((await api('POST', `/${id}/join`, person)).ok).toBe(true);
      return { id, foreman, traders, people };
    };
    const switchForeman = (enabled) => pool.query("UPDATE ai_characters SET enabled = $1 WHERE id = 'foreman'", [enabled]);
    const listed = async (query = '') => (await api('GET', query, 0)).guilds.map((g) => g.id);
    const livingIn = async (id) => (await pool.query(
      'SELECT 1 FROM guild_members m JOIN users u ON u.id = m.player_id WHERE m.guild_id = $1 AND u.ai_character IS NULL', [id])).rowCount;

    it('мест персонажи не занимают, и все три ответа показывают это одинаково', async () => {
      const { id, people } = await shift({ seats: 3, living: 2 });
      const seen = async () => {
        const answers = [(await api('GET', '', 0)).guilds.find((g) => g.id === id), (await api('GET', '/my', people[0])).guild, (await api('GET', `/${id}`, 0)).guild];
        return answers.map((g) => [g.memberCount, g.maxMembers]);
      };
      // Старшая, трое торговцев и двое живых; свободно одно место.
      expect(await seen()).toEqual([[6, 7], [6, 7], [6, 7]]);
      expect((await api('POST', `/${id}/join`, await player())).ok).toBe(true);
      expect(await seen()).toEqual([[7, 7], [7, 7], [7, 7]]);
      expect((await api('POST', `/${id}/join`, await player())).error).toBe('GUILD_FULL');
    });

    it('последнее место: вступают разом, пока Старшая приводит персонажей, — входит ровно один живой', async () => {
      for (let round = 0; round < 5; round += 1) {
        await pool.query('TRUNCATE users, guilds CASCADE');
        const { id } = await shift({ crew: [], seats: 4, living: 3 });
        const traders = await Promise.all(TRADERS.map(character));
        const joiners = await Promise.all(Array.from({ length: 6 }, () => player()));
        const step = tx(async (client) => {
          await lockGuild(client, id);
          for (const trader of traders) await enlist(client, id, trader);
        });
        const results = await Promise.all(joiners.map((j) => api('POST', `/${id}/join`, j)));
        await step;
        expect(results.map((r) => r.error ?? 'ok').sort()).toEqual([...Array(5).fill('GUILD_FULL'), 'ok']);
        expect([await livingIn(id), (await members(id)).length]).toEqual([4, 8]);
      }
    });

    it('в списке выше та, где больше живых, а не участников', async () => {
      const own = await guild(await player());
      await api('POST', `/${own}/join`, await player());
      const { id } = await shift({ living: 1 });
      expect(await listed()).toEqual([own, id]);
      for (let i = 0; i < 2; i += 1) await api('POST', `/${id}/join`, await player());
      expect(await listed()).toEqual([id, own]);
    });

    it('сила усиления — от живых, даже если счёт персонажа отмечен как заходивший', async () => {
      const { id, foreman, people } = await shift({ living: 2, treasury: 100_000 });
      await pool.query('UPDATE users SET last_seen_at = NOW()');
      const { boosts } = (await api('GET', '/my', people[0])).guild;
      expect([boosts.activeMembers, boosts.offers[0]]).toEqual([2, { kind: 'production', price: '100000', strength: 4 }]);
      const bought = await tx(async (client) => buyGuildBoost(client, {
        guild: await lockGuild(client, id), playerId: foreman, playerName: 'Старшая смены', kind: 'production', expectedPrice: 100_000,
      }));
      expect(bought).toMatchObject({ ok: true, strength: 4 });
    });

    it('казна, собранная персонажами, живому взносу опыта не прибавляет', async () => {
      const { id, people } = await shift({ living: 1, treasury: 5_000_000 });
      expect((await api('POST', `/${id}/treasury/deposit`, people[0], { amount: '1000' })).ok).toBe(true);
      // Ровно столько же, сколько тысяча в пустой казне обычной гильдии.
      expect((await pool.query('SELECT experience::int AS xp FROM guilds WHERE id = $1', [id])).rows[0].xp).toBe(6);
    });

    it('наследует живой: офицер, иначе больший вклад; персонаж — никогда', async () => {
      const { id, foreman, traders, people } = await shift({ living: 3 });
      await pool.query("UPDATE guild_members SET role = 'officer', contribution = 1000000 WHERE player_id = ANY($1)", [traders]);
      await pool.query('UPDATE guild_members SET contribution = 500 WHERE player_id = $1', [people[1]]);
      expect(await tx((client) => replaceLeader(client, id, foreman))).toBe(people[1]);
      await pool.query("UPDATE guild_members SET role = 'officer' WHERE player_id = $1", [people[2]]);
      expect(await tx((client) => replaceLeader(client, id, people[1]))).toBe(people[2]);
      expect((await pool.query('SELECT leader_id FROM guilds WHERE id = $1', [id])).rows[0].leader_id).toBe(people[2]);
    });

    it('остались одни персонажи — гильдия закрывается вместе с составом', async () => {
      const { id, foreman, people } = await shift({ living: 1 });
      expect((await api('POST', `/${id}/leave`, people[0])).ok).toBe(true);
      expect(await tx((client) => replaceLeader(client, id, foreman))).toBeNull();
      expect((await pool.query('SELECT 1 FROM guilds WHERE id = $1', [id])).rowCount).toBe(0);
      expect((await pool.query('SELECT 1 FROM guild_members')).rowCount).toBe(0);
    });

    it('пауза: не видна, не принимает людей и взносы; состав, чат и купленное остаются', async () => {
      const own = await guild(await player());
      const { id, foreman, people } = await shift({ living: 2, treasury: 100_000 });
      await tx(async (client) => buyGuildBoost(client, {
        guild: await lockGuild(client, id), playerId: foreman, playerName: 'Старшая смены', kind: 'fee', expectedPrice: 50_000,
      }));
      await switchForeman(false);

      expect(await api('GET', '', 0)).toMatchObject({ total: 1, guilds: [{ id: own }] });
      expect(await api('GET', '?search=SM', 0)).toMatchObject({ total: 0, guilds: [] });
      const refusal = { status: 403, error: 'GUILD_PAUSED', message: 'Гильдия сейчас не принимает новых участников и взносы.' };
      expect(await api('POST', `/${id}/join`, await player())).toMatchObject(refusal);
      expect(await api('POST', `/${id}/treasury/deposit`, people[0], { amount: '100' })).toMatchObject(refusal);
      expect([await vault(people[0]), await livingIn(id)]).toEqual([1000, 2]);

      const mine = (await api('GET', '/my', people[0])).guild;
      expect([mine.id, mine.treasury, mine.boosts.active]).toEqual([id, '50000', [expect.objectContaining({ kind: 'fee', forMe: true })]]);
      expect((await api('POST', `/${id}/chat`, people[0], { message: 'Есть кто?' })).ok).toBe(true);
      expect((await api('GET', `/${id}/chat`, people[1])).messages.map((m) => m.message)).toEqual(['Есть кто?']);
      expect((await api('POST', `/${id}/leave`, people[1])).ok).toBe(true);

      await switchForeman(true);
      expect((await listed()).sort()).toEqual([own, id].sort());
      expect((await api('POST', `/${id}/join`, people[1])).ok).toBe(true);
      expect((await api('POST', `/${id}/treasury/deposit`, people[0], { amount: '100' })).ok).toBe(true);
    });

    it('игрок в ней — рядовой: ни состава, ни ролей, ни казны, ни роспуска', async () => {
      const { id, foreman, traders, people } = await shift({ living: 2, treasury: 1_000_000 });
      const before = await members(id);
      for (const target of [foreman, traders[0], people[0], people[1]]) {
        for (const action of ['promote', 'demote', 'kick']) {
          expect([action, (await api('POST', `/${id}/${action}`, people[0], { targetPlayerId: target })).status]).toEqual([action, 403]);
        }
      }
      expect((await api('POST', `/${id}/boosts`, people[0], { kind: 'fee', expectedPrice: 50_000 })).error).toBe('TREASURY_FORBIDDEN');
      expect((await api('DELETE', `/${id}`, people[0])).status).toBe(403);
      expect(await members(id)).toEqual(before);
    });

    it('ответы не выдают персонажа: поля те же, что у живых, служебного нет', async () => {
      const own = await guild(await player());
      const { id, foreman, people } = await shift({ living: 1 });
      await api('POST', `/${id}/chat`, people[0], { message: 'Привет' });
      await postGuildMessage(pool, { guildId: id, playerId: foreman, playerName: 'Старшая смены', message: 'Привет', chapter: null });
      const [list, one, ownOne, mine, chat] = [
        await api('GET', '', 0), await api('GET', `/${id}`, 0), await api('GET', `/${own}`, 0), await api('GET', '/my', people[0]), await api('GET', `/${id}/chat`, people[0]),
      ];
      expect(JSON.stringify([list, one, mine, chat])).not.toMatch(/ai_character|service_account|character\.invalid|"characters"|foreman|секрет/);
      const shapes = (rows) => new Set(rows.map((row) => Object.keys(row).join()));
      expect(one.guild.members).toHaveLength(5);
      for (const rows of [list.guilds, [one.guild, ownOne.guild], one.guild.members, chat.messages]) expect(shapes(rows).size).toBe(1);
    });
  });

  describe('управление', () => {
    it('роспуск: только лидер, у всех гильдии больше нет', async () => {
      const [leader, member] = [await player(), await player()];
      const id = await guild(leader);
      await api('POST', `/${id}/join`, member);
      expect((await api('DELETE', `/${id}`, member)).status).toBe(403);
      expect(await members(id)).toHaveLength(2);
      expect((await api('DELETE', `/${id}`, leader)).ok).toBe(true);
      expect((await api('GET', '/my', member)).guild ?? null).toBeNull();
      const traders = await pool.query('SELECT COUNT(*)::int AS n FROM traders WHERE guild_id IS NOT NULL');
      expect(traders.rows[0].n).toBe(0);
    });

    it('двойное «Сделать офицером» не отдаёт гильдию', async () => {
      const [leader, member] = [await player(), await player()];
      const id = await guild(leader);
      await api('POST', `/${id}/join`, member);
      const body = { targetPlayerId: String(member), expectedRole: 'member' };
      const results = await Promise.all([api('POST', `/${id}/promote`, leader, body), api('POST', `/${id}/promote`, leader, body)]);
      expect(results.map((r) => r.error ?? r.newRole).sort()).toEqual(['ROLE_CHANGED', 'officer']);
      expect((await members(id)).find((m) => m.player_id === leader).role).toBe('leader');
    });

    it('передача лидерства меняет и роли, и лидера гильдии', async () => {
      const [leader, member] = [await player(), await player()];
      const id = await guild(leader);
      await api('POST', `/${id}/join`, member);
      await api('POST', `/${id}/promote`, leader, { targetPlayerId: member, expectedRole: 'member' });
      await api('POST', `/${id}/promote`, leader, { targetPlayerId: member, expectedRole: 'officer' });
      expect(await members(id)).toEqual([{ player_id: leader, role: 'officer' }, { player_id: member, role: 'leader' }]);
      expect((await pool.query('SELECT leader_id FROM guilds WHERE id = $1', [id])).rows[0].leader_id).toBe(member);
    });
  });

  describe('ввод и приватность', () => {
    it('имя из пробелов, не тот тип и чужой id — отказ, а не 500', async () => {
      const user = await player();
      const bad = [
        ['POST', '', { name: '     ', tag: 'AAA' }], ['POST', '', { name: 12345, tag: 'AAA' }],
        ['POST', '', { name: 'Имя', tag: ['A'] }], ['POST', '', {}],
        ['GET', '/не-uuid'], ['POST', '/не-uuid/join', {}],
      ];
      for (const [method, path, body] of bad) {
        const result = await api(method, encodeURI(path), user, body);
        expect([path, body, result.status < 500, result.ok]).toEqual([path, body, true, false]);
      }
      const id = await guild(user);
      for (const message of [42, '   ', null, ['а']]) {
        expect((await api('POST', `/${id}/chat`, user, { message })).status).toBe(400);
      }
      expect((await api('POST', `/${id}/kick`, user, { targetPlayerId: 'x' })).status).toBe(400);
    });

    it('почта участников не видна ни в составе, ни в списке, ни в чате', async () => {
      const user = await player();
      const id = await guild(user);
      await api('POST', `/${id}/chat`, user, { message: 'привет' });
      const answers = [await api('GET', `/${id}`, 0), await api('GET', '', 0), await api('GET', `/${id}/chat`, user)];
      expect(answers.every((a) => a.ok)).toBe(true);
      expect(JSON.stringify(answers)).not.toContain('секрет');
    });
  });

  it('дубли членства убираются до индекса, старт на грязной базе не срывается', async () => {
    const [a, b, double] = [await player(), await player(), await player()];
    const [first, second] = [await guild(a), await guild(b)];
    await pool.query('DROP INDEX uq_guild_members_player');
    // Рядовой в первой, офицер во второй: остаётся там, где роль выше.
    await pool.query(
      `INSERT INTO guild_members (guild_id, player_id, role, contribution) VALUES ($1, $3, 'member', 900), ($2, $3, 'officer', 0)`,
      [first, second, double]
    );
    // Лидер первой гильдии числится и во второй — руководить обязан по-прежнему своей.
    await pool.query(`INSERT INTO guild_members (guild_id, player_id, role) VALUES ($1, $2, 'member')`, [second, a]);

    expect(await initGuildTables(pool)).toMatchObject({ ok: true, removed: 2 });
    expect(await members(first)).toEqual([{ player_id: a, role: 'leader' }]);
    expect(await members(second)).toEqual([{ player_id: b, role: 'leader' }, { player_id: double, role: 'officer' }]);
    await expect(
      pool.query(`INSERT INTO guild_members (guild_id, player_id, role) VALUES ($1, $2, 'member')`, [first, double])
    ).rejects.toMatchObject({ code: '23505' });
    expect(await initGuildTables(pool)).toMatchObject({ ok: true, removed: 0 });
  });
});
