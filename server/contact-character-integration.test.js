/**
 * Персонаж в «Связи» на настоящей PostgreSQL (docs/CHARACTERS_PLAN.md, этап 2). Провайдер поддельный.
 *
 * Главное здесь — чтобы вопрос не потерялся: сбой, лимит, перезапуск или ответ разработчика посреди
 * ответа персонажа обязаны оставить его в очереди. Запускается только с TEST_GUILD_DATABASE_URL.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import express from 'express';
import { createRoleGuard } from './admin.js';
import { createStations } from './characters/index.js';
import { initChatTables } from './chat.js';
import { initGuildTables } from './guilds.js';
import { initMarketTables } from './market.js';
import { initP2PLendingTables } from './p2p-lending.js';
import { encryptKey, initAiConnectionTable } from './ai-connection.js';
import { createContactRoutes, initContactTables } from './contact.js';
import {
  createCharacterRoutes, createContactCharacter, HANDOFF_TEXT, initCharacterTables, normalizeName, whoAnswers,
} from './contact-character.js';
import { setServerTuning } from './game-params.js';
import { realtimeHub } from './realtime.js';

const url = process.env.TEST_GUILD_DATABASE_URL;

describe('кому отвечать', () => {
  const free = { enabled: true, writing: false, waitingBefore: false, withStaff: false, lastAt: 0, now: 48 * 3_600_000, staffHours: 24 };
  it.each([
    ['свободный диалог берёт персонаж', {}, 'character'],
    ['выключен — человек', { enabled: false }, 'staff'],
    ['уже пишет — допишет сам', { writing: true, waitingBefore: true }, 'writing'],
    ['прошлый вопрос ждёт человека — и этот ему', { waitingBefore: true }, 'staff'],
    ['с человеком говорили час назад', { withStaff: true, lastAt: 47 * 3_600_000 }, 'staff'],
    ['с человеком говорили вчера', { withStaff: true, lastAt: 23 * 3_600_000 }, 'character'],
  ])('%s', (_name, over, who) => expect(whoAnswers({ ...free, ...over })).toBe(who));

  it('имя персонажа не выдаёт себя за команду игры', () => {
    expect(normalizeName('  Связист   Орбиты ')).toBe('Связист Орбиты');
    for (const bad of ['', 'Я', 'Разработчик', 'Модератор Аня', 'Support', 'а'.repeat(30), '<b>Имя</b>', 5]) expect(normalizeName(bad)).toBeNull();
  });
});

describe.skipIf(!url)('Персонаж в «Связи» — PostgreSQL', () => {
  let admin, pool, server, base, boss, helper, ann, sent, provider, asked, audited, running;
  const schema = `character_test_${process.pid}_${Date.now()}`;
  const answer = (text) => ({ action: 'answer', text });

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 6 });
    await pool.query("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'player')");
    await pool.query('CREATE TABLE market_sim_resource_quotes (resource TEXT PRIMARY KEY, price NUMERIC)');
    for (const init of [initMarketTables, initGuildTables, initP2PLendingTables, initChatTables, initContactTables, initAiConnectionTable, initCharacterTables]) await init(pool);
    const app = express();
    app.use(express.json());
    const auth = async (req, _res, next) => {
      req.userId = Number(req.get('Test-User'));
      req.userEmail = (await pool.query('SELECT email FROM users WHERE id = $1', [req.userId])).rows[0]?.email;
      next();
    };
    const fetchImpl = async (_url, { body }) => {
      asked.push(JSON.parse(body).messages);
      const reply = await provider(asked.length);
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }], usage: { total_tokens: 100 } }));
    };
    const character = createContactCharacter(pool, { fetchImpl, retryMs: 1 });
    // Ответ идёт в фоне: тесту нужно знать, когда он кончился.
    const { answer: work } = character;
    character.answer = (...args) => (running = work(...args));
    createContactRoutes(app, pool, auth, createRoleGuard(pool), character);
    createCharacterRoutes(app, pool, auth, { guard: createRoleGuard(pool), audit: async (_req, action) => { audited.push(action); }, character, stations: createStations(pool) });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
    vi.spyOn(realtimeHub, 'sendToUser').mockImplementation((userId, event, payload) => { sent.push({ userId, event, payload }); });
  }, 30000);

  afterAll(async () => {
    vi.restoreAllMocks();
    setServerTuning(null);
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    setServerTuning(null);
    await pool.query('TRUNCATE users, market_vault_ledger, ai_usage, ai_answers, ai_connection, ai_characters CASCADE');
    await initCharacterTables(pool);
    await pool.query("INSERT INTO ai_connection (id, base_url, model, api_key) VALUES (1, 'https://ai.test.invalid/v1', 'm', $1)", [encryptKey('k')]);
    await pool.query("UPDATE ai_characters SET enabled = TRUE WHERE id = 'signalman'");
    const id = async (email, role) => (await pool.query('INSERT INTO users (email, role, game_name) VALUES ($1, $2, $3) RETURNING id', [email, role, `Имя ${email[0]}`])).rows[0].id;
    boss = await id('boss@test.invalid', 'admin');
    helper = await id('helper@test.invalid', 'moderator');
    ann = await id('ann@test.invalid', 'player');
    [sent, asked, audited, running] = [[], [], [], Promise.resolve()];
    provider = () => answer('Нажмите на здание, затем «СНЕСТИ».');
  });

  const call = async (who, method, path, body) => {
    const response = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', 'Test-User': String(who) }, body: body && JSON.stringify(body),
    });
    return { status: response.status, ...(await response.json()) };
  };
  const ask = (message = 'как снести здание', context = { chapter: 1, step: 'mining' }) => call(ann, 'POST', '/api/contact', { message, context });
  const own = async () => (await call(ann, 'GET', '/api/contact'));
  const said = async () => (await own()).messages.map((m) => [m.author, m.message]);
  const thread = async () => (await call(boss, 'GET', '/api/admin/contact')).threads[0];
  /** Второй вопрос того же игрока: ограничитель частоты живёт в памяти и ждать его незачем. */
  let ahead = 0;
  const askAgain = async (message) => {
    ahead += 2_000;
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + ahead);
    try {
      const reply = await ask(message);
      expect(reply.status).toBe(200);
      return reply;
    } finally { vi.mocked(Date.now).mockRestore(); }
  };
  /** Провайдер, который ждёт, пока тест его не отпустит. */
  const holdProvider = () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    provider = () => gate;
    return release;
  };

  it('отвечает сам: персонал не отвлечён, очередь пуста, игроку видно имя', async () => {
    const release = holdProvider();
    expect(await ask()).toMatchObject({ status: 200, answering: true });
    expect(await own()).toMatchObject({ character: 'Связист', answering: true, waiting: false, withStaff: false });
    // Пока он пишет, в очереди никто не ждёт.
    expect(await thread()).toMatchObject({ waiting: 0 });
    release(answer('Нажмите на здание, затем «СНЕСТИ».'));
    await running;

    expect((await own()).messages.at(-1)).toMatchObject({ author: 'character', name: 'Связист', message: 'Нажмите на здание, затем «СНЕСТИ».' });
    expect(await own()).toMatchObject({ answering: false, waiting: false, withStaff: false });
    expect(await thread()).toMatchObject({ waiting: 0, withStaff: false, handoff: null });
    expect(sent.filter((s) => s.event === 'contact.message' && s.userId === ann).at(-1).payload).toMatchObject({ author: 'character', answering: false });
    // Персоналу — только тихое обновление списка.
    expect(sent.filter((s) => s.event === 'contact.staff').every((s) => s.payload.message === null)).toBe(true);
    // Ни почты, ни имени игрока провайдер не видит.
    expect(JSON.stringify(asked)).not.toMatch(/ann|Имя a/);
  });

  it('чего не знает — передаёт: вопрос в очереди с причиной и черновиком, персонал оповещён', async () => {
    provider = () => ({ action: 'handoff', reason: 'нет в знаниях', draft: 'возможно, так' });
    await ask();
    await running;
    expect(await said()).toEqual([['player', 'как снести здание'], ['character', HANDOFF_TEXT]]);
    expect(await thread()).toMatchObject({
      waiting: 1, withStaff: true, handoff: { reason: 'нет в знаниях', draft: 'возможно, так' }, last: { author: 'player', message: 'как снести здание' },
    });
    expect(sent.find((s) => s.event === 'contact.staff' && s.payload.message)).toMatchObject({ payload: { playerName: 'Имя a', message: { message: 'как снести здание' } } });
    // Игроку сказано, что вопрос у человека: раньше персонаж передавал его и под письмом не было ни слова.
    expect(sent.filter((s) => s.event === 'contact.message' && s.userId === ann).at(-1).payload).toMatchObject({ answering: false, waiting: true });
    expect(await own()).toMatchObject({ waiting: true, withStaff: true });

    // Дальше отвечает человек, и персонаж не вмешивается ни до ответа, ни после.
    asked = [];
    expect(await askAgain('ау')).toMatchObject({ answering: false });
    const last = (await own()).messages.at(-1).id;
    await call(boss, 'POST', `/api/admin/contact/${ann}`, { message: 'Вот так', seenId: last });
    expect(await thread()).toMatchObject({ waiting: 0, withStaff: true, handoff: null });
    await askAgain('а ещё?');
    expect(await thread()).toMatchObject({ waiting: 1 });
    expect(asked).toHaveLength(0);

    // «Вернуть Связисту» — и следующий вопрос снова его.
    await call(boss, 'POST', `/api/admin/contact/${ann}/handled`, { seenId: (await own()).messages.at(-1).id });
    provider = () => answer('Нажмите «СНЕСТИ».');
    expect(await askAgain('как разобрать шахту')).toMatchObject({ answering: true });
    await running;
    expect((await said()).at(-1)).toEqual(['character', 'Нажмите «СНЕСТИ».']);
  });

  it('провайдер упал: одна повторная попытка, потом вопрос у разработчика', async () => {
    provider = (n) => { if (n === 1) throw new Error('сеть'); return answer('Нажмите «СНЕСТИ».'); };
    await ask();
    await running;
    expect((await said()).at(-1)).toEqual(['character', 'Нажмите «СНЕСТИ».']);

    provider = () => { throw new Error('сеть'); };
    await askAgain('как улучшить здание');
    await running;
    expect(await thread()).toMatchObject({ waiting: 1, withStaff: true, handoff: { reason: expect.stringContaining('Нейросеть не ответила') } });
  });

  it('разработчик ответил раньше — ответ персонажа выбрасывается', async () => {
    const release = holdProvider();
    const { message } = await ask();
    await call(boss, 'POST', `/api/admin/contact/${ann}`, { message: 'Я сам', seenId: message.id });
    release(answer('Нажмите «СНЕСТИ».'));
    await running;
    expect(await said()).toEqual([['player', 'как снести здание'], ['staff', 'Я сам']]);
    expect(await thread()).toMatchObject({ withStaff: true, waiting: 0 });
  });

  it('дописанное, пока он отвечал, тоже получает ответ', async () => {
    const release = holdProvider();
    await ask();
    const first = running;
    expect(await askAgain('и вернут ли ресурсы?')).toMatchObject({ answering: true });
    expect(running).toBe(first); // Второй работник не запускается.
    provider = () => answer('Да, вернут 75% цены.');
    release(answer('Нажмите «СНЕСТИ».'));
    await running;
    expect((await said()).map(([author]) => author)).toEqual(['player', 'player', 'character', 'character']);
    expect(asked[1].at(-1).content).toContain('и вернут ли ресурсы?');
    expect(sent.filter((s) => s.event === 'contact.message' && s.payload.author === 'character').map((s) => s.payload.answering)).toEqual([true, false]);
    expect(await thread()).toMatchObject({ waiting: 0 });
  });

  it('вопрос, ждавший человека до включения персонажа, не закрывается его ответом', async () => {
    await pool.query('UPDATE ai_characters SET enabled = FALSE');
    expect(await ask('старый вопрос')).toMatchObject({ answering: false });
    expect(await own()).toMatchObject({ character: null });
    await pool.query('UPDATE ai_characters SET enabled = TRUE');
    expect(await askAgain('новый вопрос')).toMatchObject({ answering: false });
    expect(await thread()).toMatchObject({ waiting: 2 });
    expect(asked).toHaveLength(0);
  });

  it('выключили посреди ответа — молча отдаёт разработчику', async () => {
    const release = holdProvider();
    await ask();
    await pool.query('UPDATE ai_characters SET enabled = FALSE');
    release(answer('Нажмите «СНЕСТИ».'));
    await running;
    expect(await said()).toEqual([['player', 'как снести здание']]);
    expect(await thread()).toMatchObject({ waiting: 1, handoff: { draft: 'Нажмите «СНЕСТИ».' } });
  });

  it('перезапуск сервера посреди ответа оставляет вопрос в очереди', async () => {
    const release = holdProvider();
    await ask();
    await initCharacterTables(pool);
    expect(await thread()).toMatchObject({ waiting: 1, withStaff: true, handoff: { reason: expect.stringContaining('перезапустился') } });
    release(answer('опоздал'));
    await running;
    expect(await said()).toHaveLength(1);
  });

  it('истёкший срок без перезапуска — вопрос снова виден персоналу', async () => {
    const release = holdProvider();
    await ask();
    await pool.query("UPDATE contact_threads SET ai_until = NOW() - INTERVAL '1 second'");
    expect(await thread()).toMatchObject({ waiting: 1 });
    release(answer('Нажмите «СНЕСТИ».'));
    await running;
  });

  it('лимиты: суточные токены и ответы игроку; за ними модель не спрашивают', async () => {
    setServerTuning({ 'character.player_daily': 1 });
    await ask();
    await running;
    await askAgain('как улучшить здание');
    await running;
    expect(asked).toHaveLength(1);
    expect(await thread()).toMatchObject({ waiting: 1, handoff: { reason: expect.stringContaining('исчерпал') } });

    setServerTuning({ 'character.daily_tokens': 100 });
    await call(boss, 'POST', `/api/admin/contact/${ann}/handled`, { seenId: (await own()).messages.at(-1).id });
    await askAgain('где взять сталь');
    await running;
    expect(asked).toHaveLength(1);
    expect(await thread()).toMatchObject({ handoff: { reason: expect.stringContaining('токенов') } });
  });

  it('админка: имя, включение, проба без записи, расход и запомненные ответы', async () => {
    expect((await call(helper, 'GET', '/api/admin/characters')).status).toBe(403);
    expect((await call(ann, 'POST', '/api/admin/character-answers', { question: 'а', answer: 'б' })).status).toBe(403);
    expect(await call(boss, 'PUT', '/api/admin/characters/signalman', { name: 'Разработчик', enabled: true })).toMatchObject({ status: 400 });
    expect(await call(boss, 'PUT', '/api/admin/characters/nobody', { name: 'Кто-то', enabled: true })).toMatchObject({ status: 404 });
    expect((await call(boss, 'PUT', '/api/admin/characters/signalman', { name: 'Радист', enabled: true })).characters[0])
      .toMatchObject({ id: 'signalman', name: 'Радист', enabled: true });

    // Запомненное модератором знает и проба, и расход считается.
    expect(await call(helper, 'POST', '/api/admin/character-answers', { question: 'как снести мигающее здание', answer: 'Подождите 47 секунд.', chapter: 1 })).toMatchObject({ ok: true });
    provider = () => answer('Подождите 47 секунд.');
    expect(await call(boss, 'POST', '/api/admin/characters/signalman/try', { question: 'как снести мигающее здание', context: { chapter: 1 } }))
      .toMatchObject({ action: 'answer', text: 'Подождите 47 секунд.', tokens: 100 });
    expect(asked[0][0].content).toContain('Радист');
    expect((await pool.query('SELECT 1 FROM contact_messages')).rowCount).toBe(0);
    const seen = await call(boss, 'GET', '/api/admin/characters');
    expect(seen).toMatchObject({ usage: { today: { requests: 1, tokens: 100, answers: 0 } }, answers: [{ question: 'как снести мигающее здание', chapter: 1 }] });
    expect(await call(boss, 'DELETE', `/api/admin/character-answers/${seen.answers[0].id}`)).toMatchObject({ answers: [] });
    expect(audited).toEqual(['ai.character', 'ai.answer_saved', 'ai.answer_deleted']);

    // Без ключа включить нельзя, а включённый раньше — молчит.
    await pool.query('UPDATE ai_connection SET api_key = NULL');
    expect(await call(boss, 'PUT', '/api/admin/characters/signalman', { name: 'Радист', enabled: true })).toMatchObject({ status: 400, error: 'NOT_CONFIGURED' });
    expect(await ask()).toMatchObject({ answering: false });
  });

  it('торговцы: включаются без ключа, видны запас и заявки, удаляются и возвращаются выключенными', async () => {
    await pool.query('UPDATE ai_connection SET api_key = NULL');
    const find = (reply, id) => reply.characters.find((c) => c.id === id);
    const put = (id, name, enabled) => call(boss, 'PUT', `/api/admin/characters/${id}`, { name, enabled });
    const before = await call(boss, 'GET', '/api/admin/characters');
    expect(before.characters.map((c) => [c.id, c.enabled, c.trades, c.station])).toEqual([
      ['signalman', true, false, null], ['supplier', false, true, null], ['smelter', false, true, null], ['lender', false, true, null], ['foreman', false, false, null]]);
    expect(before).toMatchObject({ removed: [], tradeDaily: 10_000 });

    const on = find(await put('smelter', 'Литейщик', true), 'smelter');
    expect(on).toMatchObject({ enabled: true, station: { traded: 0, stock: { steel: expect.any(Number) } } });
    expect(on.station.orders).toHaveLength(1);
    expect(find(await put('smelter', 'Литейщик', false), 'smelter').station).toMatchObject({ orders: [], credits: 12_000 });

    // Два персонажа с одним именем неотличимы, а счёт с таким адресом уже занят.
    expect(await put('supplier', 'литейщик', true)).toMatchObject({ status: 400, error: 'NAME_TAKEN' });
    expect(find(await put('smelter', 'Кузнец', true), 'smelter').name).toBe('Кузнец');
    expect((await pool.query('SELECT email FROM users WHERE ai_character IS NOT NULL')).rows).toEqual([{ email: 'Кузнец@character.invalid' }]);

    expect((await call(helper, 'DELETE', '/api/admin/characters/smelter')).status).toBe(403);
    const removed = await call(boss, 'DELETE', '/api/admin/characters/smelter');
    expect(find(removed, 'smelter')).toBeUndefined();
    expect(removed.removed).toEqual([{ id: 'smelter', name: 'Кузнец' }]);
    expect((await call(boss, 'DELETE', '/api/admin/characters/smelter')).status).toBe(404);
    expect((await put('smelter', 'Кузнец', true)).status).toBe(404);
    // Освободившееся имя мог занять другой: вернуть двойника нельзя.
    await put('supplier', 'Кузнец', false);
    expect(await call(boss, 'POST', '/api/admin/characters/smelter/restore')).toMatchObject({ status: 400, error: 'NAME_TAKEN' });
    await put('supplier', 'Снабженец', false);
    expect(find(await call(boss, 'POST', '/api/admin/characters/smelter/restore'), 'smelter')).toMatchObject({ enabled: false, station: null });
    expect(audited).toEqual(['ai.character', 'ai.character', 'ai.character', 'ai.character_removed', 'ai.character', 'ai.character', 'ai.character_restored']);
  });

  it('проба торговца — как вопрос в общем чате: знает свои заявки', async () => {
    await call(boss, 'PUT', '/api/admin/characters/smelter', { name: 'Литейщик', enabled: true });
    provider = () => ({ action: 'skip' });
    expect(await call(boss, 'POST', '/api/admin/characters/smelter/try', { question: 'кто вечером играет?' })).toMatchObject({ action: 'skip', tokens: 100 });
    expect(asked[0][0].content).toContain('ОБЩИЙ чат');
    expect(asked[0][1].content).toContain('Твоя заявка на бирже');
    expect((await call(boss, 'POST', '/api/admin/characters/nobody/try', { question: 'а' })).status).toBe(404);
  });

  it('проба Старшей — как вопрос в чате её гильдии, и даже из первой главы: чат открыт со второй', async () => {
    provider = () => answer('Раздел «Гильдия», вкладка «Найти», у гильдии с местами — «Вступить».');
    expect(await call(boss, 'POST', '/api/admin/characters/foreman/try', { question: 'как вступить в гильдию?', context: { chapter: 1 } }))
      .toMatchObject({ action: 'answer', tokens: 100 });
    expect(asked[0][0].content).toMatch(/Старшая смены[^]*чат ТВОЕЙ ГИЛЬДИИ[^]*Должностей не даёшь/);
    // Ответ, а не заголовок статьи: её переписали, а знание осталось (bigplan 77).
    expect(asked[0][1].content).toMatch(/Вступить: раздел «Гильдия»[^.]*«Найти»/);
    // Проба ничего не заводит: ни счёта, ни гильдии.
    expect((await pool.query('SELECT 1 FROM users WHERE ai_character IS NOT NULL')).rowCount).toBe(0);
  });

  it('ответ с секретом следующей главы новичку не попадает', async () => {
    await call(boss, 'POST', '/api/admin/character-answers', { question: 'как снести здание', answer: 'В пятой главе — лазером.', chapter: 5 });
    await ask();
    await running;
    expect(asked[0].at(-1).content).not.toContain('лазером');
  });
});
