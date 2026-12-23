/**
 * Подпланы списков производства на настоящей PostgreSQL (bigplan.md, пункт 37).
 *
 * Запускается только с явно заданной TEST_GUILD_DATABASE_URL (та же переменная, что у
 * интеграционных тестов гильдии и кредитов), таблицы — в отдельной схеме, которая удаляется в
 * конце. Без переменной набор пропускается: продовая база здесь не нужна и не должна трогаться.
 *
 * Проверяем то, что чистыми функциями не поймать: повторный initPlansTables не плодит внешних
 * ключей, чужой пункт нельзя сделать родителем, предел глубины держит сервер, а удаление пункта
 * уносит всю ветку подпланов.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import express from 'express';
import {
  initPlansTables,
  createPlansRoutes,
  MAX_PLANS_PER_USER,
  MAX_PLANS_WITH_ARCHIVE,
  MAX_SUBPLAN_DEPTH,
} from './plans.js';

const url = process.env.TEST_GUILD_DATABASE_URL;

describe.skipIf(!url)('Подпланы списков производства — PostgreSQL', () => {
  let admin, pool, server, base, alice, bob;
  const schema = `plans_test_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    /*
     * search_path ставим запросом на каждом соединении, а не стартовым параметром `options`:
     * не всякий сервер (и не всякий прокси перед ним) передаёт стартовые параметры дальше.
     */
    pool = new pg.Pool({ connectionString: url, max: 4 });
    pool.on('connect', (client) => {
      client.query(`SET search_path TO ${schema}`);
    });
    await pool.query('CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL)');
    await pool.query(
      'CREATE TABLE game_slots (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE)'
    );
    await initPlansTables(pool);
    // Второй старт сервера на той же базе — схема обязана остаться той же.
    await initPlansTables(pool);

    const app = express();
    app.use(express.json());
    const auth = (req, _res, next) => {
      req.userId = Number(req.get('Test-User'));
      next();
    };
    createPlansRoutes(app, pool, auth);
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${server.address().port}/api/plans`;
  }, 30000);

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
    if (admin) {
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    }
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE users RESTART IDENTITY CASCADE');
    alice = (await pool.query("INSERT INTO users (email) VALUES ('alice@test.invalid') RETURNING id")).rows[0].id;
    bob = (await pool.query("INSERT INTO users (email) VALUES ('bob@test.invalid') RETURNING id")).rows[0].id;
  });

  async function api(method, path, user, body) {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'Test-User': String(user) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  async function newPlan(user, title = 'Сделать: Пластик') {
    const { body } = await api('POST', '', user, { title, goalKind: 'resource', goalRef: 'plastic' });
    expect(body.ok, JSON.stringify(body)).toBe(true);
    return body.plan.id;
  }

  async function addItem(planId, user, item) {
    return api('POST', `/${planId}/items`, user, { items: [item] });
  }

  it('повторный initPlansTables не добавляет второй внешний ключ на родителя', async () => {
    const fks = await pool.query(
      `SELECT conname FROM pg_constraint
        WHERE conrelid = 'production_plan_items'::regclass AND contype = 'f'
          AND conkey = ARRAY[(SELECT attnum FROM pg_attribute
                               WHERE attrelid = 'production_plan_items'::regclass
                                 AND attname = 'parent_item_id')]::int2[]`
    );
    expect(fks.rows.map((r) => r.conname)).toEqual(['production_plan_items_parent_fk']);
  });

  it('подплан ложится под родителя и приходит обратно с parentItemId', async () => {
    const planId = await newPlan(alice);
    const root = await addItem(planId, alice, { kind: 'resource', refId: 'plastic', targetCount: 100 });
    expect(root.body.items[0].parentItemId).toBeNull();

    const child = await addItem(planId, alice, {
      kind: 'resource',
      refId: 'oil',
      parentItemId: root.body.items[0].id,
    });
    expect(child.status).toBe(200);
    expect(child.body.items[0]).toMatchObject({ refId: 'oil', parentItemId: root.body.items[0].id });

    const listed = await api('GET', '', alice);
    const items = listed.body.plans[0].items;
    expect(items.map((i) => [i.refId, i.parentItemId])).toEqual([
      ['plastic', null],
      ['oil', root.body.items[0].id],
    ]);

    // PATCH отдаёт ту же форму пункта — родитель не теряется при отметке «сделано».
    const patched = await api('PATCH', `/items/${child.body.items[0].id}`, alice, { done: true });
    expect(patched.body.item).toMatchObject({ done: true, parentItemId: root.body.items[0].id });
  });

  it('родитель из другого списка или чужой пункт не принимаются', async () => {
    const mine = await newPlan(alice);
    const other = await newPlan(alice, 'Другой список');
    const bobsPlan = await newPlan(bob, 'Список Боба');

    const inOther = await addItem(other, alice, { kind: 'resource', refId: 'steel' });
    const bobsItem = await addItem(bobsPlan, bob, { kind: 'resource', refId: 'steel' });

    const crossPlan = await addItem(mine, alice, {
      kind: 'resource',
      refId: 'ore',
      parentItemId: inOther.body.items[0].id,
    });
    expect(crossPlan).toMatchObject({ status: 404, body: { error: 'PARENT_NOT_FOUND' } });

    const foreign = await addItem(mine, alice, {
      kind: 'resource',
      refId: 'ore',
      parentItemId: bobsItem.body.items[0].id,
    });
    expect(foreign).toMatchObject({ status: 404, body: { error: 'PARENT_NOT_FOUND' } });

    // И в чужой список через его пункт не пролезть: сначала срабатывает проверка владельца.
    const intoBobs = await addItem(bobsPlan, alice, {
      kind: 'resource',
      refId: 'ore',
      parentItemId: bobsItem.body.items[0].id,
    });
    expect(intoBobs).toMatchObject({ status: 404, body: { error: 'PLAN_NOT_FOUND' } });

    const total = await pool.query('SELECT COUNT(*)::int AS n FROM production_plan_items');
    expect(total.rows[0].n).toBe(2);
  });

  it('держит предел вложенности на сервере', async () => {
    const planId = await newPlan(alice);
    let parentId = null;
    // Корень плюс MAX_SUBPLAN_DEPTH уровней подпланов — всё это законно.
    for (let depth = 0; depth <= MAX_SUBPLAN_DEPTH; depth += 1) {
      const res = await addItem(planId, alice, { kind: 'resource', refId: `r${depth}`, parentItemId: parentId });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      parentId = res.body.items[0].id;
    }

    const tooDeep = await addItem(planId, alice, { kind: 'resource', refId: 'deeper', parentItemId: parentId });
    expect(tooDeep).toMatchObject({ status: 409, body: { error: 'TOO_DEEP', limit: MAX_SUBPLAN_DEPTH } });
  });

  it('удаление пункта уносит всю ветку подпланов, соседние ветки остаются', async () => {
    const planId = await newPlan(alice);
    const plastic = (await addItem(planId, alice, { kind: 'resource', refId: 'plastic' })).body.items[0];
    const oil = (await addItem(planId, alice, { kind: 'resource', refId: 'oil', parentItemId: plastic.id })).body.items[0];
    await addItem(planId, alice, { kind: 'resource', refId: 'steel', parentItemId: oil.id });
    const glass = (await addItem(planId, alice, { kind: 'resource', refId: 'glass' })).body.items[0];

    const removed = await api('DELETE', `/items/${oil.id}`, alice);
    expect(removed.body.ok).toBe(true);

    const left = await pool.query('SELECT ref_id FROM production_plan_items ORDER BY id');
    expect(left.rows.map((r) => r.ref_id)).toEqual(['plastic', 'glass']);

    // Удаление корня — и дальше вниз, вместе со всем, что под ним.
    await api('DELETE', `/items/${plastic.id}`, alice);
    const afterRoot = await pool.query('SELECT id FROM production_plan_items');
    expect(afterRoot.rows.map((r) => r.id)).toEqual([glass.id]);
  });

  /** Аудит 12.2026, п. 191: архив и чужие партии места в списке не занимают. */
  it('лимит считает только действующие списки открытого слота', async () => {
    const slot = async () =>
      (await pool.query('INSERT INTO game_slots (user_id) VALUES ($1) RETURNING id', [alice])).rows[0].id;
    const [first, second] = [await slot(), await slot()];
    const fill = (slotId, count, archived) =>
      pool.query(
        `INSERT INTO production_plans (user_id, slot_id, title, archived, sort_order)
         SELECT $1, $2, 'список ' || n, $4, n FROM generate_series(1, $3::int) n`,
        [alice, slotId, count, archived]
      );
    const create = (slotId) => api('POST', '', alice, { title: 'Ещё один', slotId });

    await fill(first, MAX_PLANS_PER_USER, true);
    await fill(first, MAX_PLANS_PER_USER - 1, false);
    expect((await create(first)).status).toBe(200);
    expect((await create(first)).body.error).toBe('TOO_MANY_PLANS');
    // Вторая партия той же переполненностью не страдает.
    expect((await create(second)).status).toBe(200);

    // Новый список виден и за шестьюдесятью архивными.
    const list = await api('GET', `?slotId=${first}`, alice);
    expect(list.body.plans.some((p) => p.title === 'Ещё один')).toBe(true);

    await fill(second, MAX_PLANS_WITH_ARCHIVE, true);
    expect((await create(second)).body.error).toBe('TOO_MANY_ARCHIVED');
  });
});
