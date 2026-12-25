/**
 * Сохранения, слоты и живучесть сервера на настоящих запросах (аудит 12.2026, пп. 2, 3, 10–12,
 * 18, 20, 21, 87–89, 93, 119–121, 179, 180).
 *
 * Поднимается НАСТОЯЩИЙ server/index.js отдельным процессом: половина ошибок жила не в функциях, а
 * на стыках — порядок middleware, лимиты, остановка, обрыв базы посреди транзакции. Нужна
 * TEST_GUILD_DATABASE_URL (как у остальных интеграционных тестов); всё создаётся в своей схеме,
 * которая в конце удаляется. Без переменной набор пропускается.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { findLedgerMismatches } from './market-retention.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
const ENTRY = process.env.TEST_SERVER_ENTRY ?? fileURLToPath(new URL('./index.js', import.meta.url));

describe.skipIf(!url)('Сервер и сохранения — PostgreSQL', () => {
  const schema = `saves_test_${process.pid}_${Date.now()}`;
  let db, server, base, port;
  let log = '';
  let exit = null;

  beforeAll(async () => {
    db = new pg.Pool({ connectionString: url, max: 3 });
    db.on('connect', (client) => client.query(`SET search_path TO ${schema}`));
    await db.query(`CREATE SCHEMA ${schema}`);
    /*
     * Таблица оракула заведомо негодная: его запуск обязан провалиться, а сервер — жить (п. 3).
     * Остальные тесты идут на этом же сервере и тем самым это подтверждают.
     */
    await db.query('CREATE TABLE ai_oracle_data (id INTEGER)');

    port = await freePort();
    base = `http://127.0.0.1:${port}`;
    const databaseUrl = new URL(url);
    databaseUrl.searchParams.set('options', `-c search_path=${schema}`);
    server = spawn(process.execPath, [ENTRY], {
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl.href,
        PORT: String(port),
        HOST: '127.0.0.1',
        NODE_ENV: 'development',
        DEEPSEEK_API_KEY: '',
        SMTP_URL: '',
        ADMIN_EMAILS: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout.on('data', (d) => (log += d));
    server.stderr.on('data', (d) => (log += d));
    server.on('exit', (code, signal) => (exit = { code, signal }));
    await waitFor(() => fetch(`${base}/api/health`).then((r) => r.ok, () => false), 60_000);
  }, 90_000);

  afterAll(async () => {
    if (server && !exit) {
      server.kill('SIGKILL');
      await waitFor(() => exit);
    }
    await db?.query(`DROP SCHEMA ${schema} CASCADE`);
    await db?.end();
  }, 30_000);

  // ---------- Помощники ----------

  let userSeq = 0;
  /** Новый игрок со своим адресом: лимит регистраций — 12 с одного адреса. */
  async function newPlayer({ ip } = {}) {
    const n = ++userSeq;
    const address = ip ?? `10.20.${n >> 8}.${n & 255}`;
    const email = `player${n}@test.invalid`;
    const reply = await call({ address }, 'POST', '/api/auth/register', { email, password: 'Abcdef12345!' });
    expect(reply.status).toBe(200);
    const slots = await call({ token: reply.body.token, address }, 'GET', '/api/slots');
    return { id: reply.body.user.id, token: reply.body.token, address, slotId: slots.body.currentSlotId };
  }

  async function call(player, method, path, body, { headers = {}, raw } = {}) {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(player?.token ? { Authorization: `Bearer ${player.token}` } : {}),
        ...(player?.address ? { 'X-Forwarded-For': player.address } : {}),
        ...(body !== undefined || raw !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  }

  const put = (player, body) => call(player, 'PUT', '/api/saves', body);
  const auto = (player, day, extra = {}) =>
    put(player, { saveType: 'auto', slotId: player.slotId, writerId: 'вкладка-1', data: { saveVersion: 5, day }, ...extra });
  const manual = (player, name, day, extra = {}) =>
    put(player, { saveType: 'manual', name, slotId: player.slotId, writerId: 'вкладка-1', data: { saveVersion: 5, day }, ...extra });
  const rows = async (slotId) =>
    (await db.query('SELECT id, save_type, name, revision, writer_id, data FROM game_save WHERE slot_id = $1 ORDER BY id', [slotId])).rows;
  const dayOf = async (saveId) => (await db.query('SELECT data FROM game_save WHERE id = $1', [saveId])).rows[0].data.day;
  const history = async (saveId) =>
    (await db.query('SELECT id::int AS id, reason, data FROM game_save_history WHERE save_id = $1 ORDER BY id', [saveId])).rows;
  const statuses = (replies) => replies.map((r) => r.status).sort();

  /**
   * Автосохранение вкладки, открытой ДО выкатки, — слово в слово прежний saveGame: указатель
   * берётся с сервера, slotId и writerId не шлются, на 409 с номером ревизии идёт запись поверх.
   */
  function oldTab(player) {
    const known = { saveId: null, revision: null };
    const remember = (id, revision) => {
      if (Number.isInteger(id) && Number.isInteger(revision) && revision > 0) Object.assign(known, { saveId: id, revision });
    };
    const revisionFor = (id) => (id !== null && id === known.saveId ? known.revision : null);
    return {
      known,
      async load() {
        const { status, body } = await call(player, 'GET', '/api/saves/latest/manual');
        if (status !== 200) return null;
        remember(body.save.id, body.save.revision);
        await call(player, 'PUT', '/api/preferences/current-save', { currentSaveId: body.save.id });
        return body.save.data.day;
      },
      async save(day) {
        const pointer = (await call(player, 'GET', '/api/preferences/current-save')).body.currentSaveId;
        const send = () =>
          put(player, { saveType: 'auto', data: { saveVersion: 5, day }, saveId: pointer, baseRevision: revisionFor(pointer) });
        let reply = await send();
        if (reply.status === 409 && reply.body.error === 'SAVE_OUTDATED') {
          remember(reply.body.saveId, reply.body.revision);
          reply = await send();
          if (reply.status !== 200) return { status: reply.status, reloaded: await this.load() };
        }
        if (reply.status === 200) {
          remember(reply.body.save.id, reply.body.save.revision);
          if (reply.body.save.id !== pointer) {
            await call(player, 'PUT', '/api/preferences/current-save', { currentSaveId: reply.body.save.id });
          }
        }
        return { status: reply.status, error: reply.body?.error };
      },
      async saveManual(name, day) {
        const reply = await put(player, { name, saveType: 'manual', data: { saveVersion: 5, day } });
        await call(player, 'PUT', '/api/preferences/current-save', { currentSaveId: reply.body.save.id });
        remember(reply.body.save.id, reply.body.save.revision);
        return reply.body.save;
      },
    };
  }

  // ---------- Запись рабочего сейва ----------

  it('пять первых автосейвов сразу создают ОДНУ строку', async () => {
    const p = await newPlayer();
    const replies = await Promise.all([1, 2, 3, 4, 5].map((day) => auto(p, day, { writerId: `вкладка-${day}` })));
    expect(statuses(replies)).toEqual([200, 409, 409, 409, 409]);
    expect(await rows(p.slotId)).toHaveLength(1);
  });

  it('запись без ревизии поверх существующей отклоняется и ревизию не подсказывает', async () => {
    const p = await newPlayer();
    const first = (await auto(p, 100)).body.save;
    const blind = await auto(p, 0);
    expect(blind.status).toBe(409);
    expect(blind.body.error).toBe('REVISION_REQUIRED');
    expect(JSON.stringify(blind.body)).not.toContain('revision');
    expect(await dayOf(first.id)).toBe(100);
  });

  it('устаревшая ревизия: отказ называет, кто записал, а не перезаписывает', async () => {
    const p = await newPlayer();
    const { id, revision } = (await auto(p, 1)).body.save;
    const phone = await auto(p, 2, { saveId: id, baseRevision: revision, writerId: 'телефон' });
    expect(phone.status).toBe(200);
    const stale = await auto(p, 1.5, { saveId: id, baseRevision: revision });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ error: 'SAVE_OUTDATED', saveId: id, revision: revision + 1, writerId: 'телефон' });
    expect(stale.body.updatedAt).toBeTruthy();
    expect(await dayOf(id)).toBe(2);
  });

  it('ревизия чужой строки не даёт права записи, даже если номера совпали', async () => {
    const p = await newPlayer();
    const working = (await auto(p, 1)).body.save;
    const copy = (await manual(p, 'Копия', 2)).body.save;
    expect(copy.revision).toBe(working.revision);
    const reply = await auto(p, 3, { saveId: copy.id, baseRevision: copy.revision });
    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({ error: 'SAVE_OUTDATED', saveId: working.id });
    expect(await dayOf(working.id)).toBe(1);
    expect(await dayOf(copy.id)).toBe(2);
  });

  it('сейв прежней версии формата не записывается поверх новой', async () => {
    const p = await newPlayer();
    const { id, revision } = (await auto(p, 1, { data: { saveVersion: 6, day: 1 } })).body.save;
    const old = await auto(p, 2, { saveId: id, baseRevision: revision });
    expect(old.status).toBe(409);
    expect(old.body.error).toBe('SAVE_VERSION_OLDER');
    expect(await dayOf(id)).toBe(1);
  });

  it('вкладка пишет в СВОЙ слот, даже когда текущим стал другой', async () => {
    const p = await newPlayer();
    const inA = (await auto(p, 1)).body.save;
    const b = (await call(p, 'POST', '/api/slots', { name: 'Вторая' })).body.slot.id;
    const reply = await auto(p, 2, { saveId: inA.id, baseRevision: inA.revision });
    expect(reply.status).toBe(200);
    expect(reply.body.slotId).toBe(p.slotId);
    expect(await dayOf(inA.id)).toBe(2);
    expect(await rows(b)).toHaveLength(0);
    // Указатель аккаунта относится к текущему слоту, запись из чужого его не трогает.
    expect((await call(p, 'GET', '/api/preferences/current-save')).body.currentSaveId).toBeNull();
    expect((await call(p, 'GET', `/api/saves/latest/manual?slotId=${p.slotId}`)).body.save.data.day).toBe(2);
  });

  it('чужой и удалённый слот — 404, записи нет', async () => {
    const [p, stranger] = [await newPlayer(), await newPlayer()];
    for (const slotId of [stranger.slotId, 2_000_000_000]) {
      const reply = await auto(p, 1, { slotId });
      expect(reply.status).toBe(404);
      expect(reply.body.error).toBe('SLOT_NOT_FOUND');
    }
    expect(await rows(stranger.slotId)).toHaveLength(0);
    expect((await call(p, 'GET', `/api/saves/working?slotId=${stranger.slotId}`)).status).toBe(404);
  });

  it('сервер называет своё время и сколько партия пролежала (bigplan 77)', async () => {
    const p = await newPlayer();
    const near = (at) => Math.abs(at - Date.now()) < 60_000;
    // Часы вкладки ушли на сутки: в сейве её время, а давность — всё равно по базе.
    const written = await auto(p, 1, { data: { saveVersion: 5, day: 1, savedAt: Date.now() + 86_400_000 } });
    expect(near(written.body.serverNow)).toBe(true);
    await db.query("UPDATE game_save SET updated_at = NOW() - interval '2 hours' WHERE slot_id = $1", [p.slotId]);

    const latest = (await call(p, 'GET', '/api/saves/latest/manual')).body;
    expect(latest.idleMs).toBeGreaterThanOrEqual(7_200_000);
    expect(latest.idleMs).toBeLessThan(7_260_000);
    expect(near(latest.serverNow)).toBe(true);
    expect(latest.save).not.toHaveProperty('idle_ms');
    expect(near((await call(p, 'GET', `/api/saves/working?slotId=${p.slotId}`)).body.serverNow)).toBe(true);
    // Пустая игра времени тоже не скрывает: новичок сверяет по ней часы.
    const q = await newPlayer();
    expect(near((await call(q, 'GET', '/api/saves/latest/manual?empty=ok')).body.serverNow)).toBe(true);
  });

  it('GET working и latest/manual называют рабочий сейв', async () => {
    const p = await newPlayer();
    expect((await call(p, 'GET', `/api/saves/working?slotId=${p.slotId}`)).body).toEqual({ ok: true, working: null, vaultSeq: 0, serverNow: expect.any(Number) });
    const copy = (await manual(p, 'Старт', 1)).body.save;
    expect((await call(p, 'GET', '/api/saves/latest/manual')).body).toMatchObject({ save: { id: copy.id }, working: null });
    const working = (await auto(p, 2)).body.save;
    const latest = (await call(p, 'GET', '/api/saves/latest/manual')).body;
    expect(latest.save.id).toBe(working.id);
    expect(latest.working).toEqual({ saveId: working.id, revision: 1, writerId: 'вкладка-1', vaultSeq: 0, fileRun: null });
    expect((await call(p, 'GET', '/api/saves/working')).body.working).toMatchObject({ saveId: working.id, revision: 1 });
  });

  // ---------- Ручные копии ----------

  it('ручное сохранение остаётся контрольной точкой, автосейв его не трогает', async () => {
    const p = await newPlayer();
    const working = (await auto(p, 1)).body.save;
    const copy = (await manual(p, 'Перед боем', 2)).body.save;
    expect(copy.id).not.toBe(working.id);
    expect((await auto(p, 3, { saveId: working.id, baseRevision: working.revision })).status).toBe(200);
    expect(await dayOf(copy.id)).toBe(2);
    expect((await manual(p, 'Перед боем', 4)).body.error).toBe('SAVE_NAME_EXISTS');
  });

  it('явная перезапись копии откладывает прежнюю версию в историю', async () => {
    const p = await newPlayer();
    const copy = (await manual(p, 'Точка', 1)).body.save;
    expect((await manual(p, 'Точка', 2, { saveId: copy.id })).status).toBe(200);
    expect((await manual(p, 'Точка', 3, { saveId: copy.id })).status).toBe(200);
    expect(await dayOf(copy.id)).toBe(3);
    expect((await history(copy.id)).map((h) => [h.reason, h.data.day])).toEqual([['overwrite', 1], ['overwrite', 2]]);
  });

  // ---------- Вкладки, открытые до выкатки ----------

  it('старая вкладка: обычные автосейвы проходят', async () => {
    const p = await newPlayer();
    const tab = oldTab(p);
    for (const day of [1, 2, 3]) expect((await tab.save(day)).status).toBe(200);
    const all = await rows(p.slotId);
    expect(all).toHaveLength(1);
    expect(all[0].data.day).toBe(3);
  });

  it('старая вкладка играет с ручного сейва: автосейвы проходят, копия цела, прежний рабочий — в истории', async () => {
    const p = await newPlayer();
    const working = (await auto(p, 1)).body.save;
    const tab = oldTab(p);
    const copy = await tab.saveManual('Точка', 10);
    for (const day of [11, 12]) expect((await tab.save(day)).status).toBe(200);
    expect(await dayOf(copy.id)).toBe(10);
    expect(await dayOf(working.id)).toBe(12);
    expect((await history(working.id))[0]).toMatchObject({ reason: 'open', data: { day: 1 } });
    expect(await rows(p.slotId)).toHaveLength(2);
  });

  it('старая вкладка после игры на другом устройстве перезагружается, а не затирает', async () => {
    const p = await newPlayer();
    const tab = oldTab(p);
    await tab.save(1);
    const phone = await auto(p, 50, { saveId: tab.known.saveId, baseRevision: tab.known.revision, writerId: 'телефон' });
    expect(phone.status).toBe(200);
    expect(await tab.save(2)).toEqual({ status: 409, reloaded: 50 });
    expect(await dayOf(tab.known.saveId)).toBe(50);
    expect((await tab.save(51)).status).toBe(200);
  });

  it('старая вкладка, не загрузившая сейв, пустую базу не запишет', async () => {
    const p = await newPlayer();
    const working = (await auto(p, 200)).body.save;
    const empty = oldTab(p);
    expect(await empty.save(0)).toMatchObject({ status: 409, error: 'REVISION_REQUIRED' });
    expect(await dayOf(working.id)).toBe(200);

    // То же, когда в слоте есть только ручная копия: пустая строка стала бы самой свежей.
    const q = await newPlayer();
    await manual(q, 'Единственная', 300);
    expect((await oldTab(q).save(0)).status).toBe(409);
    expect((await call(q, 'GET', '/api/saves/latest/manual')).body.save.data.day).toBe(300);
  });

  it('старая вкладка слота А не пишет в слот Б, выбранный в соседней вкладке', async () => {
    const p = await newPlayer();
    const tab = oldTab(p);
    await tab.save(1);
    const b = (await call(p, 'POST', '/api/slots', { name: 'Вторая' })).body.slot.id;
    const inB = (await auto({ ...p, slotId: b }, 70)).body.save;
    expect((await tab.save(2)).status).toBe(409);
    expect(await dayOf(inB.id)).toBe(70);
  });

  // ---------- Слоты ----------

  it('удаление текущего слота переключает на тот, где играли последним', async () => {
    const p = await newPlayer();
    const first = (await auto(p, 1)).body.save;
    const b = (await call(p, 'POST', '/api/slots', { name: 'Вторая' })).body.slot.id;
    const c = (await call(p, 'POST', '/api/slots', { name: 'Третья' })).body.slot.id;
    expect((await call(p, 'DELETE', `/api/slots/${b}`)).body).toEqual({ ok: true, currentSlotId: c });
    expect((await call(p, 'DELETE', `/api/slots/${c}`)).body).toEqual({ ok: true, currentSlotId: p.slotId });
    expect((await call(p, 'GET', '/api/preferences/current-save')).body.currentSaveId).toBe(first.id);
    expect((await call(p, 'DELETE', `/api/slots/${c}`)).status).toBe(404);
  });

  it('новая игра без сохранений: 404 прежним вкладкам, обычный ответ — тем, кто о нём попросил', async () => {
    const p = await newPlayer();
    const old = await call(p, 'GET', `/api/saves/latest/manual?slotId=${p.slotId}`);
    const now = await call(p, 'GET', `/api/saves/latest/manual?empty=ok&slotId=${p.slotId}`);
    expect(old.status).toBe(404);
    expect(now.status).toBe(200);
    expect(now.body).toEqual({ ...old.body, serverNow: expect.any(Number) });
    expect(now.body).toMatchObject({ ok: false, error: 'NO_SAVES_FOR_SLOT' });
  });

  it('последний слот удалён: сейв отклоняется, а не пишется в никуда', async () => {
    const p = await newPlayer();
    await auto(p, 1);
    expect((await call(p, 'DELETE', `/api/slots/${p.slotId}`)).body).toEqual({ ok: true, currentSlotId: null });
    const reply = await put(p, { saveType: 'auto', data: { saveVersion: 5, day: 2 } });
    expect(reply.status).toBe(409);
    expect(reply.body.error).toBe('NO_CURRENT_SLOT');
    expect((await db.query('SELECT 1 FROM game_save WHERE user_id = $1', [p.id])).rowCount).toBe(0);
    expect((await call(p, 'GET', '/api/saves/latest/manual')).status).toBe(404);
  });

  it('партия, оставшаяся без слота до исправления, находится при загрузке', async () => {
    const p = await newPlayer();
    await auto(p, 1);
    const b = (await call(p, 'POST', '/api/slots', { name: 'Вторая' })).body.slot.id;
    // Так выглядит база после удаления текущего слота прежним сервером и часа игры.
    await db.query('DELETE FROM game_slots WHERE id = $1', [b]);
    await db.query('UPDATE users SET current_slot_id = NULL WHERE id = $1', [p.id]);
    await db.query(
      `INSERT INTO game_save (user_id, slot_id, name, save_type, data) VALUES
       ($1, NULL, 'Точка', 'manual', '{"day":5}'), ($1, NULL, 'Точка', 'manual', '{"day":6}'), ($1, NULL, 'Авто', 'auto', '{"day":99}')`,
      [p.id]
    );
    await db.query(`UPDATE game_save SET updated_at = NOW() + INTERVAL '1 second' WHERE user_id = $1 AND name = 'Авто'`, [p.id]);
    const loads = await Promise.all([1, 2, 3].map(() => call(p, 'GET', '/api/saves/latest/manual')));
    expect(loads.map((r) => r.body.save?.data.day)).toEqual([99, 99, 99]);
    const slots = (await call(p, 'GET', '/api/slots')).body;
    expect(slots.slots).toHaveLength(2);
    expect(slots.currentSlotId).not.toBe(p.slotId);
    expect(await rows(slots.currentSlotId)).toHaveLength(3);
  });

  // ---------- История ----------

  it('автосейв откладывает прежнюю версию не чаще раза в час, takeover — всегда', async () => {
    const p = await newPlayer();
    let save = (await auto(p, 1)).body.save;
    const next = async (day, extra) => {
      const reply = await auto(p, day, { saveId: save.id, baseRevision: save.revision, ...extra });
      expect(reply.status).toBe(200);
      save = reply.body.save;
    };
    await next(2);
    await next(3);
    expect((await history(save.id)).map((h) => h.data.day)).toEqual([1]);
    await next(4, { takeover: true });
    expect((await history(save.id)).map((h) => [h.reason, h.data.day])).toEqual([['autosave', 1], ['other_tab', 3]]);
    await db.query(`UPDATE game_save_history SET created_at = created_at - INTERVAL '61 minutes' WHERE save_id = $1`, [save.id]);
    await next(5);
    expect((await history(save.id)).map((h) => h.data.day)).toEqual([1, 3, 4]);

    const list = (await call(p, 'GET', `/api/saves/${save.id}/history`)).body.history;
    expect(list.map((h) => h.reason)).toEqual(['autosave', 'other_tab', 'autosave']);
    expect(list[0]).not.toHaveProperty('data');
  });

  it('новый забег откладывает прежнюю станцию сразу: престиж, песочница, выход из неё, вознесение (bigplan 77)', async () => {
    const p = await newPlayer();
    const run = (day, prestigeCount, { map = 'map_crash_site', startedAt, ascensionCount = 0 } = {}) => ({
      data: {
        saveVersion: 5, day, prestige: { prestigeCount }, ascension: { ascensionCount },
        maps: { currentMapId: map, activeMapData: startedAt ? { startedAt } : null },
      },
    });
    let save = (await auto(p, 0, run(1, 0))).body.save;
    const next = async (...args) => {
      save = (await auto(p, 0, { ...run(...args), saveId: save.id, baseRevision: save.revision })).body.save;
      return (await history(save.id)).at(-1);
    };
    await next(2, 0); // первая часовая версия: дальше автосейв истории не пополняет
    expect(await next(3, 0)).toMatchObject({ reason: 'autosave', data: { day: 1 } });
    expect(await next(4, 1)).toMatchObject({ reason: 'prestige', data: { day: 3 } });
    expect(await next(5, 1)).toMatchObject({ reason: 'prestige', data: { day: 3 } });
    expect(await next(6, 2, { map: 'map_creative', startedAt: 100 })).toMatchObject({ reason: 'sandbox', data: { day: 5 } });
    // Песочница заново: счётчики стоят, но станция стёрта.
    expect(await next(7, 2, { map: 'map_creative', startedAt: 200 })).toMatchObject({ reason: 'sandbox_exit', data: { day: 6 } });
    expect(await next(8, 2)).toMatchObject({ reason: 'sandbox_exit', data: { day: 7 } });
    expect(await next(9, 0, { ascensionCount: 1 })).toMatchObject({ reason: 'ascension', data: { day: 8 } });
    expect(await history(save.id)).toHaveLength(6);
  });

  it('открытие копии подписывает отложенную версию: что открывали (bigplan 77)', async () => {
    const p = await newPlayer();
    const save = (await auto(p, 1)).body.save;
    const copy = (await manual(p, 'До вклада', 2)).body.save;
    const open = (id, extra) => call(p, 'POST', `/api/saves/${id}/open`, { slotId: p.slotId, writerId: 'вкладка-1', now: Date.now(), ...extra });
    await open(copy.id);
    await open(copy.id, { detail: 'версии 25.12, 19:10' });
    const list = (await call(p, 'GET', `/api/saves/${save.id}/history`)).body.history;
    expect(list.map((h) => [h.reason, h.detail])).toEqual([['open', 'версии 25.12, 19:10'], ['open', 'копии «До вклада»']]);
    const named = await call(p, 'POST', `/api/saves/history/${list[0].id}/restore`, { name: 'Версия 25.12, 19:10' });
    expect(named.body.save.name).toBe('Версия 25.12, 19:10');
  });

  it('хранятся 24 последних снимка и по одному в сутки за 14 дней', async () => {
    const p = await newPlayer();
    const save = (await auto(p, 1)).body.save;
    // 20 дней по 4 снимка в сутки, самый старый первым.
    await db.query(
      `INSERT INTO game_save_history (save_id, user_id, revision, reason, data, saved_at, created_at)
       SELECT $1, $2, 1, 'autosave', '{}', t, t
         FROM generate_series(date_trunc('day', NOW()) - INTERVAL '20 days', date_trunc('day', NOW()) - INTERVAL '6 hours', INTERVAL '6 hours') t
        ORDER BY t`,
      [save.id, p.id]
    );
    expect((await auto(p, 2, { saveId: save.id, baseRevision: save.revision })).status).toBe(200);
    const kept = (
      await db.query(
        `SELECT COUNT(*)::int AS total, COUNT(DISTINCT created_at::date)::int AS days,
                (MIN(created_at) > NOW() - INTERVAL '15 days') AS fresh
           FROM game_save_history WHERE save_id = $1`,
        [save.id]
      )
    ).rows[0];
    // 24 последних закрывают сегодня и ~6 суток, остальные дни представлены одним снимком.
    // 14 суток от «сейчас» — это 14 или 15 дат: до 18:00 в срок попадает и самая ранняя из них.
    expect([14, 15]).toContain(kept.days);
    expect(kept.total).toBeGreaterThanOrEqual(24 + 7);
    expect(kept.total).toBeLessThanOrEqual(24 + 9);
    expect(kept.fresh).toBe(true);
  });

  it('восстановление создаёт отдельную копию, текущую партию не подменяет и доступно только хозяину', async () => {
    const [p, stranger] = [await newPlayer(), await newPlayer()];
    const save = (await auto(p, 1)).body.save;
    await auto(p, 2, { saveId: save.id, baseRevision: save.revision });
    const [snapshot] = await history(save.id);
    expect((await call(stranger, 'POST', `/api/saves/history/${snapshot.id}/restore`)).status).toBe(404);
    expect((await call(stranger, 'GET', `/api/saves/${save.id}/history`)).status).toBe(404);
    const copies = [1, 2].map(() => call(p, 'POST', `/api/saves/history/${snapshot.id}/restore`));
    const restored = (await Promise.all(copies)).map((r) => r.body.save);
    expect(restored[0].id).not.toBe(restored[1].id);
    expect(restored[0]).toMatchObject({ save_type: 'manual', slot_id: p.slotId });
    expect(await dayOf(restored[0].id)).toBe(1);
    expect((await call(p, 'GET', '/api/saves/latest/manual')).body.save.data.day).toBe(2);
  });

  // ---------- Запросы ----------

  it('сжатый gzip сейв принимается', async () => {
    const p = await newPlayer();
    const body = { saveType: 'auto', slotId: p.slotId, writerId: 'w', data: { saveVersion: 5, day: 7, pad: 'я'.repeat(400_000) } };
    const reply = await call(p, 'PUT', '/api/saves', undefined, {
      raw: gzipSync(JSON.stringify(body)),
      headers: { 'Content-Encoding': 'gzip' },
    });
    expect(reply.status).toBe(200);
    expect((await db.query('SELECT length(data->>\'pad\') AS n FROM game_save WHERE id = $1', [reply.body.save.id])).rows[0].n).toBe(400_000);
  });

  it('большое тело без входа не разбирается, большой сейв с токеном проходит', async () => {
    const huge = '['.repeat(1_000_000); // битый JSON: если его начали разбирать, ответ был бы 400
    expect((await call({ address: '10.30.0.1' }, 'PUT', '/api/saves', undefined, { raw: huge })).status).toBe(401);
    const p = await newPlayer();
    expect((await call(p, 'PUT', '/api/saves', undefined, { raw: huge })).body.error).toBe('INVALID_JSON');
    expect((await auto(p, 1, { data: { saveVersion: 5, pad: 'x'.repeat(3_000_000) } })).status).toBe(200);
  });

  it('странные запросы получают 4xx, а не 500', async () => {
    const p = await newPlayer();
    const cases = [
      ['GET', '/api/slots/abc'], ['GET', '/api/slots/99999999999'], ['DELETE', '/api/slots/1.5'], ['POST', '/api/slots/-1/switch'],
      ['GET', '/api/saves/abc'], ['DELETE', '/api/saves/abc'], ['GET', '/api/saves/abc/history'], ['POST', '/api/saves/history/x/restore'],
      ['GET', '/api/saves/working?slotId=abc'], ['PUT', '/api/saves'], ['POST', '/api/slots'], ['PUT', `/api/slots/${p.slotId}`],
      ['PUT', '/api/settings'], ['PUT', '/api/preferences/pinned-resources'], ['PUT', '/api/preferences/current-save'],
    ];
    const replies = await Promise.all(cases.map(([method, path]) => call(p, method, path)));
    expect(replies.map((r, i) => [cases[i].join(' '), r.status])).toEqual(cases.map((c) => [c.join(' '), 400]));
    expect((await auto(p, 1, { saveId: 'abc' })).body.error).toBe('INVALID_SAVE_ID');
    expect((await auto(p, 1, { data: { saveVersion: 5, text: 'a\u0000b' } })).status).toBe(400);
  });

  it('игроки за одним адресом не делят лимит запросов', async () => {
    const family = [];
    for (let i = 0; i < 4; i++) family.push(await newPlayer({ ip: '10.40.0.1' }));
    const replies = [];
    for (let round = 0; round < 7; round++) {
      replies.push(...(await Promise.all(Array.from({ length: 100 }, (_, i) => call(family[i % 4], 'GET', '/api/preferences/current-save')))));
    }
    expect(replies.filter((r) => r.status !== 200)).toHaveLength(0);
  }, 30_000);

  it('сессия играющего продлевается, а база пишется не чаще раза в минуту', async () => {
    const p = await newPlayer();
    const session = async () =>
      (await db.query(`SELECT last_activity_at, xmin::text AS version, expires_at > NOW() + INTERVAL '29 days 23 hours' AS full FROM sessions WHERE user_id = $1`, [p.id])).rows[0];
    await db.query(`UPDATE sessions SET expires_at = NOW() + INTERVAL '2 days', last_activity_at = NOW() - INTERVAL '2 minutes' WHERE user_id = $1`, [p.id]);
    await call(p, 'GET', '/api/slots');
    const first = await session();
    expect(first.full).toBe(true);
    for (let i = 0; i < 3; i++) await call(p, 'GET', '/api/slots');
    expect((await session()).version).toBe(first.version);
    await db.query(`UPDATE sessions SET expires_at = NOW() - INTERVAL '1 second' WHERE user_id = $1`, [p.id]);
    expect((await call(p, 'GET', '/api/slots')).status).toBe(401);
  });

  // ---------- Живучесть ----------

  // ---------- Сейф биржи: операция и сейв — одна транзакция (пп. 25, 35) ----------

  describe('операция сейфа вместе с сейвом', () => {
    const CREDITS = '__credits__';
    const party = (credits, steel = '0') => ({
      saveVersion: 5, day: 1, writtenAt: Date.now(),
      currency: { credits }, grid: { buffers: { base: { steel } } }, resources: { steel: { amount: steel } },
    });
    const op = (kind, amount, extra = {}) => ({ id: randomUUID(), kind, resource: CREDITS, amount, ...extra });
    /** Игрок с партией; возвращает вкладку, которая помнит свою строку, как настоящая. */
    async function newTab(credits = '1000', steel = '0') {
      const p = await newPlayer();
      const first = (await auto(p, 0, { data: party(credits, steel), vaultSeq: 0 })).body;
      return { p, saveId: first.save.id, baseRevision: first.save.revision, vaultSeq: first.vaultSeq, credits, steel };
    }
    /** Записать партию вкладки; номера из успешного ответа она запоминает, партию — нет: это делает тест. */
    async function write(tab, extra = {}) {
      const { saveId, baseRevision, vaultSeq } = tab;
      const reply = await auto(tab.p, 0, { data: party(tab.credits, tab.steel), saveId, baseRevision, vaultSeq, ...extra });
      if (reply.status === 200) Object.assign(tab, { baseRevision: reply.body.save.revision, vaultSeq: reply.body.vaultSeq });
      return reply;
    }
    const savedIn = async (slotId, resource = CREDITS) => {
      const { data } = (await rows(slotId)).find((r) => r.save_type === 'auto');
      return resource === CREDITS ? data.currency.credits : data.grid.buffers.base[resource];
    };
    const inVault = async (id, resource = CREDITS) =>
      Number((await db.query('SELECT available FROM market_vault WHERE player_id = $1 AND resource = $2', [id, resource])).rows[0]?.available ?? 0);
    const revisionOf = async (tab) => (await rows(tab.p.slotId))[0].revision;
    const status = async (tab, id) => (await call(tab.p, 'GET', `/api/saves/vault-op/${id}`)).body.op;

    afterAll(async () => {
      const client = await db.connect();
      try {
        expect(await findLedgerMismatches(client)).toEqual([]);
      } finally {
        client.release();
      }
    });

    it('ввод и вывод: ресурс перекладывает сервер, клиент присылает партию как есть', async () => {
      const tab = await newTab('1000', '70.5');
      expect((await write(tab, { vaultOp: op('deposit', '400') })).body).toMatchObject({ ok: true, vaultSeq: 1, vaultOp: { amount: '400' } });
      expect([await savedIn(tab.p.slotId), await inVault(tab.p.id)]).toEqual(['600', 400]);
      tab.credits = '600';
      await write(tab, { vaultOp: op('deposit', '70.5', { resource: 'steel' }) });
      expect([await savedIn(tab.p.slotId, 'steel'), await inVault(tab.p.id, 'steel')]).toEqual(['0', 70.5]);
      expect((await rows(tab.p.slotId))[0].data.resources.steel.amount).toBe('0');
      tab.steel = '0';
      expect((await write(tab, { vaultOp: op('withdraw', '150') })).body.vaultSeq).toBe(3);
      expect([await savedIn(tab.p.slotId), await inVault(tab.p.id)]).toEqual(['750', 250]);
    });

    it('двойная отправка проводится один раз, вторая получает итог первой', async () => {
      const tab = await newTab();
      const vaultOp = op('deposit', '400');
      const before = { ...tab };
      const replies = await Promise.all([write({ ...before }, { vaultOp }), write({ ...before }, { vaultOp }), write({ ...before }, { vaultOp })]);
      expect(statuses(replies)).toEqual([200, 200, 200]);
      for (const { body } of replies) expect(body).toMatchObject({ vaultSeq: 1, save: { revision: 2 }, vaultOp: { id: vaultOp.id } });
      expect([await savedIn(tab.p.slotId), await inVault(tab.p.id), await revisionOf(tab)]).toEqual(['600', 400, 2]);
      const other = await write({ ...before }, { vaultOp: { ...vaultOp, amount: '1' } });
      expect([other.status, other.body.error]).toEqual([409, 'VAULT_OP_ID_REUSED']);
    });

    it('две вкладки: вторая с устаревшей ревизией получает отказ целиком', async () => {
      const a = await newTab();
      const b = { ...a };
      await write(a);
      const late = await write(b, { vaultOp: op('deposit', '1000'), writerId: 'вкладка-2' });
      expect([late.status, late.body.error, late.body.vaultSeq]).toEqual([409, 'SAVE_OUTDATED', 0]);
      expect([await savedIn(a.p.slotId), await inVault(a.p.id)]).toEqual(['1000', 0]);
    });

    it('«Играть здесь» поверх операции не пройдёт и со свежей ревизией', async () => {
      const a = await newTab();
      const b = { ...a };
      await write(a, { vaultOp: op('deposit', '1000') });
      const fresh = await revisionOf(a);
      const taken = await write({ ...b, baseRevision: fresh }, { takeover: true, writerId: 'вкладка-2' });
      expect([taken.status, taken.body.error, taken.body.vaultSeq]).toEqual([409, 'SAVE_OUTDATED', 1]);
      expect([await savedIn(a.p.slotId), await inVault(a.p.id)]).toEqual(['0', 1000]);
    });

    it('обрыв после записи: ответ не получен, а исход виден по номеру; чужому — нет', async () => {
      const tab = await newTab();
      const vaultOp = op('deposit', '400');
      const holder = await db.connect();
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM game_slots WHERE id = $1 FOR UPDATE', [tab.p.slotId]);
      const { saveId, baseRevision, vaultSeq } = tab;
      const body = { saveType: 'auto', slotId: tab.p.slotId, writerId: 'вкладка-1', data: party('1000'), saveId, baseRevision, vaultSeq, vaultOp };
      const gone = new AbortController();
      const sent = fetch(`${base}/api/saves`, {
        method: 'PUT', signal: gone.signal, body: JSON.stringify(body),
        headers: { Authorization: `Bearer ${tab.p.token}`, 'X-Forwarded-For': tab.p.address, 'Content-Type': 'application/json' },
      }).catch((e) => e.name);
      await waitFor(async () =>
        (await db.query('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [holder.processID])).rowCount);
      gone.abort();
      expect(await sent).toBe('AbortError');
      expect(await status(tab, vaultOp.id)).toBeNull();
      await holder.query('COMMIT');
      holder.release();
      const done = await waitFor(() => status(tab, vaultOp.id));
      expect(done).toMatchObject({ slotId: tab.p.slotId, saveId, revision: 2, vaultSeq: 1, kind: 'deposit', amount: '400' });
      expect([await savedIn(tab.p.slotId), await inVault(tab.p.id)]).toEqual(['600', 400]);
      expect(await status({ p: await newPlayer() }, vaultOp.id)).toBeNull();
      expect((await call(tab.p, 'GET', '/api/saves/vault-op/не-номер')).status).toBe(400);
    });

    it('«не нашлась», а потом обычная запись — опоздавшая операция уже не пройдёт', async () => {
      const tab = await newTab();
      const late = { ...tab };
      const vaultOp = op('deposit', '400');
      expect(await status(tab, vaultOp.id)).toBeNull();
      await write(tab);
      expect((await write(late, { vaultOp })).status).toBe(409);
      expect([await savedIn(tab.p.slotId), await inVault(tab.p.id)]).toEqual(['1000', 0]);
    });

    it('чужой слот и чужая игра: операция не проводится нигде', async () => {
      const mine = await newTab();
      const theirs = await newTab();
      const alien = await write({ ...mine, p: { ...mine.p, slotId: theirs.p.slotId } }, { vaultOp: op('deposit', '100') });
      expect([alien.status, alien.body.error]).toEqual([404, 'SLOT_NOT_FOUND']);
      const second = (await call(mine.p, 'POST', '/api/slots', { name: 'Вторая' })).body.slot.id;
      const crossed = await write({ ...mine, p: { ...mine.p, slotId: second } }, { vaultOp: op('deposit', '100') });
      expect(crossed.status).toBe(409);
      expect(await rows(second)).toEqual([]);
      expect([await inVault(mine.p.id), await inVault(theirs.p.id), await savedIn(mine.p.slotId)]).toEqual([0, 0, '1000']);
    });

    it('не хватает в сейфе или в игре — сейв тоже не записан', async () => {
      const tab = await newTab('100');
      const poor = await write({ ...tab, credits: '777' }, { vaultOp: op('withdraw', '5') });
      expect([poor.status, poor.body.error, poor.body.available]).toEqual([400, 'INSUFFICIENT_VAULT_BALANCE', '0']);
      const empty = await write({ ...tab }, { vaultOp: op('deposit', '100.000001') });
      expect([empty.status, empty.body.error]).toEqual([400, 'NOT_ENOUGH_IN_SAVE']);
      expect([await savedIn(tab.p.slotId), await inVault(tab.p.id), await revisionOf(tab)]).toEqual(['100', 0, 1]);
    });

    it.each([
      ['на карте', { currentMapId: 'map_creative' }],
      ['ушёл с неё на другую', { currentMapId: 'map_home', sandboxRun: true }],
    ])('«Творческий режим» (%s): взнос отклонён целиком, вывод и сейв работают', async (_name, maps) => {
      const tab = await newTab('1000');
      const home = { ...party('1000'), maps: { currentMapId: 'map_home', sandboxRun: false } };
      expect((await write(tab, { data: home, vaultOp: op('deposit', '400') })).status).toBe(200);

      const sandbox = (credits) => ({ ...party(credits, '50'), maps });
      for (const extra of [{}, { resource: 'steel' }]) {
        const refused = await write(tab, { data: sandbox('600'), vaultOp: op('deposit', '10', extra) });
        expect([refused.status, refused.body.error]).toEqual([400, 'SANDBOX_DEPOSIT']);
        expect(refused.body.message).toMatch(/Творческого режима.*Ничего не изменилось/);
      }
      expect([await savedIn(tab.p.slotId), await inVault(tab.p.id), await inVault(tab.p.id, 'steel'), await revisionOf(tab)]).toEqual(['600', 400, 0, 2]);

      // Отказ — операции, а не партии: следующая запись той же вкладки идёт обычным порядком.
      expect((await write(tab, { data: sandbox('600') })).body).toMatchObject({ ok: true, vaultSeq: 1 });
      expect((await write(tab, { data: sandbox('600'), vaultOp: op('withdraw', '150') })).body).toMatchObject({ ok: true, vaultSeq: 2 });
      expect([await savedIn(tab.p.slotId), await inVault(tab.p.id)]).toEqual(['750', 250]);
    });

    it('заёмное у банка не вносится, своё — вносится (bigplan 71)', async () => {
      const tab = await newTab('1000');
      const loans = [{ status: 'active', remainingBalance: '900' }];
      const data = { ...party('1000'), finance: { loans } };
      const refused = await write(tab, { data, vaultOp: op('deposit', '101') });
      expect([refused.status, refused.body.error]).toEqual([400, 'BORROWED_DEPOSIT']);
      expect([await savedIn(tab.p.slotId), await inVault(tab.p.id)]).toEqual(['1000', 0]);
      expect((await write(tab, { data: { ...party('1000'), finance: { loans } }, vaultOp: op('deposit', '100') })).status).toBe(200);
      expect([await savedIn(tab.p.slotId), await inVault(tab.p.id)]).toEqual(['900', 100]);
    });

    it.each([
      ['сумма', { amount: '-5' }, 'INVALID_AMOUNT'],
      ['сумма', { amount: '1e30' }, 'INVALID_AMOUNT'],
      ['сумма', { amount: 0 }, 'INVALID_AMOUNT'],
      ['ресурс', { resource: 'constructor' }, 'INVALID_RESOURCE'],
      ['вид', { kind: 'gift' }, 'INVALID_VAULT_OP'],
      ['номер', { id: '1' }, 'INVALID_VAULT_OP'],
      ['чужой вывод', { kind: 'claim' }, 'WITHDRAWAL_NOT_PENDING'],
    ])('негодная операция (%s) — отказ, а не запись без неё', async (_name, wrong, error) => {
      const tab = await newTab();
      expect((await write({ ...tab }, { vaultOp: op('deposit', '1', wrong) })).body.error).toBe(error);
      expect([await inVault(tab.p.id), await revisionOf(tab)]).toEqual([0, 1]);
    });

    it('одновременные ввод и вывод из двух игр: остаток не уходит в минус, сумма сходится', async () => {
      const a = await newTab();
      await write(a, { vaultOp: op('deposit', '1000') });
      a.credits = '0';
      const slotId = (await call(a.p, 'POST', '/api/slots', { name: 'Вторая' })).body.slot.id;
      const b = { ...a, p: { ...a.p, slotId }, credits: '500', vaultSeq: 0 };
      const first = await auto(b.p, 0, { data: party('500'), vaultSeq: 0 });
      Object.assign(b, { saveId: first.body.save.id, baseRevision: 1 });
      let applied = 0;
      for (let round = 0; round < 4; round++) {
        const [fromA, fromB] = await Promise.all([
          write(a, { vaultOp: op('withdraw', '400') }),
          write(b, { vaultOp: op(round % 2 ? 'withdraw' : 'deposit', '250') }),
        ]);
        if (fromA.status === 200) a.credits = String(Number(a.credits) + 400);
        else expect(fromA.body.error).toBe('INSUFFICIENT_VAULT_BALANCE');
        if (fromB.status === 200) b.credits = String(Number(b.credits) + (round % 2 ? 250 : -250));
        else expect(fromB.body.error).toBe('INSUFFICIENT_VAULT_BALANCE');
        applied += (fromA.status === 200) + (fromB.status === 200);
      }
      expect(applied).toBeGreaterThan(3);
      const total = Number(await savedIn(a.p.slotId)) + Number(await savedIn(slotId)) + (await inVault(a.p.id));
      expect([await savedIn(a.p.slotId), await savedIn(slotId), total]).toEqual([a.credits, b.credits, 1500]);
      expect(await inVault(a.p.id)).toBeGreaterThanOrEqual(0);
    });

    it('сейф занят другой транзакцией дольше срока — 503, и сейв не записан', async () => {
      const tab = await newTab();
      await write(tab, { vaultOp: op('deposit', '10') });
      const holder = await db.connect();
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM market_vault WHERE player_id = $1 FOR UPDATE', [tab.p.id]);
      const vaultOp = op('deposit', '10');
      const busy = await write({ ...tab, credits: '990' }, { vaultOp });
      await holder.query('COMMIT');
      holder.release();
      expect(busy.status).toBe(503);
      expect([await savedIn(tab.p.slotId), await inVault(tab.p.id), await status(tab, vaultOp.id)]).toEqual(['990', 10, null]);
    }, 15_000);

    describe('открытие старой копии возвращает и сейф (п. 205)', () => {
      const open = (tab, id, extra = {}) =>
        call(tab.p, 'POST', `/api/saves/${id}/open`, { slotId: tab.p.slotId, writerId: 'вкладка-1', now: Date.now(), ...extra });
      const copyOf = async (tab, name = 'копия') =>
        (await manual(tab.p, name, 0, { data: party(tab.credits, tab.steel), vaultSeq: tab.vaultSeq })).body.save.id;
      /** Открыть, согласившись с тем, что станет с сейфом. */
      const agree = async (tab, id) => {
        const asked = await open(tab, id);
        expect([asked.status, asked.body.error]).toEqual([409, 'VAULT_ROLLBACK_CONFIRM']);
        return open(tab, id, { accepted: asked.body.changes });
      };
      const move = async (tab, kind, amount, credits) => {
        expect((await write(tab, { vaultOp: op(kind, amount) })).status).toBe(200);
        tab.credits = credits;
      };
      const state = async (tab) => [await savedIn(tab.p.slotId), await inVault(tab.p.id)];

      it('внесённое после копии уходит из сейфа, но только с согласия; копия цела', async () => {
        const tab = await newTab();
        const id = await copyOf(tab);
        await move(tab, 'deposit', '400', '600');
        const asked = await open(tab, id);
        expect([asked.status, asked.body.changes]).toEqual([409, [{ resource: CREDITS, fromVault: '400' }]]);
        expect(await state(tab)).toEqual(['600', 400]);
        const wrong = await open(tab, id, { accepted: [{ resource: CREDITS, fromVault: '1' }] });
        expect([wrong.status, await state(tab)]).toEqual([409, ['600', 400]]);

        const done = await open(tab, id, { accepted: asked.body.changes });
        expect(done.body).toMatchObject({ ok: true, vaultSeq: 2, save: { id: tab.saveId, revision: 3, writer_id: 'вкладка-1' } });
        expect(done.body.save.data.currency.credits).toBe('1000');
        expect(await state(tab)).toEqual(['1000', 0]);
        expect((await rows(tab.p.slotId)).find((r) => r.id === id)).toMatchObject({ save_type: 'manual', revision: 1 });
        expect((await history(tab.saveId)).at(-1)).toMatchObject({ reason: 'open', data: { currency: { credits: '600' } } });
        // Партия продолжается с новой строки, а прежнее состояние — уже нет, даже по «Играть здесь».
        const stale = await write({ ...tab, baseRevision: 3 }, { takeover: true, writerId: 'вкладка-2' });
        expect([stale.status, stale.body.error]).toEqual([409, 'SAVE_OUTDATED']);
        expect((await write({ ...tab, credits: '1000', baseRevision: 3, vaultSeq: 2 })).status).toBe(200);
      });

      it('выведенное после копии возвращается в сейф, а не пропадает', async () => {
        const tab = await newTab();
        await move(tab, 'deposit', '900', '100');
        const id = await copyOf(tab);
        await move(tab, 'withdraw', '250.5', '350.5');
        const asked = await open(tab, id);
        expect(asked.body.changes).toEqual([{ resource: CREDITS, toVault: '250.5' }]);
        await open(tab, id, { accepted: asked.body.changes });
        expect(await state(tab)).toEqual(['100', 900]);
      });

      it('назад, снова вперёд и ещё раз назад: сумма каждый раз та же', async () => {
        const tab = await newTab();
        const early = await copyOf(tab, 'ранняя');
        await move(tab, 'deposit', '400', '600');
        const late = await copyOf(tab, 'поздняя');
        await move(tab, 'deposit', '100', '500');
        const expected = { [early]: ['1000', 0], [late]: ['600', 400] };
        for (const id of [early, late, early, late]) {
          expect((await agree(tab, id)).status).toBe(200);
          expect(await state(tab)).toEqual(expected[id]);
        }
        // Версия из истории помнит свой номер: «вернуть как было до всех открытий» тоже сходится.
        const first = (await history(tab.saveId)).find((h) => h.data.currency.credits === '500');
        const restored = await call(tab.p, 'POST', `/api/saves/history/${first.id}/restore`);
        expect((await agree(tab, restored.body.save.id)).status).toBe(200);
        expect(await state(tab)).toEqual(['500', 500]);
      });

      it('копия отставшей вкладки помнит свой номер, а не время записи, — и пройдя через историю тоже', async () => {
        const tab = await newTab();
        await move(tab, 'deposit', '400', '600');
        // Вкладка о взносе не знает: копия записана ПОСЛЕ него, но внесённое в ней ещё лежит.
        const copy = (await manual(tab.p, 'отставшая', 0, { data: party('1000'), vaultSeq: 0 })).body.save;
        const asks = async (id) => (await open(tab, id)).body.changes;
        expect(await asks(copy.id)).toEqual([{ resource: CREDITS, fromVault: '400' }]);
        await manual(tab.p, 'отставшая', 0, { data: party('600'), vaultSeq: 1, saveId: copy.id, baseRevision: copy.revision });
        expect((await history(copy.id)).length).toBe(1);
        const restored = await call(tab.p, 'POST', `/api/saves/history/${(await history(copy.id))[0].id}/restore`);
        expect(await asks(restored.body.save.id)).toEqual([{ resource: CREDITS, fromVault: '400' }]);
        expect(await state(tab)).toEqual(['600', 400]);
      });

      it('внесённое уже потрачено: берётся из копии, а не хватает и там — отказ без изменений', async () => {
        const tab = await newTab();
        const id = await copyOf(tab);
        await move(tab, 'deposit', '800', '200');
        const spend = (n) => db.query('UPDATE market_vault SET available = available - $2 WHERE player_id = $1', [tab.p.id, n]);
        await spend(300);
        const asked = await open(tab, id);
        expect(asked.body.changes).toEqual([{ resource: CREDITS, fromVault: '500', fromSave: '300' }]);
        await spend(500);
        // Согласие было на другое: пока игрок думал, сейф опустел.
        const late = await open(tab, id, { accepted: asked.body.changes });
        expect(late.body).toMatchObject({ error: 'VAULT_ROLLBACK_CONFIRM', changes: [{ resource: CREDITS, fromSave: '800' }] });
        const done = await open(tab, id, { accepted: late.body.changes });
        // Операции в сейфе не было — и номер прежний.
        expect([done.status, done.body.vaultSeq, await state(tab)]).toEqual([200, 1, ['200', 0]]);

        const poor = await newTab('100');
        const empty = await copyOf(poor);
        poor.credits = '5000';
        await move(poor, 'deposit', '5000', '0');
        await db.query('UPDATE market_vault SET available = 1000 WHERE player_id = $1', [poor.p.id]);
        const refused = await open(poor, empty);
        expect(refused.status).toBe(409);
        expect(refused.body).toMatchObject({
          error: 'VAULT_ROLLBACK_SHORT', changes: [{ resource: CREDITS, fromVault: '1000', fromSave: '100', short: '3900' }],
        });
        expect((await open(poor, empty, { accepted: refused.body.changes })).status).toBe(409);
        expect(await state(poor)).toEqual(['0', 1000]);
        // Остатки меняли мимо журнала — возвращаем, чтобы общая сверка журнала считала только настоящее.
        await db.query('UPDATE market_vault SET available = 5000 WHERE player_id = $1', [poor.p.id]);
        await db.query('UPDATE market_vault SET available = 800 WHERE player_id = $1', [tab.p.id]);
      });

      it('списание из копии доходит до склада, а не только до счётчика', async () => {
        const tab = await newTab('0', '70.5');
        const id = await copyOf(tab);
        expect((await write(tab, { vaultOp: op('deposit', '70.5', { resource: 'steel' }) })).status).toBe(200);
        await db.query("UPDATE market_vault SET available = 0.25 WHERE player_id = $1 AND resource = 'steel'", [tab.p.id]);
        const { body } = await agree(tab, id);
        expect([body.save.data.grid.buffers.base.steel, body.save.data.resources.steel.amount]).toEqual(['0.25', '0.25']);
        await db.query("UPDATE market_vault SET available = 70.25 WHERE player_id = $1 AND resource = 'steel'", [tab.p.id]);
      });

      it('копия без номера (сделана до колонки) узнаётся по времени записи', async () => {
        const tab = await newTab();
        const before = await copyOf(tab, 'до');
        await move(tab, 'deposit', '400', '600');
        const after = await copyOf(tab, 'после');
        await db.query('UPDATE game_save SET vault_seq = NULL WHERE slot_id = $1', [tab.p.slotId]);
        // Копия после операции её знает: сейф не меняется, спрашивать не о чем.
        expect([(await open(tab, after)).status, await state(tab)]).toEqual([200, ['600', 400]]);
        expect((await agree(tab, before)).status).toBe(200);
        expect(await state(tab)).toEqual(['1000', 0]);
      });

      it('вход после открытия не начисляет доход за время, прошедшее с копии', async () => {
        const tab = await newTab();
        const id = (await manual(tab.p, 'старая', 0, { data: { ...party('1000'), savedAt: 1, writtenAt: 1 }, vaultSeq: 0 })).body.save.id;
        const from = Date.now();
        await open(tab, id);
        const { save } = (await call(tab.p, 'GET', `/api/saves/latest/manual?slotId=${tab.p.slotId}`)).body;
        expect(save.data.savedAt).toBeGreaterThanOrEqual(from);
        expect(save.data.writtenAt).toBe(save.data.savedAt);
      });

      it('две вкладки открывают одну копию разом — сейф меняется один раз', async () => {
        const tab = await newTab();
        const id = await copyOf(tab);
        await move(tab, 'deposit', '400', '600');
        const { changes } = (await open(tab, id)).body;
        const replies = await Promise.all([open(tab, id, { accepted: changes }), open(tab, id, { accepted: changes, writerId: 'вкладка-2' })]);
        expect(statuses(replies)).toEqual([200, 200]);
        expect(await state(tab)).toEqual(['1000', 0]);
      });

      it('сейф другой игры и чужая копия не участвуют', async () => {
        const tab = await newTab();
        const id = await copyOf(tab);
        const slotId = (await call(tab.p, 'POST', '/api/slots', { name: 'Вторая' })).body.slot.id;
        const second = { p: { ...tab.p, slotId } };
        await auto(second.p, 0, { data: party('500'), vaultSeq: 0, vaultOp: op('deposit', '500') });
        expect((await open(second, id)).status).toBe(404);
        expect((await open({ p: await newPlayer() }, id, { slotId: undefined })).status).toBe(404);
        expect([(await open(tab, id)).status, await inVault(tab.p.id)]).toEqual([200, 500]);
      });

      it('рабочей строки нет — копия её создаёт; копию без последней операции вместо партии не открывают', async () => {
        const tab = await newTab();
        const id = await copyOf(tab);
        await move(tab, 'deposit', '400', '600');
        await db.query("UPDATE game_save SET updated_at = NOW() + INTERVAL '1 hour' WHERE id = $1", [id]);
        const latest = await call(tab.p, 'GET', `/api/saves/latest/manual?slotId=${tab.p.slotId}`);
        expect(latest.body.save.id).toBe(tab.saveId);
        await db.query('DELETE FROM game_save WHERE id = $1', [tab.saveId]);
        expect((await agree(tab, id)).status).toBe(200);
        expect((await rows(tab.p.slotId)).map((r) => r.save_type)).toEqual(['manual', 'auto']);
        expect(await state(tab)).toEqual(['1000', 0]);
      });

      it('странные запросы — 4xx', async () => {
        const tab = await newTab();
        const id = await copyOf(tab);
        expect((await open(tab, id, { writerId: '' })).body.error).toBe('WRITER_REQUIRED');
        expect((await open(tab, id, { slotId: 'x' })).status).toBe(400);
        expect((await open(tab, 2_000_000_000)).status).toBe(404);
        expect((await open(tab, id, { now: 'вчера', accepted: 'да' })).status).toBe(200);
      });
    });

    /*
     * ПАРТИЯ ИЗ ФАЙЛА (bigplan 77). «В файл» → «Новая игра» → «из файла» → взнос: сталь в сейфе удваивалась, и править
     * файл было не нужно. Проверяются все дороги наружу, все способы унести партию от отметки и то, что честный файл
     * своей игры отметки не получает.
     */
    describe('партия из файла другой игры', () => {
      const run = (credits, steel, prestigeCount = 3, ascensionCount = 0) => ({
        ...party(credits, steel), prestige: { prestigeCount }, ascension: { ascensionCount },
      });
      const importFile = (tab, data, mark, extra = {}) =>
        put(tab.p, {
          saveType: 'manual', name: `Из файла ${randomUUID()}`, slotId: tab.p.slotId, writerId: 'вкладка-1',
          vaultSeq: mark?.slotId === tab.p.slotId ? mark.seq : 0, fileMark: mark, fileRun: null, data, ...extra,
        });
      /** Открыть копию, соглашаясь с сейфом; вкладка дальше ведёт рабочую строку и помнит отметку, как настоящая. */
      const openIn = async (tab, id, writerId = 'вкладка-1') => {
        const ask = (accepted) =>
          call(tab.p, 'POST', `/api/saves/${id}/open`, { slotId: tab.p.slotId, writerId, now: Date.now(), ...(accepted ? { accepted } : {}) });
        let reply = await ask();
        if (reply.body.error === 'VAULT_ROLLBACK_CONFIRM') reply = await ask(reply.body.changes);
        expect(reply.status).toBe(200);
        const { save, vaultSeq } = reply.body;
        Object.assign(tab, { saveId: save.id, baseRevision: save.revision, vaultSeq, fileRun: save.fileRun, data: save.data });
        return reply;
      };
      const send = async (tab, extra = {}) => {
        const { saveId, baseRevision, vaultSeq, fileRun, data } = tab;
        const reply = await auto(tab.p, 0, { data, saveId, baseRevision, vaultSeq, fileRun, ...extra });
        if (reply.status === 200) {
          Object.assign(tab, { baseRevision: reply.body.save.revision, vaultSeq: reply.body.vaultSeq, fileRun: reply.body.save.fileRun });
        }
        return reply;
      };
      const deposit = (tab, extra = {}) => send(tab, { vaultOp: op('deposit', '100', { resource: 'steel' }), ...extra });
      const refused = async (tab) => {
        const steel = await savedIn(tab.p.slotId, 'steel');
        const reply = await deposit(tab);
        expect([reply.status, reply.body.error]).toEqual([400, 'FILE_RUN_DEPOSIT']);
        expect([await savedIn(tab.p.slotId, 'steel'), await inVault(tab.p.id, 'steel')]).toEqual([steel, 0]);
      };
      /** Новая игра того же игрока, в которой открыт файл первой. */
      const duplicated = async () => {
        const first = await newTab('5000', '900');
        const slotId = (await call(first.p, 'POST', '/api/slots', { name: 'Вторая' })).body.slot.id;
        const tab = { p: { ...first.p, slotId } };
        await auto(tab.p, 0, { data: party('10'), vaultSeq: 0, fileRun: null });
        const copy = (await importFile(tab, run('5000', '900'), { slotId: first.p.slotId, seq: 0 })).body.save;
        expect(copy.fileRun).toEqual({ prestiges: 3, ascensions: 0 });
        await openIn(tab, copy.id);
        return { first, tab, copyId: copy.id };
      };

      it('взнос закрыт, а с пустым сейфом закрыты заявка, сделка, займ и казна', async () => {
        const { tab } = await duplicated();
        await refused(tab);
        expect((await send(tab, { vaultOp: op('deposit', '100') })).body.error).toBe('FILE_RUN_DEPOSIT');
        const { p } = tab;
        const other = await newPlayer();
        const tries = [
          ['/api/market/orders', { type: 'sell', resource: 'steel', quantity: '10', pricePerUnit: '5' }],
          ['/api/market/orders', { type: 'buy', resource: 'steel', quantity: '10', pricePerUnit: '5' }],
          ['/api/market/offers', { offerResource: 'steel', offerAmount: '10', wantCredits: '50', buyerId: other.id, durationHours: 24 }],
          ['/api/p2p/offers', { amount: '1000', interestRate: 0.1, termDays: 5, minCreditScore: 300 }],
        ];
        const headers = { 'X-P2P-Version': '2', 'Idempotency-Key': randomUUID() };
        for (const [path, body] of tries) {
          const { body: answer } = await call(p, 'POST', path, body, { headers });
          expect([path, answer.message ?? answer.error]).toEqual([path, expect.stringMatching(/недостаточно .*сейфе|сейфе .*недостаточно/i)]);
        }
        const guild = await call(p, 'POST', '/api/guilds', { name: `Файл ${p.id}`, tag: `F${p.id}`, description: '' });
        const guildId = guild.body.guild?.id ?? guild.body.id;
        expect(guildId).toBeTruthy();
        expect((await call(p, 'POST', `/api/guilds/${guildId}/treasury/deposit`, { amount: '100' })).body.error).toBe('INSUFFICIENT_VAULT_BALANCE');
        // Своё из сейфа взять можно: на биржу это ничего не добавляет.
        await db.query(`INSERT INTO market_vault (player_id, resource, available) VALUES ($1, 'steel', 50)`, [p.id]);
        await db.query(
          `INSERT INTO market_vault_ledger (player_id, resource, delta, reason, balance_after) VALUES ($1, 'steel', 50, 'deposit', 50)`,
          [p.id],
        );
        expect((await send(tab, { vaultOp: op('withdraw', '50', { resource: 'steel' }) })).status).toBe(200);
      });

      it('отметка идёт за партией: автосейвы, копия, прежняя версия, другая игра, вход заново', async () => {
        const { first, tab } = await duplicated();
        await send(tab);
        await refused(tab);

        // Копия из вкладки и версия из истории.
        const copy = (await put(tab.p, {
          saveType: 'manual', name: 'моя', slotId: tab.p.slotId, writerId: 'вкладка-1', vaultSeq: 0, fileRun: tab.fileRun, data: tab.data,
        })).body.save;
        await openIn(tab, (await manual(tab.p, 'пустая', 0, { data: party('10'), vaultSeq: 0, fileRun: null })).body.save.id);
        expect(tab.fileRun).toBeNull();
        const version = (await call(tab.p, 'GET', `/api/saves/${tab.saveId}/history`)).body.history[0];
        const restored = (await call(tab.p, 'POST', `/api/saves/history/${version.id}/restore`)).body.save;
        for (const id of [copy.id, restored.id]) {
          await openIn(tab, id);
          await refused(tab);
        }

        // Ушли в первую игру и вернулись.
        await call(tab.p, 'POST', `/api/slots/${first.p.slotId}/switch`);
        await call(tab.p, 'POST', `/api/slots/${tab.p.slotId}/switch`);
        const loaded = (await call(tab.p, 'GET', '/api/saves/latest/manual')).body;
        expect(loaded.working).toMatchObject({ saveId: tab.saveId, fileRun: { prestiges: 3, ascensions: 0 } });
        await refused(tab);
      });

      it('две вкладки: «Играть здесь» отметку не смывает, а чистой партии не навязывает', async () => {
        const { tab } = await duplicated();
        const clean = (await manual(tab.p, 'чистая', 0, { data: party('10', '200'), vaultSeq: 0, fileRun: null })).body.save;
        const second = { p: tab.p };
        await openIn(second, clean.id, 'вкладка-2');
        // Первая вкладка всё ещё держит партию из файла и забирает строку себе.
        expect((await deposit(tab, { baseRevision: second.baseRevision, takeover: true })).body.error).toBe('FILE_RUN_DEPOSIT');
        expect((await send(tab, { baseRevision: second.baseRevision, takeover: true })).body.save.fileRun).toEqual({ prestiges: 3, ascensions: 0 });
        await refused(tab);
        // А чистая вкладка, забрав строку обратно, вносит своё.
        expect((await send(second, { baseRevision: tab.baseRevision, takeover: true, writerId: 'вкладка-2' })).body.save.fileRun).toBeNull();
        expect((await deposit(second, { writerId: 'вкладка-2' })).status).toBe(200);
      });

      it('добавленная, но не открытая партия из файла не открывается сама при следующем входе', async () => {
        const tab = await newTab('10');
        await importFile(tab, run('5000', '900'), null);
        const loaded = (await call(tab.p, 'GET', '/api/saves/latest/manual')).body;
        expect([loaded.save.id, loaded.save.fileRun]).toEqual([tab.saveId, null]);
      });

      it('файл из этой партии помнит отметку и в своей игре, и в третьей', async () => {
        const { tab } = await duplicated();
        const own = (await importFile(tab, tab.data, { slotId: tab.p.slotId, seq: 0, fileRun: tab.fileRun })).body.save;
        expect(own.fileRun).toEqual({ prestiges: 3, ascensions: 0 });
        const third = { p: { ...tab.p, slotId: (await call(tab.p, 'POST', '/api/slots', { name: 'Третья' })).body.slot.id } };
        expect((await importFile(third, tab.data, { slotId: tab.p.slotId, seq: 0 })).body.save.fileRun).not.toBeNull();
        expect((await importFile(third, tab.data, null)).body.save.fileRun).not.toBeNull();
      });

      it('файл своей же игры открывается без отметки, и своё вносится', async () => {
        const tab = await newTab('1000', '300');
        const copy = (await importFile(tab, run('1000', '300'), { slotId: tab.p.slotId, seq: 0 })).body.save;
        expect(copy.fileRun).toBeNull();
        await openIn(tab, copy.id);
        expect((await deposit(tab)).status).toBe(200);
        // И не удваивается: тот же файл ещё раз — и сейф возвращается к его моменту.
        await openIn(tab, copy.id);
        expect([await savedIn(tab.p.slotId, 'steel'), await inVault(tab.p.id, 'steel')]).toEqual(['300', 0]);
      });

      it('снимает отметку престиж или вознесение, а выход из песочницы — нет', async () => {
        const { tab } = await duplicated();
        tab.data = { ...run('1000', '100'), maps: { currentMapId: 'map_crash_site' } };
        await refused(tab);
        // Взнос может приехать вместе с первой записью нового забега.
        tab.data = run('1000', '100', 4);
        const done = await deposit(tab);
        expect([done.status, done.body.save.fileRun, await inVault(tab.p.id, 'steel')]).toEqual([200, null, 100]);
        // Обратно — версия «до престижа», и отметка при ней.
        const before = (await call(tab.p, 'GET', `/api/saves/${tab.saveId}/history`)).body.history[0];
        expect(before.reason).toBe('prestige');
        const restored = (await call(tab.p, 'POST', `/api/saves/history/${before.id}/restore`)).body.save;
        await openIn(tab, restored.id);
        await refused(tab);
        tab.data = run('1000', '0', 0, 1);
        expect((await send(tab)).body.save.fileRun).toBeNull();
      });

      it('вкладка прежней сборки: чужой файл не кладёт, отметку не теряет', async () => {
        const { tab } = await duplicated();
        const old = await manual(tab.p, 'Импорт 25.12.2026, 19:21:39', 0, { data: run('5000', '900'), vaultSeq: 0 });
        expect([old.status, old.body.error]).toEqual([400, 'CLIENT_OUTDATED']);
        expect((await deposit(tab, { fileRun: undefined })).body.error).toBe('FILE_RUN_DEPOSIT');
        const copy = (await manual(tab.p, 'копия', 0, { data: tab.data, vaultSeq: 0 })).body.save;
        expect(copy.fileRun).toEqual({ prestiges: 3, ascensions: 0 });
      });
    });

    describe('переход со старой сборки', () => {
      /** Вывод, начатый старым клиентом: из сейфа списан, заявка ждёт. */
      const oldWithdrawal = async (playerId, amount = '300') =>
        (await db.query(`INSERT INTO market_withdrawals (player_id, resource, amount, status) VALUES ($1, $2, $3, 'pending') RETURNING id`, [
          playerId, CREDITS, amount,
        ])).rows[0].id;

      it('незавершённый вывод приходит вместе с сейвом один раз, сколько бы раз его ни просили', async () => {
        const tab = await newTab();
        const id = await oldWithdrawal(tab.p.id);
        const pending = (await call(tab.p, 'GET', `/api/market/vault/pending?slotId=${tab.p.slotId}`)).body;
        expect(pending).toMatchObject({ slots: 1, otherSavedAt: null, withdrawals: [{ id }] });
        expect((await write({ ...tab }, { vaultOp: op('claim', '999', { id }) })).body.error).toBe('WITHDRAWAL_NOT_PENDING');
        const vaultOp = op('claim', '300', { id });
        const before = { ...tab };
        expect((await write(tab, { vaultOp })).status).toBe(200);
        expect((await write({ ...before }, { vaultOp })).status).toBe(200);
        expect([await savedIn(tab.p.slotId), await inVault(tab.p.id)]).toEqual(['1300', 0]);
        expect((await call(tab.p, 'GET', '/api/market/vault/pending')).body.withdrawals).toEqual([]);
        expect((await call(tab.p, 'POST', `/api/market/vault/withdraw/${id}/confirm`, {})).body.alreadyApplied).toBe(true);
      });

      it('получить вывод и подтвердить его старым способом сразу — начислен не больше одного раза', async () => {
        const tab = await newTab();
        const id = await oldWithdrawal(tab.p.id);
        const [claimed, confirmed] = await Promise.all([
          write(tab, { vaultOp: op('claim', '300', { id }) }),
          call(tab.p, 'POST', `/api/market/vault/withdraw/${id}/confirm`, {}),
        ]);
        expect(claimed.status === 200).toBe(confirmed.body.alreadyApplied === true);
        expect(await savedIn(tab.p.slotId)).toBe(claimed.status === 200 ? '1300' : '1000');
      });

      it('время других игр видно, когда выводы есть', async () => {
        const tab = await newTab();
        await oldWithdrawal(tab.p.id);
        const second = (await call(tab.p, 'POST', '/api/slots', { name: 'Вторая' })).body.slot.id;
        const { body } = await call(tab.p, 'GET', `/api/market/vault/pending?slotId=${second}`);
        expect(body.slots).toBe(2);
        expect(Math.abs(body.otherSavedAt - Date.now())).toBeLessThan(60_000);
      });

      it('прежние запросы ввода и вывода отклоняются с просьбой обновить страницу и ничего не меняют', async () => {
        const tab = await newTab();
        await write(tab, { vaultOp: op('deposit', '100') });
        for (const path of ['deposit', 'withdraw']) {
          const reply = await call(tab.p, 'POST', `/api/market/vault/${path}`, { resource: CREDITS, amount: '10' });
          expect([reply.status, reply.body.ok, reply.body.error]).toEqual([409, false, 'CLIENT_OUTDATED']);
          expect(reply.body.message).toContain('Обновите страницу');
        }
        expect(await inVault(tab.p.id)).toBe(100);
        expect((await db.query('SELECT 1 FROM market_withdrawals WHERE player_id = $1', [tab.p.id])).rowCount).toBe(0);
      });

      it('вкладка без номера операции пишет дальше, но не поверх операции по «Играть здесь»', async () => {
        const a = await newTab();
        const noSeq = { vaultSeq: undefined };
        expect((await write(a, noSeq)).status).toBe(200);
        await write(a, { vaultOp: op('deposit', '1000') });
        const taken = await write({ ...a, credits: '1000' }, { ...noSeq, takeover: true, writerId: 'вкладка-2' });
        expect([taken.status, taken.body.error]).toEqual([409, 'SAVE_VERSION_OLDER']);
        expect([await savedIn(a.p.slotId), await inVault(a.p.id)]).toEqual(['0', 1000]);
      });

      it('старая вкладка, сохранившись вручную, не возвращает внесённое ближайшим автосейвом', async () => {
        const p = await newPlayer();
        const old = oldTab(p);
        await old.save(100);
        const { saveId, revision: baseRevision } = old.known;
        const deposit = await auto(p, 0, { data: party('1000'), saveId, baseRevision, vaultSeq: 0, vaultOp: op('deposit', '1000') });
        expect(deposit.status).toBe(200);
        // Ручное сохранение старый клиент делал рабочим: следующий автосейв шёл уже «с него».
        await old.saveManual('контроль', 100);
        expect((await old.save(130)).status).toBe(409);
        expect([await savedIn(p.slotId), await inVault(p.id)]).toEqual(['0', 1000]);
      });
    });
  });

  it('обрыв соединения с базой посреди транзакции: 503, процесс жив', async () => {
    const p = await newPlayer();
    const save = (await auto(p, 1)).body.save;
    const holder = await db.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM game_slots WHERE id = $1 FOR UPDATE', [p.slotId]);
      const waiting = auto(p, 2, { saveId: save.id, baseRevision: save.revision });
      const killed = await waitFor(async () => {
        const { rows: found } = await db.query(
          'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE (SELECT pg_backend_pid()) <> pid AND $1 = ANY(pg_blocking_pids(pid))',
          [holder.processID]
        );
        return found.length;
      });
      expect(killed).toBe(1);
      expect((await waiting).status).toBe(503);
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
    expect(exit).toBeNull();
    expect(await dayOf(save.id)).toBe(1);
    expect((await auto(p, 3, { saveId: save.id, baseRevision: save.revision })).status).toBe(200);
  });

  it('сломанный старт оракула записан в лог и сервер не уронил', () => {
    expect(log).toContain('[AI Oracle] запуск не удался');
    expect(exit).toBeNull();
  });

  it('останавливается за пару секунд при открытых потоках и дописывает сейв', async () => {
    const p = await newPlayer();
    const save = (await auto(p, 1)).body.save;
    const stream = await fetch(`${base}/api/stream`, { headers: { Authorization: `Bearer ${p.token}` } });
    expect(stream.status).toBe(200);
    const holder = await db.connect();
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM game_slots WHERE id = $1 FOR UPDATE', [p.slotId]);
    const inFlight = auto(p, 2, { saveId: save.id, baseRevision: save.revision });
    await waitFor(async () =>
      (await db.query('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [holder.processID])).rowCount);
    const startedAt = Date.now();
    server.kill('SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 300));
    await holder.query('COMMIT');
    holder.release();
    expect((await inFlight).status).toBe(200);
    // Поток клиент не закрывает: именно на открытых SSE сервер и ждал аварийных 10 секунд.
    await waitFor(() => exit, 12_000);
    expect(exit).toEqual({ code: 0, signal: null });
    expect(Date.now() - startedAt).toBeLessThan(4_000);
    expect(await dayOf(save.id)).toBe(2);
    await stream.body.cancel().catch(() => {});
  }, 20_000);
});

async function waitFor(check, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('не дождались условия');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

function freePort() {
  return new Promise((resolve) => {
    const probe = http.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}
