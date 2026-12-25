/**
 * «Имя в игре» на настоящем сервере и базе (bigplan 73). Главное здесь — последний набор: игрок с говорящей почтой
 * наследил везде, где игроки видят друг друга, а сосед спросил у сервера всё, что можно спросить, и слушал поток событий.
 * Ни в одном ответе и ни в одном событии нет ни почты, ни её начала.
 *
 * Список ручек берётся из исходников, а не из этого файла: новая ручка попадает под проверку сама, а ручка с
 * незнакомым параметром роняет тест, пока ей не дадут, что подставить.
 *
 * Нужна TEST_GUILD_DATABASE_URL; всё создаётся в своей схеме, она же в конце удаляется. Без переменной набор пропускается.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { settlePlayerNames } from './player-names.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
const DIR = path.dirname(fileURLToPath(import.meta.url));

/** Почта, по которой видно имя и фамилию: ради таких всё и сделано. Ищем любой её кусок. */
const EMAIL = 'ivan.petrov.1987@secret-mail.invalid';
const LEAK = /ivan|petrov|secret-mail/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(ready, timeoutMs = 10_000) {
  for (const until = Date.now() + timeoutMs; Date.now() < until; await sleep(50)) if (await ready()) return;
  throw new Error('не дождались');
}
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

