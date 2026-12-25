/**
 * Сводка партии для окна «Сохранения» (bigplan 73).
 *
 * Глава обязана совпасть с той, что игрок видит в самой игре: правило живёт на клиенте (storyPrestigeOf), а считает
 * её здесь сервер — первая часть сверяет обе стороны. Вторая ходит в базу (TEST_GUILD_DATABASE_URL, своя схема).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import pg from 'pg';
import { CHAPTER_OF, COPIES_LIMIT, LAST_CHAPTER, TECH_CHAPTER, createSaveSummaryRoutes, describeSummary } from './save-summary.js';
import { CHAPTERS, SECTION_CHAPTER, currentChapter, storyPrestigeOf } from '../src/core/constants/chapters.ts';
import { TECHNOLOGIES } from '../src/core/constants/technologies.ts';
import { SANDBOX_MAP_ID } from '../src/core/constants/maps.ts';

describe('правила главы — те же, что у клиента', () => {
  it('разделы и эры технологий открываются с тех же престижей', () => {
    for (const [section, prestige] of Object.entries(CHAPTER_OF)) expect(SECTION_CHAPTER[section], section).toBe(prestige);
    expect(CHAPTERS.length).toBe(LAST_CHAPTER);
    const expected = Object.fromEntries(
      Object.values(TECHNOLOGIES)
        .map((t) => [t.id, CHAPTERS.find((c) => c.maxEra >= t.era)?.prestigeRequired ?? 0])
        .filter(([, prestige]) => prestige > 0),
    );
    expect(TECH_CHAPTER).toEqual(expected);
  });
});

/** Партия, как она лежит в сейве. */
const party = ({ prestiges = 0, ascensions = 0, ...rest } = {}) => ({
  saveVersion: 6,
  prestige: { prestigeCount: prestiges, availableQuantumPoints: 8 },
  ascension: { ascensionCount: ascensions },
  currency: { credits: '96543.21' },
  maps: { currentMapId: 'map_crash_site' },
  grid: { tiles: { '1,1': 'miner_mk1', '2,1': 'miner_mk1', '3,1': 'generator_mk1' } },
  stats: { contractsCompleted: 0 },
  culture: { currentLevel: 1 },
  politics: { activePolicies: [] },
  galaxies: { unlockedGalaxies: ['solar'], platforms: [] },
  fleet: { ships: [] },
  megastructures: { built: {} },
  research: { technologies: {} },
  ...rest,
});

const PARTIES = {
  новичок: party(),
  'третий забег': party({ prestiges: 2 }),
  'восемь престижей': party({ prestiges: 8 }),
  контракты: party({ stats: { contractsCompleted: 3 } }),
  культура: party({ culture: { currentLevel: 2 } }),
  политика: party({ politics: { activePolicies: ['p'] } }),
  галактики: party({ galaxies: { unlockedGalaxies: ['a', 'b'], platforms: [] } }),
  платформа: party({ galaxies: { unlockedGalaxies: ['a'], platforms: [{ id: 'p' }] } }),
  флот: party({ fleet: { ships: [{ id: 's' }] } }),
  мегаструктура: party({ megastructures: { built: { dyson: { active: true } } } }),
  'недостроенная мегаструктура': party({ megastructures: { built: { dyson: { active: false } } } }),
  'атом в первом забеге': party({ research: { technologies: { nuclear_power: true, spaceships: false } } }),
  // После вознесения улики не считаются: круг начинается с первой главы.
  'после вознесения': party({ ascensions: 1, stats: { contractsCompleted: 9 }, culture: { currentLevel: 5 } }),
};

const url = process.env.TEST_GUILD_DATABASE_URL;

