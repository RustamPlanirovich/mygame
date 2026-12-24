/**
 * Станции персонажей на настоящей PostgreSQL (docs/CHARACTERS_PLAN.md, этап 3): счета, биржа, займы, чат.
 * Провайдер поддельный. Запускается только с TEST_GUILD_DATABASE_URL, в отдельной схеме.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import { encryptKey, initAiConnectionTable } from '../ai-connection.js';
import { initChatTables } from '../chat.js';
import { createContactCharacter, initCharacterTables } from '../contact-character.js';
import { initContactTables } from '../contact.js';
import { setServerTuning } from '../game-params.js';
import { initGuildTables } from '../guilds.js';
import { initMarketTables, placeMarketOrder } from '../market.js';
import { acquireMarketLock, beginTx, dbUnits, lockVaultRows, vaultCredit, VAULT_CREDITS } from '../market-vault.js';
import { initP2PLendingTables } from '../p2p-lending.js';
import { borrowLoan, createLoanOffer, fundLoanRequest, maintainLoans, p2pTransaction, payLoan } from '../p2p-service.js';
import { closePlayerExchange } from '../player-exchange-cleanup.js';
import { realtimeHub } from '../realtime.js';
import { CHAT_HANDOFF_TEXT, createCharacterChat } from './chat.js';
import { limitPrice } from './economy.js';
import { createStations, runCharacters } from './index.js';
import { CAPITAL, ROSTER } from './roster.js';

// Состояние гильдии словами пишет часть A этапа 4 (guild.js). Пока её нет, слова — отсюда; появится — блок не нужен.
vi.mock('./index.js', async (load) => {
  const real = await load();
  try {
    real.stationFacts('foreman', { guild: null });
    return real;
  } catch {
    const lack = ({ next, treasury }) => (next.price - treasury).toLocaleString('ru');
    return { ...real, stationFacts: (id, state) => (id !== 'foreman' ? real.stationFacts(id, state)
      : state?.guild ? `Ты ведёшь гильдию «${state.guild.name}». Не хватает ${lack(state.guild)} ₡.` : '') };
  }
});

const url = process.env.TEST_GUILD_DATABASE_URL;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe.skipIf(!url)('Станции персонажей — PostgreSQL', () => {
  let admin, pool, stations, character, chat, now, ann, bob, provider, asked, casts;
  const schema = `stations_test_${process.pid}_${Date.now()}`;
  const TRADERS = ['supplier', 'smelter'];

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 8 });
    await pool.query("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'player')");
    for (const init of [initMarketTables, initGuildTables, initP2PLendingTables, initChatTables, initContactTables, initAiConnectionTable, initCharacterTables]) await init(pool);
    await pool.query('CREATE TABLE market_sim_resource_quotes (resource TEXT PRIMARY KEY, price NUMERIC)');
    stations = createStations(pool);
    const fetchImpl = async (_url, { body }) => {
      asked.push(JSON.parse(body).messages);
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(await provider()) } }], usage: { total_tokens: 100 } }));
    };
    character = createContactCharacter(pool, { fetchImpl, retryMs: 1 });
    chat = createCharacterChat(pool, stations, character);
  }, 30000);

  afterAll(async () => {
    setServerTuning(null);
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    setServerTuning(null);
    await pool.query('TRUNCATE users, market_vault_ledger, market_sim_resource_quotes, ai_usage, ai_connection, ai_characters RESTART IDENTITY CASCADE');
    await initCharacterTables(pool);
    await pool.query("INSERT INTO ai_connection (id, base_url, model, api_key) VALUES (1, 'https://ai.test.invalid/v1', 'm', $1)", [encryptKey('k')]);
    now = Date.now();
    [ann, bob] = [await user('ann'), await user('bob')];
    [asked, casts] = [[], []];
    provider = () => ({ action: 'answer', text: 'Заявка на бирже.' });
    vi.spyOn(realtimeHub, 'broadcast').mockImplementation((event, payload) => { casts.push([event, payload]); });
    vi.spyOn(realtimeHub, 'connectionCount', 'get').mockReturnValue(1);
  });
  afterEach(() => vi.restoreAllMocks());

  const one = async (sql, args) => (await pool.query(sql, args)).rows[0];
  const user = async (name) => (await one('INSERT INTO users (email) VALUES ($1) RETURNING id', [`${name}@test.invalid`])).id;
  const enable = (...ids) => pool.query('UPDATE ai_characters SET enabled = TRUE WHERE id = ANY($1)', [ids]);
  const accountOf = async (id) => (await one('SELECT player_id FROM ai_characters WHERE id = $1', [id])).player_id;
  const stateOf = async (id) => (await one('SELECT state FROM ai_characters WHERE id = $1', [id])).state;
  const tx = async (action) => {
    const client = await beginTx(pool);
    try { await acquireMarketLock(client); const r = await action(client); await client.query('COMMIT'); return r; }
    catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  };
  const fund = (playerId, resource, amount) => tx(async (c) => {
    await lockVaultRows(c, [{ playerId, resource }]);
    await vaultCredit(c, playerId, resource, dbUnits(String(amount)), 'test_deposit');
  });
  const total = async (playerId, resource = VAULT_CREDITS, field = 'available + locked') =>
    Number((await one(`SELECT (${field})::float8 AS n FROM market_vault WHERE player_id = $1 AND resource = $2`, [playerId, resource]))?.n ?? 0);
  // Срок заявки считается от настоящего времени: игрок ставит её обычным путём.
  const order = (playerId, type, resource, quantity, price) => tx((c) => placeMarketOrder(c, {
    playerId, type, resource, quantity: String(quantity), pricePerUnit: String(price), organization: true, durationMs: 60 * DAY, now: Math.max(now, Date.now()) }));
  const open = async (id) => (await stations.overview(id, now)).orders;
  const assertLedger = async () => {
    const { rows } = await pool.query(`SELECT v.* FROM market_vault v
      LEFT JOIN (SELECT player_id, resource, SUM(delta) AS total FROM market_vault_ledger GROUP BY 1, 2) l USING (player_id, resource)
      WHERE v.available + v.locked <> COALESCE(l.total, 0) OR v.available < 0 OR v.locked < 0`);
    expect(rows).toEqual([]);
  };
  const said = async () => (await pool.query('SELECT player_name, message FROM global_chat ORDER BY id')).rows.map((r) => [r.player_name, r.message]);
  /** Игрок пишет в чат `ago` секунд назад. */
  const say = async (playerId, message, ago = 5) => (await one(
    `INSERT INTO global_chat (player_id, player_name, message, created_at)
     SELECT id, split_part(email, '@', 1), $2, $3 FROM users WHERE id = $1 RETURNING id`, [playerId, message, new Date(now - ago * 1000)])).id;

  describe('хозяйство', () => {
    it('счёт заводится один раз, даже если два шага пришли разом', async () => {
      await enable('smelter');
      expect((await Promise.all([stations.step('smelter', { now }), stations.step('smelter', { now })])).sort()).toEqual([false, true]);
      expect((await pool.query("SELECT 1 FROM market_vault_ledger WHERE reason = 'character_initial_capital' AND resource = $1", [VAULT_CREDITS])).rowCount).toBe(1);
      expect(await total(await accountOf('smelter'))).toBe(CAPITAL);
      expect(await one('SELECT email, password, service_account, ai_character FROM users WHERE ai_character IS NOT NULL'))
        .toEqual({ email: 'Литейщик@character.invalid', password: '', service_account: true, ai_character: 'smelter' });
      const [first] = await open('smelter');
      expect(casts.filter(([e]) => e === 'market.order.created')).toHaveLength(1);
      expect(casts[0][1]).toMatchObject({ playerName: 'Литейщик', type: first.type, resource: first.resource });
      expect(first.h).toBeGreaterThan(2.9);
      expect(first.h).toBeLessThan(8.1);
      await assertLedger();
    });

    it('выключенный не делает ничего, даже счёта', async () => {
      expect(await stations.step('smelter', { now })).toBe(false);
      expect(await stations.speak('smelter', 'Привет')).toBeNull();
      expect(await one('SELECT COUNT(*)::int AS n FROM users')).toEqual({ n: 2 });
    });

    it('игрок исполнил заявку: деньги и товар сошлись, опыта гильдии нет, оборот для VIP с пределом', async () => {
      await enable('supplier');
      await stations.step('supplier', { now });
      const [bid] = await open('supplier');
      await pool.query("INSERT INTO guilds (name, tag, leader_id) VALUES ('Гильдия', 'Г', $1)", [ann]);
      await pool.query("INSERT INTO traders (player_id, player_name, guild_id) SELECT $1, 'ann', id FROM guilds", [ann]);
      await fund(ann, bid.resource, 5000);
      const { executedTrades } = await order(ann, 'sell', bid.resource, bid.q, bid.p);
      expect(executedTrades).toHaveLength(1);
      expect(await total(ann)).toBeGreaterThan(bid.q * bid.p * 0.9);
      expect(await total(await accountOf('supplier'), bid.resource)).toBeGreaterThanOrEqual(300 + bid.q);
      const supplier = await stations.overview('supplier', now);
      expect(supplier.traded).toBe(Math.round(bid.q * bid.p));
      expect(Number((await one('SELECT experience FROM guilds')).experience)).toBe(0);
      // Засчитано через предел пары, как с обычным партнёром: сделки с гильдией торговцев строки здесь не оставляют.
      expect((await one('SELECT counted::float8 AS n FROM market_vip_pairs')).n).toBeCloseTo(bid.q * bid.p, 6);

      // Об исполненной без неё заявке станция узнаёт на следующем шаге и благодарит.
      now += 6 * MIN;
      await stations.step('supplier', { now });
      await stations.announce(now);
      expect((await said())[0][1]).toMatch(/[Сс]пасибо|благодарю/);
      await assertLedger();
    });

    it('чужую заявку берёт не сразу: сначала шанс у живых', async () => {
      await enable('supplier');
      await stations.step('supplier', { now });
      // Ресурс, на который у станции сейчас нет своей заявки: иначе сделка случилась бы сразу, и по делу.
      const [bid] = await open('supplier');
      const resource = Object.keys(ROSTER.supplier.trade.buys).find((r) => r !== bid.resource);
      await fund(ann, resource, 100);
      await order(ann, 'sell', resource, 100, 0.5);
      const waiting = async () => (await one("SELECT COUNT(*)::int AS n FROM market_orders WHERE player_id = $1 AND status IN ('open', 'partial')", [ann])).n;
      now = Date.now() + 1000;
      await pool.query("UPDATE ai_characters SET state = jsonb_set(state, '{lastAt}', '0')");
      await stations.step('supplier', { now });
      expect(await waiting()).toBe(1);
      now += 30 * MIN;
      await stations.step('supplier', { now });
      expect(await waiting()).toBe(0);
      await assertLedger();
    });

    it('предел оборота — ноль: заявок нет и дохода нет', async () => {
      await enable('supplier');
      await stations.step('supplier', { now });
      expect(await open('supplier')).toHaveLength(1);
      setServerTuning({ 'character.trade_daily': 0 });
      now += 3 * HOUR;
      await stations.step('supplier', { now });
      expect(await open('supplier')).toHaveLength(0);
      expect(await total(await accountOf('supplier'))).toBe(CAPITAL);
      await assertLedger();
    });

    it('пауза возвращает вложенное, включение не выдаёт капитал заново', async () => {
      await enable('smelter', 'lender');
      for (const id of ['smelter', 'lender']) await stations.step(id, { now });
      // Дождаться своей просьбы о займе: под неё заперт резерв.
      const reserved = async () => Number((await one('SELECT unallocated FROM p2p_guarantee_funds'))?.unallocated ?? 0);
      for (now += 25 * HOUR; await reserved() === 0; now += 6 * MIN) await stations.step('lender', { now });
      await stations.step('smelter', { now });
      expect(await open('smelter')).not.toHaveLength(0);
      for (const id of ['smelter', 'lender']) await stations.pause(id);
      expect(await one('SELECT SUM(locked)::float8 AS n FROM market_vault')).toEqual({ n: 0 });
      expect((await one("SELECT COUNT(*)::int AS n FROM p2p_loan_offers WHERE status = 'open'")).n).toBe(0);
      const before = await total(await accountOf('smelter'));
      now += 10 * MIN;
      await stations.step('smelter', { now });
      expect(await total(await accountOf('smelter'))).toBe(before);
      await assertLedger();
    });

    it('переименование меняет имя везде, где его видят игроки', async () => {
      await enable('smelter');
      await stations.step('smelter', { now });
      await pool.query("UPDATE ai_characters SET name = 'Кузнец' WHERE id = 'smelter'");
      await stations.rename(pool, 'smelter', 'Кузнец');
      expect(await one('SELECT u.email, t.player_name FROM users u JOIN traders t ON t.player_id = u.id WHERE u.ai_character IS NOT NULL'))
        .toEqual({ email: 'Кузнец@character.invalid', player_name: 'Кузнец' });
      await stations.speak('smelter', 'Проверка');
      expect(await said()).toEqual([['Кузнец', 'Проверка']]);
    });

    it('удаление: чужие деньги целы, счёт исчез, вернувшийся начинает заново', async () => {
      await enable('smelter', 'lender');
      for (const id of ['smelter', 'lender']) await stations.step(id, { now });
      await fund(ann, VAULT_CREDITS, 10_000);
      const offer = await one("SELECT id FROM p2p_loan_offers WHERE requires_collateral AND status = 'open'");
      await p2pTransaction(pool, (c) => borrowLoan(c, offer.id, ann, now));
      await order(ann, 'buy', 'steel', 50, 30);
      // Из общего списка игроков персонажа не удалить: хозяйство завело бы счёт снова.
      await expect(tx(async (c) => closePlayerExchange(c, await accountOf('lender')))).rejects.toMatchObject({ code: 'SERVICE_ACCOUNT' });

      expect(await stations.remove('lender')).toMatchObject({ name: 'Ростовщик', exchange: { closedLoans: 1 } });
      expect(await stations.remove('smelter')).toMatchObject({ name: 'Литейщик' });
      expect(await stations.remove('smelter')).toBeNull();
      expect(await one('SELECT COUNT(*)::int AS n FROM users')).toEqual({ n: 2 });
      // Залог вернулся, заём прощён; заперто только то, что игрок сам поставил в заявку.
      expect(await total(ann)).toBeGreaterThan(10_000);
      expect(await stations.step('lender', { now: now + DAY })).toBe(false);
      await initCharacterTables(pool);
      expect(await one("SELECT removed, enabled FROM ai_characters WHERE id = 'lender'")).toEqual({ removed: true, enabled: false });

      await pool.query("UPDATE ai_characters SET removed = FALSE, enabled = TRUE WHERE id = 'smelter'");
      await stations.step('smelter', { now: now + DAY });
      // Капитал выдан один раз, сверху — только то, что заплатила за сталь ждавшая заявка игрока.
      expect(await total(await accountOf('smelter'))).toBeLessThanOrEqual(CAPITAL + 50 * 30);
      await assertLedger();
    });
  });

  describe('займы', () => {
    it('без залога новой почте не даёт, с залогом даёт и получает обратно', async () => {
      await enable('lender');
      await stations.step('lender', { now });
      now += 9 * HOUR;
      await stations.step('lender', { now });
      const offers = (await pool.query("SELECT id, requires_collateral AS safe FROM p2p_loan_offers WHERE status = 'open' ORDER BY id")).rows;
      expect(offers.map((o) => o.safe).sort()).toEqual([false, true]);
      await fund(ann, VAULT_CREDITS, 5000);
      await expect(p2pTransaction(pool, (c) => borrowLoan(c, offers.find((o) => !o.safe).id, ann, now))).rejects.toThrow('рейтинг 530');
      await p2pTransaction(pool, (c) => borrowLoan(c, offers.find((o) => o.safe).id, ann, now));
      const loan = await one('SELECT id, remaining_balance::text AS left FROM p2p_loans');
      await p2pTransaction(pool, (c) => payLoan(c, loan.id, ann, loan.left));
      expect(await total(await accountOf('lender'))).toBeGreaterThan(CAPITAL);
      await assertLedger();
    });

    it('сам занимает только под резерв и возвращает в срок', async () => {
      await enable('lender');
      await stations.step('lender', { now });
      // Одно дело за шаг: сначала второе предложение, потом заём.
      for (now += 25 * HOUR; !(await stations.overview('lender', now)).loans[1]; now += 6 * MIN) await stations.step('lender', { now });
      await stations.step('lender', { now });
      const request = await one("SELECT id FROM p2p_loan_requests WHERE status = 'open'");
      expect(Number((await one('SELECT unallocated FROM p2p_guarantee_funds')).unallocated)).toBeGreaterThan(2000);
      await fund(ann, VAULT_CREDITS, 3000);
      await p2pTransaction(pool, (c) => fundLoanRequest(c, request.id, ann, now));
      expect(await total(ann)).toBe(1000);
      await pool.query("UPDATE p2p_loans SET due_date = NOW() - INTERVAL '1 minute'");
      await p2pTransaction(pool, (c) => maintainLoans(c, Date.now()));
      expect(await one('SELECT status, remaining_balance::float8 AS left FROM p2p_loans')).toEqual({ status: 'paid', left: 0 });
      expect(await total(ann)).toBeGreaterThan(3000);
      await assertLedger();
    });

    it('берёт подходящее предложение живого игрока вместо своей просьбы', async () => {
      await enable('lender');
      await stations.step('lender', { now });
      await fund(ann, VAULT_CREDITS, 3000);
      await p2pTransaction(pool, (c) => createLoanOffer(c, ann, { amount: '2000', interestRate: '0.1', termDays: 5 }, now));
      // Одно дело за шаг: сначала второе предложение, потом заём.
      for (now += 25 * HOUR; !(await stations.overview('lender', now)).loans[1]; now += 6 * MIN) await stations.step('lender', { now });
      await stations.step('lender', { now });
      expect(await one('SELECT lender_id, borrower_id FROM p2p_loans')).toEqual({ lender_id: ann, borrower_id: await accountOf('lender') });
      expect((await one('SELECT COUNT(*)::int AS n FROM p2p_loan_requests')).n).toBe(0);
      await assertLedger();
    });
  });

  describe('реплики о деле', () => {
    it('одна на всех раз в час, и только о живой заявке', async () => {
      await enable('smelter', 'supplier');
      for (const id of TRADERS) await stations.step(id, { now });
      const [bid] = await open('smelter');
      expect(await stations.announce(now)).not.toBeNull();
      expect(await stations.announce(now + 50 * MIN)).toBeNull();
      const [[name, text]] = await said();
      const station = name === 'Литейщик' ? bid : (await open('supplier'))[0];
      expect(text.replaceAll('\u00a0', '')).toContain(String(station.p).replace('.', ','));

      // Второй сказал бы о своей, но её уже нет.
      await pool.query("UPDATE market_orders SET status = 'cancelled'");
      expect(await stations.announce(now + 61 * MIN)).toBeNull();
      expect(await said()).toHaveLength(1);
    });

    it('в пустой игре — в шесть раз реже; ноль минут — молчат', async () => {
      await enable('smelter', 'supplier');
      for (const id of TRADERS) await stations.step(id, { now });
      setServerTuning({ 'character.chat_minutes': 0 });
      expect(await stations.announce(now)).toBeNull();
      setServerTuning(null);
      await pool.query('UPDATE market_orders SET expires_at = expires_at + INTERVAL \'1 day\'');
      expect(await stations.announce(now)).not.toBeNull();
      vi.spyOn(realtimeHub, 'connectionCount', 'get').mockReturnValue(0);
      expect(await stations.announce(now + 90 * MIN)).toBeNull();
      vi.spyOn(realtimeHub, 'connectionCount', 'get').mockReturnValue(1);
      expect(await stations.announce(now + 90 * MIN)).not.toBeNull();
    });

    it('сделка между своими: сказал один, через пару минут ответил второй — и всё', async () => {
      await enable('smelter', 'supplier');
      for (const id of TRADERS) await stations.step(id, { now });
      await pool.query("UPDATE market_orders SET status = 'cancelled'");
      const smelter = await accountOf('smelter');
      await order(smelter, 'sell', 'steel', 60, 17);
      await fund(await accountOf('supplier'), 'steel', 0.01);
      now += 10 * MIN;
      await stations.step('supplier', { now });
      expect((await one('SELECT COUNT(*)::int AS n FROM market_trades')).n).toBe(1);
      expect((await stations.overview('supplier', now)).traded).toBe(0);
      await stations.announce(now);
      expect((await said())[0]).toEqual(['Снабженец', expect.stringMatching(/^Литейщик, .*60/)]);
      await stations.announce(now + 30_000);
      expect(await said()).toHaveLength(1);
      for (let i = 4; i < 20; i++) await stations.announce(now + i * MIN);
      expect((await said()).map(([name]) => name)).toEqual(['Снабженец', 'Литейщик']);
      await assertLedger();
    });
  });

  describe('ответы в общем чате', () => {
    it('на обращение отвечает один раз, даже в два прохода, и имён провайдеру не отдаёт', async () => {
      await enable('smelter');
      await say(bob, 'я тут давно', 30 * 60);
      await say(bob, 'привет всем', 60);
      await say(ann, 'Литейщик, почём сталь?');
      // Соединения открыты заранее: иначе второй проход опоздал бы к чтению и повтора бы не вышло.
      const together = (action) => Promise.all(Array.from({ length: 5 }, action));
      await together(() => pool.query('SELECT pg_sleep(0.05)'));
      await together(() => chat.tick(now));
      await chat.tick(now + 60_000);
      expect((await said()).slice(3)).toEqual([['Литейщик', 'ann, заявка на бирже.']]);
      expect(asked).toHaveLength(1);
      expect(JSON.stringify(asked)).not.toMatch(/ann|bob/);
      expect(asked[0][1].content).toContain('Другой игрок: привет всем');
      // Спросили о стали — заявка на неё появилась сразу, и ответ опирается на неё.
      expect((await open('smelter')).some((o) => o.resource === 'steel')).toBe(true);
      expect(asked[0][1].content).toMatch(/Твоя заявка на бирже: продаёшь \d+ стали/);
      expect(await one('SELECT answers, handoffs FROM ai_usage')).toEqual({ answers: 1, handoffs: 0 });
    });

    it('знания — по главе автора: ветерану третьей главы о культуре отвечают, второй — рано', async () => {
      await enable('signalman');
      const seen = async (chapter) => {
        const id = await say(ann, 'Связист, как поднять счастье культурой?', 5);
        await pool.query('UPDATE global_chat SET chapter = $2 WHERE id = $1', [id, chapter]);
        await chat.tick(now);
        return asked.at(-1)[1].content;
      };
      expect(await seen(2)).not.toContain('### Культура и счастье');
      expect(await seen(3)).toContain('### Культура и счастье');
    });

    it('нейросеть молчит — о товаре отвечает сама заявка', async () => {
      await enable('smelter');
      provider = () => { throw new Error('сеть'); };
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      await say(ann, 'Литейщик, есть сталь?');
      await chat.tick(now);
      expect((await said()).at(-1)[1]).toMatch(/^Продаю \d+ стали по [\d,]+ ₡\. Заявка на бирже\.$/);
      // Нейросеть отвечает, но про заявку не знает — разработчика ради этого не зовём.
      provider = () => ({ action: 'handoff', reason: 'нет в знаниях' });
      await say(ann, 'Литейщик, так почём сталь?', 4);
      await chat.tick(now);
      expect((await said()).at(-1)[1]).toMatch(/^Продаю/);
      expect((await one('SELECT COUNT(*)::int AS n FROM contact_threads')).n).toBe(0);
      provider = () => { throw new Error('сеть'); };
      // О чём-то другом без нейросети — молчание, а не выдумка.
      await say(bob, 'Литейщик, как поднять счастье?', 4);
      await chat.tick(now);
      expect(await said()).toHaveLength(5);
    });

    it('объявление о его товаре без ответа не остаётся, а чужой разговор — остаётся', async () => {
      await enable('smelter');
      provider = () => ({ action: 'skip' });
      await say(ann, 'куплю 300 стали', 130);
      await say(ann, 'срочно', 125);
      await chat.tick(now);
      expect((await said()).at(-1)[1]).toMatch(/^Продаю \d+ стали/);
      await say(ann, 'Литейщик, сталь у тебя что надо', 4);
      await chat.tick(now);
      expect((await said()).at(-1)[0]).toBe('ann');
    });

    it('чего не знает — в «Связь» разработчику, и игроку об этом сказано', async () => {
      await enable('signalman');
      provider = () => ({ action: 'handoff', reason: 'нет в знаниях', draft: 'догадка' });
      await say(ann, 'Связист, а когда зимний турнир?');
      await chat.tick(now);
      expect((await said()).at(-1)).toEqual(['Связист', CHAT_HANDOFF_TEXT]);
      expect(await one('SELECT with_staff, handoff_reason, handoff_draft FROM contact_threads WHERE player_id = $1', [ann]))
        .toEqual({ with_staff: true, handoff_reason: 'нет в знаниях', handoff_draft: 'догадка' });
      expect((await one('SELECT author, message FROM contact_messages'))).toEqual({ author: 'player', message: 'Из общего чата: Связист, а когда зимний турнир?' });
    });

    it('лимит игрока общий со «Связью»: дальше только строка о заявке', async () => {
      setServerTuning({ 'character.player_daily': 1 });
      await enable('smelter');
      await say(ann, 'Литейщик, почём сталь?', 50);
      await chat.tick(now - 40_000);
      await say(ann, 'Литейщик, как поднять счастье?', 30);
      await chat.tick(now - 20_000);
      await say(ann, 'Литейщик, а сталь?', 5);
      await chat.tick(now);
      expect(asked).toHaveLength(1);
      expect((await said()).filter(([name]) => name === 'Литейщик')).toHaveLength(2);
    });

    it('живой ответил раньше — персонаж не лезет; новичка встречают один раз', async () => {
      await enable('signalman', 'smelter');
      await say(ann, 'как поднять счастье?', 200);
      await say(bob, 'парки построй', 100);
      await chat.tick(now);
      const texts = (await said()).slice(2);
      expect(texts).toEqual([['Литейщик', expect.stringMatching(/^bob, .*станция в сети/)]]);
      expect(asked).toHaveLength(0);
      // «Ага» в ответ на приветствие: решает нейросеть, и промолчать ей можно. Здороваться снова — нет.
      provider = () => ({ action: 'skip' });
      await say(bob, 'ага', 5);
      for (const later of [0, MIN, 5 * MIN]) await chat.tick(now + later);
      expect((await said()).slice(3)).toEqual([['bob', 'ага']]);
      expect(asked).toHaveLength(1);
    });

    it('о вступлении в гильдию говорит Старшая; просьба об усилении здесь ничего не покупает', async () => {
      await enable('signalman', 'foreman');
      const step = vi.fn();
      const room = createCharacterChat(pool, { ...stations, step }, character);
      await say(ann, 'возьмите к себе', 130);
      await room.tick(now);
      expect((await said()).at(-1)).toEqual(['Старшая смены', 'Заявка на бирже.']);
      expect(asked[0][0].content).toMatch(/ОБЩИЙ чат[^]*только в чате гильдии/);
      await say(ann, 'Старшая, включи архив');
      await room.tick(now);
      expect(asked).toHaveLength(2);
      expect(step).not.toHaveBeenCalled();
    });

    it('проход целиком: торговцы ходят, говорят и отвечают; сбой одного не мешает другим', async () => {
      await enable('smelter', 'supplier', 'signalman');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const step = stations.step;
      const broken = { ...stations, step: (id, o) => (id === 'smelter' ? Promise.reject(new Error('сбой')) : step(id, o)) };
      await say(ann, 'Связист, привет');
      await runCharacters(pool, broken, chat, now);
      expect(await accountOf('smelter')).toBeNull();
      expect((await said()).map(([name]) => name)).toEqual(['ann', 'Связист', 'Снабженец']);
    });
  });

  describe('чат своей гильдии', () => {
    let guildId, guild, step, room;
    /** Шаг и состояние Старшей подменены: здесь проверяется разговор, а казну — guild-integration.test.js. */
    beforeEach(async () => {
      const lead = await employ('foreman', 'Старшая смены');
      await employ('smelter', 'Литейщик');
      guildId = (await one("INSERT INTO guilds (name, tag, leader_id) VALUES ('Третья смена', 'SM', $1) RETURNING id", [lead])).id;
      for (const id of [lead, await accountOf('smelter'), ann, bob]) await join(id);
      guild = { id: guildId, name: 'Третья смена', tag: 'SM', level: 1, players: 2, active: 2, seats: 20, characters: 2, treasury: 62_000,
        next: { kind: 'research', price: 100_000 }, boosts: [] };
      step = vi.fn(async () => true);
      room = createCharacterChat(pool, {
        ...stations, step, overview: async (id) => (id === 'foreman' ? { credits: 0, stock: {}, orders: [], loans: [], traded: 0, guild } : stations.overview(id)),
      }, character);
    });
    /** Включённый персонаж со счётом. */
    const employ = async (id, name) => {
      const { id: playerId } = await one("INSERT INTO users (email, service_account, ai_character) VALUES ($1, TRUE, $2) RETURNING id", [`${name}@character.invalid`, id]);
      await pool.query('UPDATE ai_characters SET enabled = TRUE, player_id = $2 WHERE id = $1', [id, playerId]);
      return playerId;
    };
    const join = (playerId, to = guildId) => pool.query('INSERT INTO guild_members (guild_id, player_id) VALUES ($1, $2)', [to, playerId]);
    const tell = async (playerId, message, ago = 5, to = guildId) => (await one(
      `INSERT INTO guild_chat (guild_id, player_id, player_name, message, created_at)
       SELECT $4, id, split_part(email, '@', 1), $2, $3 FROM users WHERE id = $1 RETURNING id`, [playerId, message, new Date(now - ago * 1000), to])).id;
    const told = async () => (await pool.query('SELECT player_name, message FROM guild_chat ORDER BY id')).rows.map((r) => [r.player_name, r.message]);
    const buy = () => { guild = { ...guild, treasury: 0, next: { kind: 'fee', price: 75_000 }, boosts: [{ kind: 'research', strength: 6, endsAt: Date.now() + DAY }] }; };
    const plain = (text) => text.replaceAll('\u00a0', ' ');

    it('одинаковые номера в двух чатах не путаются', async () => {
      expect(await say(ann, 'Литейщик, привет')).toBe(await tell(bob, 'Старшая, привет'));
      provider = () => (asked.at(-1)[0].content.includes('ТВОЕЙ ГИЛЬДИИ') ? { action: 'handoff', reason: 'не знаю' } : { action: 'answer', text: 'И вам.' });
      await room.tick(now);
      expect(await said()).toEqual([['ann', 'Литейщик, привет'], ['Литейщик', 'И вам.']]);
      expect(await told()).toEqual([['bob', 'Старшая, привет'], ['Старшая смены', CHAT_HANDOFF_TEXT]]);
      expect((await pool.query('SELECT channel, message_id, player_id, character_id, reply_id, outcome FROM ai_chat_replies ORDER BY channel')).rows).toEqual([
        { channel: 'global', message_id: 1, player_id: ann, character_id: 'smelter', reply_id: 2, outcome: 'answer' },
        { channel: 'guild', message_id: 1, player_id: bob, character_id: 'foreman', reply_id: 2, outcome: 'handoff' }]);
      // Ответ № 2 в гильдии был Бобу, а в общем чате — Анне: продолжение разговора — у каждого своё.
      await tell(ann, 'ясно', 4);
      await room.tick(now);
      expect(asked).toHaveLength(2);
      await tell(bob, 'ясно', 4);
      await pool.query('DELETE FROM guild_chat WHERE player_id = $1', [ann]);
      await room.tick(now);
      expect(asked).toHaveLength(3);
    });

    it('дневной предел общий на оба чата, и ответы с одним номером считаются за два', async () => {
      setServerTuning({ 'character.player_daily': 2 });
      provider = () => ({ action: 'answer', text: 'И вам.' });
      await say(ann, 'Литейщик, привет');
      await tell(ann, 'Старшая, привет');
      await room.tick(now);
      expect((await pool.query('SELECT DISTINCT reply_id FROM ai_chat_replies')).rowCount).toBe(1);
      await tell(ann, 'Старшая, как поднять счастье?', 4);
      await room.tick(now);
      expect(asked).toHaveLength(2);
      expect(await told()).toHaveLength(3);
      // На просьбу отвечает казна: нейросеть для этого не нужна.
      await tell(ann, 'Старшая, включи архив', 3);
      await room.tick(now);
      expect(asked).toHaveLength(2);
      expect(plain((await told()).at(-1)[1])).toBe('Коплю на усиление «Общий архив»: в казне 62 000 ₡, не хватает 38 000 ₡.');
    });

    it('просьба: сначала шаг, потом свежая казна, потом ответ по ней', async () => {
      step.mockImplementation(async () => { buy(); return true; });
      provider = () => ({ action: 'answer', text: '«Общий архив» включён.' });
      await tell(ann, 'Старшая, включи архив');
      await room.tick(now);
      expect(step.mock.calls).toEqual([['foreman', { want: 'research' }]]);
      expect(asked[0][0].content).toContain('чат ТВОЕЙ ГИЛЬДИИ');
      expect(plain(asked[0][1].content)).toMatch(/ТВОЯ СТАНЦИЯ[^]*Третья смена[^]*75 000/);
      expect(await told()).toEqual([['ann', 'Старшая, включи архив'], ['Старшая смены', '«Общий архив» включён.']]);
      // Вопрос об усилении ничего не покупает.
      await tell(ann, 'Старшая, что даёт общая смена?', 4);
      await room.tick(now);
      expect(step).toHaveBeenCalledTimes(1);
    });

    it('шаг сам объявил об усилении — второй раз она не говорит, но разговор продолжает', async () => {
      step.mockImplementation(async (id) => { buy(); await stations.speak(id, 'Включила «Общий архив»: исследования быстрее.', { guildId }); return true; });
      await tell(ann, 'Старшая, включи архив');
      await room.tick(now);
      expect(await told()).toHaveLength(2);
      expect(asked).toHaveLength(0);
      expect(await one('SELECT reply_id, outcome FROM ai_chat_replies')).toEqual({ reply_id: 2, outcome: 'boost' });
      provider = () => ({ action: 'answer', text: 'Работаем дальше.' });
      await tell(ann, 'спасибо', 4);
      await room.tick(now);
      expect((await told()).at(-1)).toEqual(['Старшая смены', 'Работаем дальше.']);
    });

    it('нейросеть молчит, отмалчивается или врёт — отвечает казна, и разработчика не зовут', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      let ago = 9;
      for (const bad of [() => { throw new Error('сеть'); }, () => ({ action: 'skip' }), () => ({ action: 'handoff', reason: 'не знаю' }), () => ({ action: 'answer', text: 'Включила!' })]) {
        provider = bad;
        await tell(ann, 'Старшая, включи архив', ago -= 1);
        await room.tick(now);
        expect(plain((await told()).at(-1)[1])).toBe('Коплю на усиление «Общий архив»: в казне 62 000 ₡, не хватает 38 000 ₡.');
      }
      expect(await told()).toHaveLength(8);
      expect((await one('SELECT COUNT(*)::int AS n FROM contact_threads')).n).toBe(0);
    });

    it('вышедшего из гильдии не слушают, чужую гильдию не читают', async () => {
      await tell(ann, 'Старшая, включи архив');
      await pool.query('DELETE FROM guild_members WHERE player_id = $1', [ann]);
      const other = (await one("INSERT INTO guilds (name, tag, leader_id) VALUES ('Чужая', 'ЧУ', $1) RETURNING id", [ann])).id;
      await join(ann, other);
      await tell(ann, 'Старшая, включи архив', 5, other);
      await room.tick(now);
      expect(step).not.toHaveBeenCalled();
      expect(await told()).toHaveLength(2);
    });

    it('гильдии нет — её чат молчит; новичка здесь не приветствуют', async () => {
      await tell(bob, 'всем привет', 30);
      await room.tick(now);
      expect(await told()).toHaveLength(1);
      await pool.query("UPDATE ai_characters SET removed = TRUE, enabled = FALSE WHERE id = 'foreman'");
      await tell(ann, 'Литейщик, привет');
      await room.tick(now);
      expect(await told()).toHaveLength(2);
      expect(asked).toHaveLength(0);
    });

    it('чего не знает — в «Связь» с пометкой, откуда вопрос, а сказано об этом в чате гильдии', async () => {
      provider = () => ({ action: 'handoff', reason: 'нет в знаниях', draft: 'догадка' });
      await tell(ann, 'Старшая, когда зимний турнир?');
      await room.tick(now);
      expect((await told()).at(-1)).toEqual(['Старшая смены', CHAT_HANDOFF_TEXT]);
      expect(await said()).toEqual([]);
      expect(await one('SELECT message FROM contact_messages')).toEqual({ message: 'Из чата гильдии: Старшая, когда зимний турнир?' });
    });

    it('сбой на одном сообщении не оставляет без ответа остальных', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      step.mockRejectedValue(new Error('сбой'));
      await say(ann, 'Литейщик, почём сталь?');
      await tell(bob, 'Старшая, привет');
      await room.tick(now);
      expect(await said()).toHaveLength(1);
      expect(await told()).toHaveLength(2);
    });
  });

  it('30 дней на настоящей бирже: игроки выжимают всё, деньги не печатаются, цены в коридоре', async () => {
    await enable('supplier', 'smelter', 'lender');
    const start = Date.now() + HOUR;
    const goods = ['ore', 'ice', 'carbon'];
    for (const r of goods) await fund(ann, r, 1_000_000);
    await fund(bob, VAULT_CREDITS, 1_000_000);
    const prices = { buy: {}, sell: {} };
    for (now = start; now < start + 30 * DAY; now += 3 * HOUR) {
      const day = (now - start) / DAY;
      // Котировка уходит в разнос: в конце месяца втрое дороже начала.
      for (const [r, base] of Object.entries({ ore: 2, ice: 3, carbon: 4, steel: 15 })) {
        await pool.query('INSERT INTO market_sim_resource_quotes VALUES ($1, $2) ON CONFLICT (resource) DO UPDATE SET price = EXCLUDED.price', [r, base * (0.3 + day / 10)]);
      }
      for (const id of ['supplier', 'smelter', 'lender']) await stations.step(id, { now });
      const { rows } = await pool.query(
        `SELECT o.order_type AS type, o.resource, (o.quantity - o.quantity_filled)::float8 AS q, o.price_per_unit::float8 AS p, u.ai_character AS id FROM market_orders o JOIN users u ON u.id = o.player_id
          WHERE u.ai_character IS NOT NULL AND o.status IN ('open', 'partial')`);
      for (const o of rows) {
        (prices[o.type][o.resource] ??= []).push(o.p);
        await order(o.type === 'buy' ? ann : bob, o.type === 'buy' ? 'sell' : 'buy', o.resource, o.q, o.p);
      }
      // И держат свои заявки по лучшей цене, какую станция ещё примет.
      await pool.query("UPDATE market_orders SET created_at = NOW() - INTERVAL '1 day' WHERE status IN ('open', 'partial')");
      if ((await one("SELECT COUNT(*)::int AS n FROM market_orders WHERE player_id = $1 AND status IN ('open', 'partial')", [ann])).n < 3) {
        const { anchors } = await stateOf('supplier');
        for (const r of goods) await order(ann, 'sell', r, 400, limitPrice(ROSTER.supplier.trade, r, 0, anchors[r]).price.toFixed(2));
      }
      await pool.query('UPDATE market_trades SET executed_at = $1 WHERE executed_at < $2', [new Date(now), new Date(start)]);
    }
    await assertLedger();
    const earned = await total(ann);
    const perDay = (await pool.query(
      `SELECT u.ai_character AS id, date_trunc('day', executed_at - $1::timestamptz) AS d, SUM(total_amount)::float8 AS sum
         FROM market_trades t JOIN users u ON u.id IN (t.buyer_id, t.seller_id) AND u.ai_character IS NOT NULL
         JOIN users p ON p.id IN (t.buyer_id, t.seller_id) AND NOT p.service_account GROUP BY 1, 2`, [new Date(start)])).rows;
    expect(Math.max(...perDay.map((r) => r.sum))).toBeLessThanOrEqual(10_000 * 1.01);
    expect(earned).toBeGreaterThan(20_000);
    expect(earned).toBeLessThan(2 * (CAPITAL + 30 * 10_000));
    // Сколько бы ни прошло через станции, у них самих остаётся около капитала.
    for (const id of ['supplier', 'smelter', 'lender']) expect(await total(await accountOf(id)), id).toBeLessThan(CAPITAL * 2.5);
    for (const [r, base] of Object.entries({ ore: 2, ice: 3, carbon: 4, steel: 15 })) {
      for (const p of prices.buy[r] ?? []) { expect(p).toBeGreaterThan(base * 0.5); expect(p).toBeLessThan(base * 1.25); }
      for (const p of prices.sell[r] ?? []) { expect(p).toBeGreaterThan(base * 0.75); expect(p).toBeLessThan(base * 1.7); }
    }
    // И в книге — десятки строк, а не тысячи.
    const { n } = await one('SELECT COUNT(*)::int AS n FROM market_orders o JOIN users u ON u.id = o.player_id WHERE u.ai_character IS NOT NULL');
    expect(n / 30).toBeLessThan(80);
  }, 90_000);
});