/** Все GET-ручки сервера, кроме админских. */
function publicRoutes() {
  const files = readdirSync(DIR, { recursive: true }).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'));
  const routes = files.flatMap((f) => [...readFileSync(path.join(DIR, f), 'utf8').matchAll(/\bapp\.get\(\s*[`'"](\/api\/[^`'"]+)/g)].map((m) => m[1]));
  return [...new Set(routes.flatMap((r) => (r.includes('${side}') ? ['lender', 'borrower'].map((side) => r.replace('${side}', side)) : [r])))]
    .filter((r) => !r.startsWith('/api/admin') && r !== '/api/stream').sort();
}

describe.skipIf(!url)('Имена игроков — PostgreSQL', () => {
  const schema = `names_test_${process.pid}_${Date.now()}`;
  let db, server, base;
  let log = '';
  let exited = false;

  beforeAll(async () => {
    db = new pg.Pool({ connectionString: url, max: 3 });
    db.on('connect', (client) => client.query(`SET search_path TO ${schema}`));
    await db.query(`CREATE SCHEMA ${schema}`);
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    const databaseUrl = new URL(url);
    databaseUrl.searchParams.set('options', `-c search_path=${schema}`);
    server = spawn(process.execPath, [path.join(DIR, 'index.js')], {
      env: {
        ...process.env, DATABASE_URL: databaseUrl.href, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'development',
        DEEPSEEK_API_KEY: '', SMTP_URL: '', ADMIN_EMAILS: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout.on('data', (d) => (log += d));
    server.stderr.on('data', (d) => (log += d));
    server.on('exit', () => (exited = true));
    await waitFor(() => fetch(`${base}/api/health`).then((r) => r.ok, () => false), 60_000);
  }, 90_000);

  afterAll(async () => {
    if (server && !exited) {
      server.kill('SIGKILL');
      await waitFor(() => exited);
    }
    await db?.query(`DROP SCHEMA ${schema} CASCADE`);
    await db?.end();
  }, 30_000);

  /** Всё, что сервер ответил этому игроку, — строками как есть. */
  async function call(player, method, route, body) {
    const response = await fetch(base + route, {
      method,
      headers: {
        ...(player?.token && { Authorization: `Bearer ${player.token}` }),
        ...(player?.address && { 'X-Forwarded-For': player.address }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        'X-P2P-Version': '2', 'Idempotency-Key': randomUUID(),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    player?.seen?.push([`${method} ${route}`, text]);
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { /* картинка или страница — разбирать нечего */ }
    return { status: response.status, body: parsed, text };
  }

  let seq = 0;
  const register = (body) => call({ address: `10.30.0.${++seq}` }, 'POST', '/api/auth/register', { password: 'Abcdef12345!', ...body });
  /** Новый игрок. `gameName` не передан — форма из вкладки, открытой до выкатки. */
  async function newPlayer(email, gameName) {
    const reply = await register({ email, ...(gameName !== undefined && { gameName }) });
    expect(reply, reply.text).toMatchObject({ status: 200 });
    return { id: reply.body.user.id, token: reply.body.token, address: `10.30.0.${seq}`, email, seen: [] };
  }
  const nameOf = async (player) => (await call(player, 'GET', '/api/profile/name')).body;
  const rename = (player, name) => call(player, 'PUT', '/api/profile/name', { name });

  // ── Регистрация и смена ───────────────────────────────────────────────────

  it('без имени — «Игрок-…», и у каждого своё; предлагают выбрать только тому, кого форма не спрашивала', async () => {
    const [asked, old] = [await newPlayer('a1@names.invalid', ''), await newPlayer('a2@names.invalid')];
    const [first, second] = [await nameOf(asked), await nameOf(old)];
    expect(first).toMatchObject({ chosen: false, offer: false, nextChangeAt: null, renameDays: 7 });
    expect(second).toMatchObject({ chosen: false, offer: true });
    for (const { name } of [first, second]) expect(name).toMatch(/^Игрок-\d{4}$/);
    expect(first.name).not.toBe(second.name);
    // Вход и сессия знают то же: профиль берёт имя оттуда.
    expect((await call(old, 'GET', '/api/auth/session')).body.user).toMatchObject({ email: 'a2@names.invalid', gameName: { name: second.name, offer: true } });

    // «Оставить так» — больше не предлагаем, но выбрать по-прежнему можно.
    await call(old, 'POST', '/api/profile/name/later');
    expect(await nameOf(old)).toMatchObject({ name: second.name, offer: false, chosen: false });
    expect((await rename(old, 'Северянин')).status).toBe(200);
  });

  it('имя из регистрации сохраняется; негодное и занятое — отказ, и счёт не заводится', async () => {
    const vera = await newPlayer('vera@names.invalid', '  Вера   Лис ');
    expect(await nameOf(vera)).toMatchObject({ name: 'Вера Лис', chosen: true, offer: false });
    const refused = [['ivan@mail.ru', 400, 'NAME_IS_EMAIL'], ['Литейщик', 400, 'NAME_RESERVED'], ['Админ', 400, 'NAME_RESERVED'],
      ['Гильдия вольных торговцев 2', 400, 'NAME_TOO_LONG'], ['вера-лис', 409, 'NAME_TAKEN'], ['BEPA ЛИС', 409, 'NAME_TAKEN']];
    for (const [gameName, status, error] of refused) {
      expect(await register({ email: 'late@names.invalid', gameName }), gameName).toMatchObject({ status, body: { ok: false, error } });
    }
    expect((await db.query("SELECT 1 FROM users WHERE email = 'late@names.invalid'")).rowCount).toBe(0);
  });

  it('сменить имя можно раз в неделю; то же самое имя сменой не считается; две вкладки — одна смена', async () => {
    const oleg = await newPlayer('oleg@names.invalid', '');
    expect((await rename(oleg, 'Вера Лис')).body.error).toBe('NAME_TAKEN');
    expect((await rename(oleg, 'Снабженец')).body.error).toBe('NAME_RESERVED');
    // Обе вкладки уже проверили, что менять можно, и ждут одной строки: так второй запрос не опоздает к проверке.
    const row = await db.connect();
    await row.query('BEGIN');
    await row.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [oleg.id]);
    const tabs = Promise.all([rename(oleg, 'Олег Первый'), rename(oleg, 'Олег Второй')]);
    await waitFor(async () => (await db.query(
      "SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE 'UPDATE users SET game_name = $2%'")).rowCount === 2);
    await row.query('COMMIT');
    row.release();
    const both = await tabs;
    expect(both.map((r) => r.status).sort()).toEqual([200, 429]);
    const { name, nextChangeAt } = await nameOf(oleg);
    expect(nextChangeAt).toBeGreaterThan(Date.now() + 6.9 * 86_400_000);
    expect(await rename(oleg, 'Олег Третий')).toMatchObject({ status: 429, body: { error: 'NAME_TOO_SOON', nextChangeAt } });
    expect((await rename(oleg, name)).status).toBe(200);

    await db.query("UPDATE users SET game_name_set_at = NOW() - INTERVAL '8 days' WHERE id = $1", [oleg.id]);
    // Поправить только регистр — своё же имя, а не чужое занятое.
    expect((await rename(oleg, name.toUpperCase())).body).toMatchObject({ ok: true, name: name.toUpperCase() });
  });

  it('два игрока берут одно имя одновременно — достаётся одному', async () => {
    const pair = [await newPlayer('p1@names.invalid', ''), await newPlayer('p2@names.invalid', '')];
    const replies = await Promise.all(pair.map((p) => rename(p, 'Единственный')));
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await db.query("SELECT 1 FROM users WHERE game_name = 'Единственный'")).rowCount).toBe(1);
  });

  // ── Почта наружу не идёт ──────────────────────────────────────────────────

  describe('игрок с говорящей почтой и сосед, который спрашивает всё', () => {
    let ivan, neighbour, guildId, publicName;
    let events = '';
    const stream = new AbortController();
    const fund = (id) => db.query(
      `INSERT INTO market_vault (player_id, resource, available) VALUES ($1, '__credits__', 500000), ($1, 'ore', 5000), ($1, 'steel', 5000)
       ON CONFLICT (player_id, resource) DO UPDATE SET available = EXCLUDED.available`, [id]);
    /** Удачный ответ или понятная причина, почему след не остался: молчаливый отказ сделал бы проверку пустой. */
    const ok = async (...args) => {
      const reply = await call(...args);
      expect(reply.status, `${args[1]} ${args[2]}: ${reply.text}`).toBe(200);
      return reply.body;
    };

    beforeAll(async () => {
      ivan = await newPlayer(EMAIL);
      neighbour = await newPlayer('neighbour@names.invalid', 'Сосед');
      const { VAULT_CREDITS } = await import('./market-vault.js');
      expect(VAULT_CREDITS).toBe('__credits__');
      await fund(ivan.id);
      await fund(neighbour.id);

      /*
       * Как было до выкатки: имени нет, а в таблицах — почта целиком или её начало, и персонаж обращался по нему же.
       * Затем — то, что сделает первый старт новой версии.
       */
      guildId = (await ok(ivan, 'POST', '/api/guilds', { name: 'Старая гвардия', tag: 'OLD' })).guild.id;
      const { rows: [{ id: smelter }] } = await db.query(
        "INSERT INTO users (email, password, service_account, ai_character) VALUES ('Литейщик@character.invalid', '', TRUE, 'smelter') RETURNING id");
      await db.query('UPDATE users SET game_name = NULL, game_name_key = NULL WHERE id = $1', [ivan.id]);
      await db.query('UPDATE traders SET player_name = $2 WHERE player_id = $1', [ivan.id, EMAIL]);
      await db.query("INSERT INTO global_chat (player_id, player_name, message) VALUES ($1, 'ivan.petrov.1987', 'Кому руды?')", [ivan.id]);
      await db.query("INSERT INTO global_chat (player_id, player_name, message) VALUES ($1, 'Литейщик', 'ivan.petrov.1987, беру руду, 500 штук.')", [smelter]);
      await db.query('INSERT INTO guild_chat (guild_id, player_id, player_name, message) VALUES ($1, $2, $3, $4)', [guildId, ivan.id, EMAIL, 'Всем привет']);
      await db.query("INSERT INTO guild_chat (guild_id, player_id, player_name, message) VALUES ($1, $2, 'Старшая смены', 'Приняла в смену: ann и ivan.petrov.1987. Рада видеть.')", [guildId, smelter]);
      await db.query(
        `INSERT INTO guild_boosts (guild_id, kind, strength, price, bought_by, buyer_name, starts_at, ends_at)
         VALUES ($1, 'fee', 0.1, 1, $2, 'ivan.petrov.1987', NOW() - INTERVAL '2 days', NOW() - INTERVAL '1 day'),
                ($1, 'fee', 0.1, 1, NULL, 'ivan.petrov.1987', NOW() - INTERVAL '3 days', NOW() - INTERVAL '2 days')`, [guildId, ivan.id]);
      expect(await settlePlayerNames(db)).toBe(1);
      expect(await settlePlayerNames(db)).toBe(0);
      publicName = (await nameOf(ivan)).name;
      expect(publicName).toMatch(/^Игрок-\d+$/);

      // Сосед в той же гильдии и на связи до того, как Иван начнёт действовать: события должны дойти и до него.
      await ok(neighbour, 'POST', `/api/guilds/${guildId}/join`);
      const response = await fetch(`${base}/api/stream`, {
        headers: { Authorization: `Bearer ${neighbour.token}`, 'X-Forwarded-For': neighbour.address }, signal: stream.signal,
      });
      void (async () => {
        const decoder = new TextDecoder();
        for await (const chunk of response.body) events += decoder.decode(chunk, { stream: true });
      })().catch(() => undefined);
      await waitFor(() => events.length > 0);

      await ok(ivan, 'POST', '/api/chat/global', { message: 'Продаю руду', chapter: 3 });
      await ok(ivan, 'POST', `/api/guilds/${guildId}/treasury/deposit`, { amount: '200000' });
      const boosts = (await ok(ivan, 'GET', '/api/guilds/my')).guild.boosts;
      await ok(ivan, 'POST', `/api/guilds/${guildId}/boosts`, { kind: 'fee', expectedPrice: Number(boosts.offers.find((o) => o.kind === 'fee').price) });
      await sleep(1100); // Пауза антиспама общая на оба чата.
      await ok(ivan, 'POST', `/api/guilds/${guildId}/chat`, { message: 'Казна полна', chapter: 3 });
      await ok(ivan, 'POST', '/api/market/orders', { type: 'sell', resource: 'steel', quantity: '40', pricePerUnit: '12' });
      await db.query('UPDATE traders SET last_order_time = NULL');
      await ok(ivan, 'POST', '/api/market/orders', { type: 'sell', resource: 'steel', quantity: '15', pricePerUnit: '13' });
      await ok(ivan, 'POST', '/api/market/offers', { offerResource: 'ore', offerAmount: '10', wantCredits: '50', buyerId: String(neighbour.id) });
      await ok(ivan, 'POST', '/api/market/offers', { offerResource: 'ore', offerAmount: '20', wantCredits: '90' });
      await ok(neighbour, 'POST', '/api/market/offers', { offerResource: 'ore', offerAmount: '5', wantCredits: '30', buyerId: String(ivan.id) });
      await ok(ivan, 'POST', '/api/daily/score', { score: 42 });
      const lend = () => ok(ivan, 'POST', '/api/p2p/offers', { amount: '1000', interestRate: 0.1, termDays: 7 });
      const { offer } = await lend();
      await lend();
      await db.query('UPDATE p2p_loan_offers SET min_credit_score = 300');
      await ok(neighbour, 'POST', `/api/p2p/borrow/${offer.id}`, {});
      const { offer: toIvan } = await ok(neighbour, 'POST', '/api/p2p/offers', { amount: '1000', interestRate: 0.1, termDays: 7 });
      await db.query('UPDATE p2p_loan_offers SET min_credit_score = 300');
      await ok(ivan, 'POST', `/api/p2p/borrow/${toIvan.id}`, {});
      await db.query(
        `INSERT INTO p2p_loan_requests (borrower_id, amount, interest_rate, term_days, purpose, expires_at)
         VALUES ($1, 1000, 0.1, 7, 'На печь', NOW() + INTERVAL '1 day')`, [ivan.id]);
      await ok(neighbour, 'POST', '/api/market/orders', { type: 'buy', resource: 'steel', quantity: '10', pricePerUnit: '12' });
      await sleep(1100);
      await ok(ivan, 'POST', '/api/contact', { message: 'Вопрос разработчику' });
    }, 60_000);

    afterAll(() => stream.abort());

    it('ни одна ручка не отдаёт соседу почту — а имя отдают все, где оно нужно', async () => {
      const fill = { '/api/guilds/:id': guildId, '/api/traders/:id': ivan.id, '/api/slots/:id': 1, '/api/saves/:id': 1, '/api/save-summary/slots/:id': 1, '/api/save-summary/saves/:id': 1, ':resource': 'steel', ':stockId': 'X', ':opId': randomUUID(), ':name': 'x.png', '/api/tiles/presets/:id': 1 };
      const routes = publicRoutes();
      expect(routes.length).toBeGreaterThan(45);
      const byRoute = {};
      for (const route of routes) {
        let target = route;
        for (const [pattern, value] of Object.entries(fill)) target = target.replace(pattern, pattern.replace(/:\w+$/, String(value)));
        expect(target, 'чем заполнить параметр новой ручки?').not.toContain(':');
        const [mine, stranger] = [await call(neighbour, 'GET', target), await call(null, 'GET', target)];
        expect([mine.status, stranger.status], route).not.toContain(500);
        for (const { text } of [mine, stranger]) expect(text, route).not.toMatch(LEAK);
        byRoute[route] = mine.text;
      }
      // Проверка не должна быть зелёной оттого, что показывать было нечего.
      const named = Object.keys(byRoute).filter((r) => byRoute[r].includes(publicName));
      expect(named).toEqual([
        '/api/chat/global', '/api/daily', '/api/guilds', '/api/guilds/:id', '/api/guilds/:id/chat', '/api/guilds/my', '/api/market/offers',
        '/api/market/offers/mine', '/api/market/orders', '/api/notices', '/api/p2p/my/loans-as-borrower', '/api/p2p/my/loans-as-lender', '/api/p2p/offers', '/api/p2p/requests',
        '/api/traders/:id', '/api/traders/leaderboard',
      ]);
      // Ответы на его собственные действия: вступление, заём, сделка.
      expect(neighbour.seen.length).toBeGreaterThan(routes.length);
      for (const [what, text] of neighbour.seen) expect(text, what).not.toMatch(LEAK);
    }, 60_000);

    it('в потоке событий — тоже, хотя события о нём пришли', async () => {
      await waitFor(() => /event: market\.order\.created/.test(events) && /Казна полна/.test(events));
      expect(events).toContain('Продаю руду');
      expect(events.split(publicName).length - 1).toBeGreaterThanOrEqual(3);
      expect(events).not.toMatch(LEAK);
    });

    it('записанное до выкатки переписано: ни в строках, ни в репликах персонажей почты нет', async () => {
      const { rows } = await db.query(`
        SELECT player_name AS name, message FROM global_chat UNION ALL SELECT player_name, message FROM guild_chat
        UNION ALL SELECT player_name, '' FROM traders UNION ALL SELECT buyer_name, '' FROM guild_boosts`);
      for (const row of rows) expect(row.name).not.toMatch(LEAK);
      expect(rows.map((r) => r.message)).toEqual(expect.arrayContaining([
        `${publicName}, беру руду, 500 штук.`, `Приняла в смену: ann и ${publicName}. Рада видеть.`,
      ]));
      const log20 = (await call(neighbour, 'GET', '/api/guilds/my')).body.guild.boosts.log;
      expect(log20.map((b) => b.buyerName)).toEqual([publicName, 'Бывший участник', publicName]);
    });

    it('новое имя видно и под прежними сообщениями', async () => {
      expect((await rename(ivan, 'Полярник')).status).toBe(200);
      const { messages } = (await call(neighbour, 'GET', '/api/chat/global')).body;
      const his = messages.filter((m) => m.playerId === String(ivan.id));
      expect(his.map((m) => m.playerName)).toEqual(['Полярник', 'Полярник']);
      expect((await call(neighbour, 'GET', '/api/market/offers/mine')).body.outgoing[0].buyerName).toBe('Полярник');
    });

    it('персонал видит и имя, и почту и находит игрока по любому из них', async () => {
      const boss = await newPlayer('boss@names.invalid', 'Дежурный');
      expect((await call(boss, 'GET', '/api/admin/players?search=ivan')).status).toBe(403);
      await db.query("UPDATE users SET role = 'moderator' WHERE id = $1", [boss.id]);
      for (const search of ['ivan.petrov', 'Полярник']) {
        const { players } = (await call(boss, 'GET', `/api/admin/players?search=${encodeURIComponent(search)}`)).body;
        expect(players.map((p) => [p.name, p.email]), search).toEqual([['Полярник', EMAIL]]);
      }
      const { threads } = (await call(boss, 'GET', '/api/admin/contact')).body;
      expect(threads[0]).toMatchObject({ playerName: 'Полярник', email: EMAIL });
    });

    it('модератор сбрасывает имя: прежнего нет нигде, взять его не может никто, а игрок выбирает другое сразу', async () => {
      const boss = await newPlayer('mod@names.invalid', 'Смотритель');
      const reset = (player) => call(boss, 'POST', `/api/admin/players/${player.id}/reset-name`);
      expect((await reset(ivan)).status).toBe(403);
      await db.query("UPDATE users SET role = 'moderator' WHERE id = $1", [boss.id]);
      const { rows: [{ id: smelter }] } = await db.query("SELECT id FROM users WHERE ai_character = 'smelter'");
      await db.query("INSERT INTO global_chat (player_id, player_name, message) VALUES ($1, 'Литейщик', 'Полярник, беру руду, 5 штук.')", [smelter]);

      const reply = await reset(ivan);
      expect(reply, reply.text).toMatchObject({ status: 200, body: { before: 'Полярник' } });
      const { name } = reply.body;
      expect(name).toMatch(/^Игрок-\d+$/);
      expect(await nameOf(ivan)).toMatchObject({ name, chosen: false, offer: true, removed: true, nextChangeAt: null });
      // Сосед с открытым чатом узнаёт сразу, а в базе прежнее имя осталось только в журнале действий.
      await waitFor(() => events.includes('event: player.renamed') && events.includes(name));
      const { rows } = await db.query(`
        SELECT player_name || message AS text FROM global_chat UNION ALL SELECT player_name || message FROM guild_chat
        UNION ALL SELECT player_name FROM traders UNION ALL SELECT buyer_name FROM guild_boosts`);
      for (const { text } of rows) expect(text).not.toContain('Полярник');
      expect(rows.map((r) => r.text)).toContain(`Литейщик${name}, беру руду, 5 штук.`);
      const { auditLog } = (await call(boss, 'GET', `/api/admin/players/${ivan.id}`)).body;
      expect(auditLog[0]).toMatchObject({ action: 'player.name_reset', details: { before: 'Полярник', name } });

      // Второй раз сбрасывать нечего; персонажа и начальство модератор не трогает.
      expect(await reset(ivan)).toMatchObject({ status: 409, body: { error: 'NAME_NOT_CHOSEN' } });
      expect((await reset({ id: smelter })).status).toBe(409);
      await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [neighbour.id]);
      expect(await reset(neighbour)).toMatchObject({ status: 403, body: { error: 'CANNOT_TARGET_STAFF' } });
      await db.query("UPDATE users SET role = 'player' WHERE id = $1", [neighbour.id]);

      for (const same of ['Полярник', 'полярниk']) expect((await rename(ivan, same)).body.error, same).toBe('NAME_REFUSED');
      expect((await register({ email: 'late2@names.invalid', gameName: 'ПОЛЯРНИК' })).body.error).toBe('NAME_REFUSED');
      expect((await rename(ivan, 'Зимовщик')).body).toMatchObject({ ok: true, name: 'Зимовщик', chosen: true, offer: false, removed: false });
      // И после нового выбора прежнее остаётся закрытым.
      expect((await register({ email: 'late2@names.invalid', gameName: 'Полярник' })).body.error).toBe('NAME_REFUSED');
    });
  });

  it('сервер за всё время не пожаловался на ошибку в именах', () => {
    expect(log.split('\n').filter((line) => /\[names\] (GET|PUT|POST)|\[chat\].*failed|INTERNAL/.test(line))).toEqual([]);
  });
});
