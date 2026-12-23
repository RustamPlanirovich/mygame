/**
 * Конфликт версий сейва (bigplan 30.3; аудит 12.2026, п. 11).
 *
 * История вопроса. Сначала на 409 клиент перезагружал состояние из БД — и терял СВОЁ, сделанное с
 * последнего автосохранения. Потом повторял запись поверх версии, которую назвал сервер, — и терял
 * ЧУЖОЕ: вкладка, забытая на компьютере, затирала вечер, сыгранный на телефоне.
 *
 * Теперь записи подписаны. Своя (ответ потерялся по дороге) — берём версию и повторяем молча.
 * Чужая — вкладка перестаёт писать, а выбирает игрок; отвергнутая версия уходит в историю.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSaveServer, createFakeStorage, type FakeRow } from './testing/fakeSaveServer';
import { openTab, type GameTab } from './testing/gameTab';

let server: ReturnType<typeof createFakeSaveServer>;
let row: FakeRow;
const credits = () => Number(row.data.currency.credits);

beforeEach(async () => {
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  vi.stubGlobal('localStorage', createFakeStorage({ authToken: 'test-token' }));
  server = createFakeSaveServer();
  vi.stubGlobal('fetch', server.fetch);
  const first = await openTab();
  await first.load();
  first.setCredits(5000);
  await first.save();
  row = server.state.rows[0];
  server.state.puts = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const storedKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));

const openLoaded = async (): Promise<GameTab> => {
  const tab = await openTab();
  expect(await tab.load()).toMatchObject({ ok: true });
  return tab;
};

describe('своя потерянная запись', () => {
  it('ответ не дошёл — следующая запись проходит молча и без перезагрузки состояния', async () => {
    const tab = await openLoaded();
    tab.setCredits(6000);
    server.fail('PUT /api/saves', 'lost');
    expect(await tab.save()).toMatchObject({ ok: false, error: 'NETWORK', retry: true });
    tab.setCredits(7000);
    expect(await tab.save()).toEqual({ ok: true });
    expect(credits()).toBe(7000);
    expect(tab.credits()).toBe(7000);
    expect(tab.session().halt).toBeNull();
  });

  it('потерялся ответ на самую первую запись слота — вторая строка не появляется', async () => {
    server.state.rows = [];
    const tab = await openLoaded();
    server.fail('PUT /api/saves', 'lost');
    await tab.save();
    expect(await tab.save()).toEqual({ ok: true });
    expect(server.state.rows).toHaveLength(1);
  });
});

describe('две вкладки одной партии', () => {
  it('отставшая вкладка не пишет поверх и не повторяет запись', async () => {
    const old = await openLoaded();
    const active = await openLoaded();
    expect(old.writerId()).not.toBe(active.writerId());
    active.setCredits(9000);
    await active.save();

    old.setCredits(100);
    server.state.puts = [];
    expect(await old.save()).toMatchObject({ ok: false, error: 'SAVE_HALTED' });
    expect(server.state.puts).toHaveLength(1);
    expect(credits()).toBe(9000);
    expect(old.session().halt).toMatchObject({ kind: 'foreign', revision: row.revision });
    // Состояние на экране остаётся при игроке: решать ему.
    expect(old.credits()).toBe(100);

    // Пока он думает — ни автосейва, ни снимка, который потом воскресил бы отставшую базу.
    await old.save('timer');
    expect(old.snapshot()).toBe(false);
    expect(server.state.puts).toHaveLength(1);
  });

  it('«Играть здесь» — своя версия на сервере, чужая в истории, другая вкладка узнаёт об этом', async () => {
    const mine = await openLoaded();
    const other = await openLoaded();
    other.setCredits(9000);
    await other.save();
    mine.setCredits(100);
    await mine.save();

    await mine.actions.playHere();
    expect(credits()).toBe(100);
    expect(Number(server.state.history[0].data.currency.credits)).toBe(9000);
    // Просьба «в историю» — на одну удачную запись, а не навсегда.
    await mine.save();
    expect(server.state.history).toHaveLength(1);

    expect(await other.save()).toMatchObject({ error: 'SAVE_HALTED' });
    expect(credits()).toBe(100);
  });

  it('пока игрок думал, та вкладка записалась ещё раз — «Играть здесь» всё равно срабатывает', async () => {
    const mine = await openLoaded();
    const other = await openLoaded();
    await other.save();
    mine.setCredits(100);
    await mine.save();
    other.setCredits(9500);
    await other.save();

    await mine.actions.playHere();
    expect(mine.session().halt).toBeNull();
    expect(credits()).toBe(100);
    expect(Number(server.state.history[0].data.currency.credits)).toBe(9500);
  });

  it('«Играть здесь» при обрыве связи: просьба «в историю» не теряется до удачной записи', async () => {
    const mine = await openLoaded();
    const other = await openLoaded();
    other.setCredits(9000);
    await other.save();
    await mine.save();
    server.fail('PUT /api/saves', 'offline');
    await mine.actions.playHere();
    expect(server.state.history).toHaveLength(0);
    await mine.save('timer');
    expect(Number(server.state.history[0].data.currency.credits)).toBe(9000);
  });

  it('правка администратора — тоже чужая запись', async () => {
    const tab = await openLoaded();
    Object.assign(row, { revision: row.revision + 1, writerId: null });
    expect(await tab.save()).toMatchObject({ error: 'SAVE_HALTED' });
  });
});

describe('сбои записи', () => {
  it('обрыв сети: снимок в браузере, повтор проходит, индикатор гаснет', async () => {
    const tab = await openLoaded();
    tab.setCredits(6000);
    server.fail('PUT /api/saves', 'offline', { status: 503 });
    expect(await tab.save('timer')).toMatchObject({ ok: false, retry: true });
    expect(tab.session().failingSince).not.toBeNull();
    // Закрой игрок вкладку сейчас — партия возьмётся отсюда.
    expect(storedKeys()).toContain('saveSnapshot.v1.1.1');
    expect(await tab.save('timer')).toMatchObject({ ok: false, retry: true });
    expect(await tab.save('timer')).toEqual({ ok: true });
    expect(tab.session()).toMatchObject({ failingSince: null, lastError: null });
    expect(credits()).toBe(6000);
    expect(storedKeys()).toEqual(['authToken']);
  });

  it('вход истёк — партия остаётся, после нового входа запись проходит', async () => {
    const tab = await openLoaded();
    tab.setCredits(6000);
    server.state.token = 'новый';
    expect(await tab.save()).toMatchObject({ ok: false, error: 'NOT_AUTHENTICATED' });
    expect(tab.session()).toMatchObject({ authLost: true, loaded: true, halt: null });
    localStorage.setItem('authToken', 'новый');
    expect(await tab.save()).toEqual({ ok: true });
    expect(tab.session().authLost).toBe(false);
    expect(credits()).toBe(6000);
  });

  it('отказ навсегда (сейв слишком большой) — игроку говорят один раз, а не каждые полминуты', async () => {
    const tab = await openLoaded();
    const notify = vi.fn();
    tab.store.setState({ addNotification: notify });
    server.fail('PUT /api/saves', { status: 413, error: 'PAYLOAD_TOO_LARGE' }, { status: 413, error: 'PAYLOAD_TOO_LARGE' });
    expect(await tab.save('timer')).toMatchObject({ ok: false, retry: false });
    await tab.save('timer');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('старая сборка поверх новой не пишет (п. 120)', async () => {
    const tab = await openLoaded();
    row.data = { ...row.data, saveVersion: 9999 };
    expect(await tab.save()).toMatchObject({ error: 'SAVE_HALTED' });
    expect(tab.session().halt?.kind).toBe('old-client');
    expect(row.data.saveVersion).toBe(9999);
  });
});