describe.skipIf(!url)('маршруты сводки — PostgreSQL', () => {
  const schema = `save_summary_test_${process.pid}_${Date.now()}`;
  let db, server, base;

  beforeAll(async () => {
    db = new pg.Pool({ connectionString: url, max: 2, options: `-c search_path=${schema}` });
    await db.query(`CREATE SCHEMA ${schema}`);
    await db.query(`
      CREATE TABLE game_slots (id SERIAL PRIMARY KEY, user_id INT, last_played_at TIMESTAMPTZ, updated_at TIMESTAMPTZ DEFAULT NOW());
      CREATE TABLE game_save (id SERIAL PRIMARY KEY, user_id INT, slot_id INT, save_type TEXT, data JSONB, updated_at TIMESTAMPTZ DEFAULT NOW());
      CREATE TABLE game_save_history (id SERIAL PRIMARY KEY, user_id INT, save_id INT, data JSONB)`);
    const app = express();
    // Как настоящий authMiddleware: игрока называет сессия, а не запрос.
    const authMiddleware = (req, _res, next) => {
      req.userId = Number(req.headers['x-session-user']);
      next();
    };
    createSaveSummaryRoutes(app, { pool: db, authMiddleware });
    await new Promise((resolve) => (server = app.listen(0, '127.0.0.1', resolve)));
    base = `http://127.0.0.1:${server.address().port}/api/save-summary`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server?.close(resolve));
    await db?.query(`DROP SCHEMA ${schema} CASCADE`);
    await db?.end();
  });

  const slot = async (userId) => (await db.query('INSERT INTO game_slots (user_id) VALUES ($1) RETURNING id', [userId])).rows[0].id;
  const save = async (userId, slotId, type, data) =>
    (await db.query('INSERT INTO game_save (user_id, slot_id, save_type, data) VALUES ($1, $2, $3, $4) RETURNING id', [
      userId, slotId, type, JSON.stringify(data),
    ])).rows[0].id;
  const version = async (userId, saveId, data) =>
    (await db.query('INSERT INTO game_save_history (user_id, save_id, data) VALUES ($1, $2, $3) RETURNING id', [
      userId, saveId, JSON.stringify(data),
    ])).rows[0].id;
  const get = async (userId, path) => {
    const response = await fetch(base + path, { headers: { 'x-session-user': String(userId) } });
    return { status: response.status, body: await response.json() };
  };

  it('глава каждой партии совпадает с той, что считает игра', async () => {
    const mine = await slot(1);
    const ids = {};
    for (const [name, data] of Object.entries(PARTIES)) ids[name] = await version(1, await save(1, mine, 'manual', data), data);
    for (const [name, data] of Object.entries(PARTIES)) {
      const { rows } = await db.query('SELECT save_id FROM game_save_history WHERE id = $1', [ids[name]]);
      const { body } = await get(1, `/saves/${rows[0].save_id}/history`);
      expect(body.versions[ids[name]].chapter, name).toBe(currentChapter(storyPrestigeOf(data)).number);
    }
  });

  it('отдаёт готовые числа: здания, кредиты, QP — и ничего из самого сейва', async () => {
    const mine = await slot(2);
    const id = await save(2, mine, 'manual', party({ prestiges: 2 }));
    const { body } = await get(2, `/slots/${mine}`);
    expect(body.copies).toEqual({ [id]: { chapter: 3, buildings: 3, credits: '96543.21', qp: 8, playedSeconds: null, sandbox: false } });
  });

  it('другие игры — по их последней записанной партии, нынешняя в список не входит', async () => {
    const [mine, other, empty] = [await slot(3), await slot(3), await slot(3)];
    await save(3, mine, 'auto', party());
    await save(3, other, 'auto', party({ prestiges: 5, maps: { currentMapId: SANDBOX_MAP_ID } }));
    await save(3, other, 'manual', party());
    const { body } = await get(3, `/slots/${mine}`);
    expect(Object.keys(body.games)).toEqual([String(other)]);
    expect(body.games[other]).toMatchObject({ chapter: 6, sandbox: true });
    expect(body.games[empty]).toBeUndefined();
  });

  it('одна партия — для спора двух вкладок; чужая — 404 (bigplan 77)', async () => {
    const id = await save(8, await slot(8), 'auto', { ...party({ prestiges: 2 }), stats: { totalPlayTime: 7261.4 } });
    expect((await get(8, `/saves/${id}`)).body.party).toMatchObject({ chapter: 3, credits: '96543.21', playedSeconds: 7261 });
    expect(await get(9, `/saves/${id}`)).toMatchObject({ status: 404, body: { error: 'SAVE_NOT_FOUND' } });
  });

  it('чужое не отдаёт: 404, как у соседних маршрутов', async () => {
    const theirs = await slot(4);
    const id = await save(4, theirs, 'manual', party());
    await version(4, id, party());
    const mine = await slot(5);
    expect(await get(5, `/slots/${theirs}`)).toMatchObject({ status: 404, body: { ok: false, error: 'SLOT_NOT_FOUND' } });
    expect(await get(5, `/saves/${id}/history`)).toMatchObject({ status: 404, body: { ok: false, error: 'SAVE_NOT_FOUND' } });
    // И свой список не подмешивает чужих игр.
    expect((await get(5, `/slots/${mine}`)).body).toMatchObject({ games: {}, copies: {} });
    expect((await get(4, `/saves/${id}/history`)).status).toBe(200);
  });

  it('битый и старый сейв дают пустые места, а не отказ', async () => {
    const mine = await slot(6);
    const broken = [
      {},
      [],
      'строка',
      { saveVersion: 5, day: 3 },
      { prestige: 7, currency: [], grid: { tiles: [1, 2] }, politics: { activePolicies: 'x' }, research: null },
      { prestige: { prestigeCount: 'много' }, currency: { credits: 'сейв целиком'.repeat(50) }, fleet: { ships: {} } },
    ];
    const ids = [];
    for (const data of broken) ids.push(await save(6, mine, 'manual', data));
    const good = await save(6, mine, 'manual', party({ prestiges: 1 }));
    const { status, body } = await get(6, `/slots/${mine}`);
    expect(status).toBe(200);
    for (const id of ids) expect(body.copies[id]).toEqual({ chapter: null, buildings: null, credits: null, qp: null, playedSeconds: null, sandbox: false });
    expect(body.copies[good].chapter).toBe(2);
  });

  it('распаковывает не больше отведённого числа строк', async () => {
    const mine = await slot(7);
    let first;
    for (let i = 0; i < COPIES_LIMIT + 3; i++) first ??= await save(7, mine, 'manual', party());
    for (let i = 0; i < COPIES_LIMIT + 3; i++) await save(7, mine, 'manual', party());
    expect(Object.keys((await get(7, `/slots/${mine}`)).body.copies)).toHaveLength(COPIES_LIMIT);
    for (let i = 0; i < 5; i++) await version(7, first, party());
    expect(Object.keys((await get(7, `/saves/${first}/history?limit=3`)).body.versions)).toHaveLength(3);
    expect(Object.keys((await get(7, `/saves/${first}/history`)).body.versions)).toHaveLength(5);
  });

  it('негодный номер — отказ, а не ошибка базы', async () => {
    expect((await get(1, '/slots/abc')).status).toBe(400);
    expect((await get(1, '/saves/0/history')).status).toBe(400);
  });
});

it('кредиты уходят, только если это число', () => {
  const row = (credits) => describeSummary({ credits, technologies: [] }).credits;
  expect(row('1.5e+320')).toBe('1.5e+320');
  expect(row('<b>5</b>')).toBeNull();
  expect(row(null)).toBeNull();
});
