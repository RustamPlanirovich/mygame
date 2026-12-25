/**
 * Админка на настоящем сервере и настоящей PostgreSQL (bigplan 77): выдача, возврат версии, правка игры, объявления,
 * отбор игроков и журнала. Сервер — отдельным процессом: половина этого живёт на стыке admin.js с сейвами и сейфом.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import pg from 'pg';

const url = process.env.TEST_GUILD_DATABASE_URL;
const CREDITS = '__credits__';

describe.skipIf(!url)('Админка — PostgreSQL', () => {
  const schema = `admin_test_${process.pid}_${Date.now()}`;
  let db, server, base, boss, helper;
  let log = '';
  let exited = false;

  beforeAll(async () => {
    db = new pg.Pool({ connectionString: url, max: 3 });
    db.on('connect', (client) => client.query(`SET search_path TO ${schema}`));
    await db.query(`CREATE SCHEMA ${schema}`);
    const port = await new Promise((resolve) => {
      const probe = http.createServer().listen(0, '127.0.0.1', () => {
        const free = probe.address().port;
        probe.close(() => resolve(free));
      });
    });
    base = `http://127.0.0.1:${port}`;
    const databaseUrl = new URL(url);
    databaseUrl.searchParams.set('options', `-c search_path=${schema}`);
    server = spawn(process.execPath, [fileURLToPath(new URL('./index.js', import.meta.url))], {
      env: {
        ...process.env, DATABASE_URL: databaseUrl.href, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'development',
        DEEPSEEK_API_KEY: '', SMTP_URL: '', ADMIN_EMAILS: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout.on('data', (d) => (log += d));
    server.stderr.on('data', (d) => (log += d));
    server.on('exit', () => (exited = true));
    for (let i = 0; i < 600; i++) {
      if (exited) throw new Error(`сервер не поднялся: ${log}`);
      if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    boss = await newPlayer('boss');
    helper = await newPlayer('helper');
    await db.query("UPDATE users SET role = CASE id WHEN $1 THEN 'admin' ELSE 'moderator' END WHERE id IN ($1, $2)", [boss.id, helper.id]);
  }, 90_000);

  afterAll(async () => {
    if (server && !exited) {
      server.kill('SIGKILL');
      while (!exited) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await db?.query(`DROP SCHEMA ${schema} CASCADE`);
    await db?.end();
  }, 30_000);

  let seq = 0;
  async function newPlayer(name) {
    const address = `10.21.0.${++seq}`;
    const email = `${name}${seq}@test.invalid`;
    const reply = await call({ address }, 'POST', '/api/auth/register', { email, password: 'Abcdef12345!' });
    expect(reply.status, log).toBe(200);
    const player = { id: reply.body.user.id, token: reply.body.token, address, email };
    player.slotId = (await call(player, 'GET', '/api/slots')).body.currentSlotId;
    return player;
  }
  async function call(who, method, path, body) {
    const response = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(who.token ? { Authorization: `Bearer ${who.token}` } : {}),
        'X-Forwarded-For': who.address,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  }
  const party = (credits) => ({
    saveVersion: 5, day: 1, writtenAt: Date.now(),
    currency: { credits }, grid: { buffers: { base: { steel: '5' } } }, resources: { steel: { amount: '5' } },
  });
  const save = async (player, credits, extra = {}) => {
    const reply = await call(player, 'PUT', '/api/saves', {
      saveType: 'auto', slotId: player.slotId, writerId: 'вкладка-1', data: party(credits), vaultSeq: player.vaultSeq ?? 0,
      ...(player.saveId && { saveId: player.saveId, baseRevision: player.revision }), ...extra,
    });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    Object.assign(player, { saveId: reply.body.save.id, revision: reply.body.save.revision, vaultSeq: reply.body.vaultSeq });
    return reply.body;
  };
  const savedCredits = async (player) =>
    (await db.query("SELECT data->'currency'->>'credits' AS c FROM game_save WHERE id = $1", [player.saveId])).rows[0].c;
  const lastAudit = async (action) =>
    (await db.query('SELECT * FROM admin_audit_log WHERE action = $1 ORDER BY id DESC LIMIT 1', [action])).rows[0];

  describe('выдача', () => {
    it('игроку без входа: сразу в сейв, а сказать — при следующем входе, один раз и отдельным полем', async () => {
      const ann = await newPlayer('ann');
      await save(ann, '100');
      await db.query('UPDATE sessions SET expires_at = NOW() - INTERVAL \'1 hour\' WHERE user_id = $1', [ann.id]);
      const given = await call(boss, 'POST', `/api/admin/players/${ann.id}/grant`, { credits: '1 000', note: '  за  находку ' });
      expect(given.body).toMatchObject({ ok: true });
      expect(Number(await savedCredits(ann))).toBe(1100);

      await db.query('UPDATE sessions SET expires_at = NOW() + INTERVAL \'1 hour\' WHERE user_id = $1', [ann.id]);
      const pending = (await call(ann, 'GET', '/api/grants/pending')).body;
      // В `grants` прежняя вкладка игры прибавила бы то же самое второй раз.
      expect(pending.grants).toEqual([]);
      expect(pending.done).toMatchObject([{ note: 'за находку', deltas: { 'currency.credits': '1000' } }]);
      await call(ann, 'POST', '/api/grants/seen', { grantIds: pending.done.map((g) => g.grantId) });
      expect((await call(ann, 'GET', '/api/grants/pending')).body.done).toEqual([]);
    });

    it('игроку в игре — в очередь; чужую выдачу «увиденной» не отметить', async () => {
      const [bob, eve] = [await newPlayer('bob'), await newPlayer('eve')];
      await save(bob, '100');
      expect((await call(boss, 'POST', `/api/admin/players/${bob.id}/grant`, { credits: '50', note: 'подарок' })).body).toMatchObject({ queued: true });
      expect(await savedCredits(bob)).toBe('100');
      const [grant] = (await call(bob, 'GET', '/api/grants/pending')).body.grants;
      expect(grant).toMatchObject({ note: 'подарок' });
      await call(eve, 'POST', '/api/grants/seen', { grantIds: [grant.grantId] });
      expect((await call(bob, 'GET', '/api/grants/pending')).body.grants).toHaveLength(1);
    });

    it('не число — отказ с названием поля', async () => {
      expect(await call(boss, 'POST', `/api/admin/players/${helper.id}/grant`, { credits: '1,000,5' }))
        .toMatchObject({ status: 400, body: { message: 'Кредиты: это не число.' } });
    });
  });

  describe('прежние версии сохранения', () => {
    it('возврат отменяет и операции сейфа, но только после согласия; лишней копии не остаётся', async () => {
      const ann = await newPlayer('versions');
      await save(ann, '1000');
      await save(ann, '1000', { vaultOp: { id: randomUUID(), kind: 'deposit', resource: CREDITS, amount: '400' } });
      expect(await savedCredits(ann)).toBe('600');

      const path = `/api/admin/players/${ann.id}`;
      const { versions } = (await call(helper, 'GET', `${path}/saves/${ann.saveId}/history`)).body;
      expect(versions.length).toBeGreaterThan(0);
      expect(versions[0].sizeBytes).toBeGreaterThan(0);
      const restore = `${path}/history/${versions.at(-1).id}/restore`;
      expect((await call(helper, 'POST', restore, {})).status).toBe(403);

      const asked = await call(boss, 'POST', restore, {});
      expect(asked).toMatchObject({ status: 409, body: { error: 'VAULT_ROLLBACK_CONFIRM' } });
      expect(await savedCredits(ann)).toBe('600');

      expect((await call(boss, 'POST', restore, { accepted: asked.body.changes })).body).toMatchObject({ ok: true, saveId: ann.saveId });
      expect(await savedCredits(ann)).toBe('1000');
      const vault = await db.query('SELECT available::float8 AS v FROM market_vault WHERE player_id = $1 AND resource = $2', [ann.id, CREDITS]);
      expect(vault.rows[0].v).toBe(0);
      expect((await db.query('SELECT save_type FROM game_save WHERE user_id = $1', [ann.id])).rows).toEqual([{ save_type: 'auto' }]);
      expect((await db.query('SELECT title FROM player_notices WHERE player_id = $1', [ann.id])).rows).toEqual([{ title: 'Партия возвращена к прежней версии' }]);
      const logged = await lastAudit('player.save_restored');
      expect([logged.target_user_id, Number.isNaN(Date.parse(logged.details.versionAt))]).toEqual([ann.id, false]);
    });

    it('чужая версия по номеру не открывается', async () => {
      const [ann, bob] = [await newPlayer('mine'), await newPlayer('foreign')];
      await save(ann, '1');
      await save(ann, '2');
      const { rows } = await db.query('SELECT id::int AS id FROM game_save_history WHERE user_id = $1', [ann.id]);
      expect((await call(boss, 'POST', `/api/admin/players/${bob.id}/history/${rows[0].id}/restore`, {})).status).toBe(404);
    });
  });

  it('правка игры: устаревшая версия — отказ, в журнале и истории «было → стало»', async () => {
    const { version } = (await call(boss, 'GET', '/api/tiles/visuals')).body;
    const send = (value, baseVersion) =>
      call(boss, 'PUT', '/api/tiles/visuals', { entries: {}, tuning: { 'combat.wave_interval': value }, baseVersion });
    expect((await send(90, version)).status).toBe(200);
    expect(await send(30, version)).toMatchObject({ status: 409, body: { error: 'CONFIG_OUTDATED' } });
    await send(60, version + 1);
    expect((await call(boss, 'GET', '/api/tiles/visuals')).body.tuning).toEqual({ 'combat.wave_interval': 60 });
    expect((await lastAudit('tiles.update')).details.changes).toEqual({
      total: 1, list: [{ area: 'tuning', key: 'combat.wave_interval', from: 90, to: 60 }],
    });
    expect((await call(helper, 'PUT', '/api/tiles/visuals', { entries: {} })).status).toBe(403);
  });

  it('персонал пишет игроку первым', async () => {
    const ann = await newPlayer('silent');
    expect((await call(helper, 'POST', `/api/admin/contact/${ann.id}`, { message: 'Как дела на базе?', seenId: 0 })).status).toBe(200);
    expect((await call(ann, 'GET', '/api/contact')).body.messages).toMatchObject([{ author: 'staff', message: 'Как дела на базе?' }]);
  });

  it('объявление правится, а не заводится заново; модератору нельзя', async () => {
    const made = (await call(boss, 'POST', '/api/admin/announcements', { title: 'Рабты', body: 'Ночью' })).body.announcement;
    const fix = { title: 'Работы', body: 'Ночью', severity: 'warning' };
    expect((await call(helper, 'PUT', `/api/admin/announcements/${made.id}`, fix)).status).toBe(403);
    expect((await call(boss, 'PUT', `/api/admin/announcements/${made.id}`, fix)).status).toBe(200);
    expect((await call(helper, 'GET', '/api/announcements')).body.announcements).toMatchObject([{ id: made.id, title: 'Работы', severity: 'warning' }]);
    expect((await call(boss, 'PUT', '/api/admin/announcements/999999', fix)).status).toBe(404);
  });

  it('отбор игроков и журнала — по смыслу, а не по номеру', async () => {
    const ann = await newPlayer('filters');
    await db.query("UPDATE users SET created_at = NOW() - INTERVAL '3 days', last_seen_at = NOW() - INTERVAL '3 days' WHERE id = $1", [ann.id]);
    await db.query('DELETE FROM sessions WHERE user_id = $1', [ann.id]);
    const ids = async (status) => (await call(helper, 'GET', `/api/admin/players?status=${status}&limit=100`)).body.players.map((p) => p.id);
    expect(await ids('week')).toContain(ann.id);
    expect(await ids('today')).not.toContain(ann.id);
    expect(await ids('new')).not.toContain(ann.id);
    expect(await ids('new')).toContain(boss.id);
    expect((await ids('staff')).sort()).toEqual([boss.id, helper.id].sort());
    expect((await call(helper, 'GET', '/api/admin/players?status=nobody')).status).toBe(400);

    await call(boss, 'POST', `/api/admin/players/${ann.id}/ban`, { reason: 'проверка', hours: 1 });
    const audit = async (query) => (await call(helper, 'GET', `/api/admin/audit?${query}`)).body.entries;
    expect(await audit(`target=${ann.email.slice(0, 7)}`)).toMatchObject([{ action: 'player.ban', target_email: ann.email }]);
    expect(await audit(`target=${ann.email}&admin=helper`)).toEqual([]);
    expect((await audit(`target=${ann.email}&admin=boss`)).length).toBe(1);
  });

  it('сводка: что ждёт персонал и отметка о копии базы', async () => {
    const ann = await newPlayer('asks');
    const before = (await call(helper, 'GET', '/api/admin/overview')).body.attention;
    expect(before.backup).toBeNull();
    await call(ann, 'POST', '/api/contact', { message: 'Где взять железо?' });
    await db.query("INSERT INTO ops_marks (key, details) VALUES ('backup', '{\"bytes\": 1000, \"copies\": 3}')");
    const after = (await call(helper, 'GET', '/api/admin/overview')).body.attention;
    expect(after.questions).toBe(before.questions + 1);
    expect(after.backup).toMatchObject({ bytes: 1000, copies: 3 });
    expect((await call(boss, 'GET', '/api/admin/server')).body).toMatchObject({ ok: true, backup: { copies: 3 } });
    expect((await call(helper, 'GET', '/api/admin/server')).status).toBe(403);
    expect((await call(ann, 'GET', '/api/admin/overview')).status).toBe(403);
  });
});
