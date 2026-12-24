/**
 * «Связь» с разработчиком на настоящей PostgreSQL (docs/CHARACTERS_PLAN.md, этап 1).
 *
 * Главное здесь — чтобы вопрос не потерялся: очередь считает «ждёт ответа» по номеру сообщения,
 * которое видел отвечавший. Запускается только с явно заданной TEST_GUILD_DATABASE_URL.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import express from 'express';
import { createRoleGuard } from './admin.js';
import { initAiConnectionTable } from './ai-connection.js';
import { DAILY_LIMIT, MAX_CONTACT_LENGTH, createContactRoutes, initContactTables } from './contact.js';
import { createContactCharacter, initCharacterTables } from './contact-character.js';
import { addPlayerNameColumns } from './player-names.js';
import { realtimeHub } from './realtime.js';

const url = process.env.TEST_GUILD_DATABASE_URL;

describe.skipIf(!url)('Связь с разработчиком — PostgreSQL', () => {
  let admin, pool, server, base, boss, helper, ann, bob, sent;
  const schema = `contact_test_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 6 });
    await pool.query("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, role TEXT NOT NULL DEFAULT 'player', service_account BOOLEAN NOT NULL DEFAULT FALSE)");
    await addPlayerNameColumns(pool);
    // Второй старт сервера ничего не ломает.
    for (const init of [initContactTables, initAiConnectionTable, initCharacterTables]) { await init(pool); await init(pool); }
    const app = express();
    app.use(express.json());
    const auth = async (req, _res, next) => {
      req.userId = Number(req.get('Test-User'));
      req.userEmail = (await pool.query('SELECT email FROM users WHERE id = $1', [req.userId])).rows[0]?.email;
      next();
    };
    // Персонаж выключен: он проверяется в contact-character-integration.test.js.
    createContactRoutes(app, pool, auth, createRoleGuard(pool), createContactCharacter(pool));
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
    vi.spyOn(realtimeHub, 'sendToUser').mockImplementation((userId, event, payload) => { sent.push({ userId, event, payload }); });
  }, 30000);

  afterAll(async () => {
    vi.restoreAllMocks();
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });

  beforeEach(async () => {
    // Номера игроков не сбрасываем: ограничитель частоты помнит их между тестами.
    await pool.query('TRUNCATE users CASCADE');
    const id = async (email, role) => (await pool.query('INSERT INTO users (email, role, game_name) VALUES ($1, $2, $3) RETURNING id', [email, role, `Имя ${email[0]}`])).rows[0].id;
    boss = await id('boss@test.invalid', 'admin');
    helper = await id('helper@test.invalid', 'moderator');
    ann = await id('ann@test.invalid', 'player');
    bob = await id('bob@test.invalid', 'player');
    sent = [];
  });

  const call = async (who, method, path, body) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'Test-User': String(who) },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, ...(await response.json()) };
  };
  /** Вопрос в обход ограничителя частоты: он проверяется отдельно. */
  const ask = async (who, message) => {
    await pool.query('INSERT INTO contact_threads (player_id) VALUES ($1) ON CONFLICT DO NOTHING', [who]);
    return String((await pool.query(
      "INSERT INTO contact_messages (player_id, author, message) VALUES ($1, 'player', $2) RETURNING id", [who, message])).rows[0].id);
  };
  const queue = async () => (await call(boss, 'GET', '/api/admin/contact')).threads;
  const waiting = async () => (await queue()).filter((t) => t.waiting > 0).map((t) => t.playerId);

  it('вопрос доходит до персонала вместе с местом в игре, ответ — до игрока', async () => {
    const asked = await call(ann, 'POST', '/api/contact', {
      message: '  Где взять железо?  ', context: { chapter: 1, step: 'first_mine', email: 'x', extra: { a: 1 } },
    });
    expect(asked).toMatchObject({ status: 200, message: { author: 'player', message: 'Где взять железо?' } });
    // Оба дежурных узнали сразу; второй игрок — нет.
    expect(sent.filter((s) => s.event === 'contact.staff').map((s) => s.userId).sort()).toEqual([boss, helper].sort());
    expect(sent.some((s) => s.userId === bob)).toBe(false);
    expect(JSON.stringify(sent)).not.toContain('@test.invalid');

    const [thread] = await queue();
    expect(thread).toMatchObject({ playerId: String(ann), playerName: 'Имя a', email: 'ann@test.invalid', waiting: 1, context: { chapter: 1, step: 'first_mine' } });
    expect(thread.context).toEqual({ chapter: 1, step: 'first_mine' });

    sent = [];
    await call(helper, 'POST', `/api/admin/contact/${ann}`, { message: 'Жила слева от базы', seenId: asked.message.id });
    expect(sent.find((s) => s.event === 'contact.message')).toMatchObject({ userId: ann, payload: { author: 'staff' } });
    const own = await call(ann, 'GET', '/api/contact');
    expect(own.messages.map((m) => m.message)).toEqual(['Где взять железо?', 'Жила слева от базы']);
    expect(await waiting()).toEqual([]);
  });

  it('вопрос, пришедший, пока писали ответ, остаётся в очереди', async () => {
    const first = await ask(ann, 'первый');
    const second = await ask(ann, 'второй');
    await call(boss, 'POST', `/api/admin/contact/${ann}`, { message: 'ответ на первый', seenId: first });
    expect(await queue()).toMatchObject([{ waiting: 1 }]);
    await call(boss, 'POST', `/api/admin/contact/${ann}/handled`, { seenId: second });
    expect(await waiting()).toEqual([]);
    // Ответ из вкладки, отставшей на сообщение, уже разобранное не возвращает.
    await call(boss, 'POST', `/api/admin/contact/${ann}`, { message: 'поздний ответ', seenId: first });
    expect(await waiting()).toEqual([]);
  });

  it('очередь: сначала те, кто ждёт дольше, отвеченные — в конце', async () => {
    const third = await ask(helper, 'уже отвечено');
    await call(boss, 'POST', `/api/admin/contact/${helper}`, { message: 'да', seenId: third });
    await ask(bob, 'я раньше');
    await pool.query("UPDATE contact_messages SET created_at = NOW() - INTERVAL '1 hour' WHERE player_id = $1", [bob]);
    await ask(ann, 'я позже');
    expect((await queue()).map((t) => t.playerId)).toEqual([bob, ann, helper].map(String));
  });

  it('игрок видит только свой диалог, а раздел персонала для него закрыт', async () => {
    await ask(ann, 'секрет Энн');
    expect((await call(bob, 'GET', '/api/contact')).messages).toEqual([]);
    for (const [method, path] of [
      ['GET', '/api/admin/contact'], ['GET', `/api/admin/contact/${ann}`],
      ['POST', `/api/admin/contact/${ann}`], ['POST', `/api/admin/contact/${ann}/handled`],
    ]) {
      const refused = await call(bob, method, path, method === 'POST' ? { message: 'я — разработчик', seenId: 1 } : undefined);
      expect(refused.status, `${method} ${path}`).toBe(403);
    }
    expect((await call(ann, 'GET', '/api/contact')).messages).toHaveLength(1);
  });

  it('прочитанное не откатывается назад, и отвечавший об этом узнаёт один раз', async () => {
    const id = Number(await ask(ann, 'вопрос'));
    await call(ann, 'POST', '/api/contact/read', { id });
    await call(ann, 'POST', '/api/contact/read', { id: id - 1 });
    expect((await call(ann, 'GET', '/api/contact')).readId).toBe(String(id));
    expect(sent.filter((s) => s.userId === boss)).toHaveLength(1);
  });

  it('пустое, слишком длинное и частое не проходит; суточный предел считает только вопросы', async () => {
    expect((await call(ann, 'POST', '/api/contact', { message: '   ' })).status).toBe(400);
    expect((await call(ann, 'POST', '/api/contact', { message: 'x'.repeat(MAX_CONTACT_LENGTH + 1) })).status).toBe(400);
    expect((await call(ann, 'POST', '/api/contact', { message: 'x'.repeat(MAX_CONTACT_LENGTH) })).status).toBe(200);
    expect(await call(ann, 'POST', '/api/contact', { message: 'ещё' })).toMatchObject({ status: 429, error: 'TOO_FAST' });

    await pool.query('INSERT INTO contact_threads (player_id) VALUES ($1)', [bob]);
    const fill = (author, n) => pool.query(
      `INSERT INTO contact_messages (player_id, author, message) SELECT $1, $2, 'x' FROM generate_series(1, $3::int)`, [bob, author, n]);
    await fill('staff', DAILY_LIMIT);
    await fill('player', DAILY_LIMIT - 1);
    expect((await call(bob, 'POST', '/api/contact', { message: 'последний' })).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 1600));
    expect(await call(bob, 'POST', '/api/contact', { message: 'лишний' })).toMatchObject({ status: 429, error: 'DAILY_LIMIT' });
  });

  it('ответ удалённому игроку — понятный отказ, а удаление уносит переписку', async () => {
    await ask(ann, 'вопрос');
    await pool.query('DELETE FROM users WHERE id = $1', [ann]);
    expect((await pool.query('SELECT 1 FROM contact_messages')).rowCount).toBe(0);
    expect(await call(boss, 'POST', `/api/admin/contact/${ann}`, { message: 'ау', seenId: 0 })).toMatchObject({ status: 404 });
    // Удалён сам отвечавший — его ответ игроку остаётся.
    await ask(bob, 'вопрос');
    await call(helper, 'POST', `/api/admin/contact/${bob}`, { message: 'ответ', seenId: 0 });
    await pool.query('DELETE FROM users WHERE id = $1', [helper]);
    expect((await call(bob, 'GET', '/api/contact')).messages).toHaveLength(2);
  });
});
