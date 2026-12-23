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

  it('GET working и latest/manual называют рабочий сейв', async () => {
    const p = await newPlayer();
    expect((await call(p, 'GET', `/api/saves/working?slotId=${p.slotId}`)).body).toEqual({ ok: true, working: null });
    const copy = (await manual(p, 'Старт', 1)).body.save;
    expect((await call(p, 'GET', '/api/saves/latest/manual')).body).toMatchObject({ save: { id: copy.id }, working: null });
    const working = (await auto(p, 2)).body.save;
    const latest = (await call(p, 'GET', '/api/saves/latest/manual')).body;
    expect(latest.save.id).toBe(working.id);
    expect(latest.working).toEqual({ saveId: working.id, revision: 1, writerId: 'вкладка-1' });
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
    expect((await history(working.id))[0]).toMatchObject({ reason: 'takeover', data: { day: 1 } });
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
    expect((await history(save.id)).map((h) => [h.reason, h.data.day])).toEqual([['autosave', 1], ['takeover', 3]]);
    await db.query(`UPDATE game_save_history SET created_at = created_at - INTERVAL '61 minutes' WHERE save_id = $1`, [save.id]);
    await next(5);
    expect((await history(save.id)).map((h) => h.data.day)).toEqual([1, 3, 4]);

    const list = (await call(p, 'GET', `/api/saves/${save.id}/history`)).body.history;
    expect(list.map((h) => h.reason)).toEqual(['autosave', 'takeover', 'autosave']);
    expect(list[0]).not.toHaveProperty('data');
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
    expect(kept.days).toBe(14);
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
