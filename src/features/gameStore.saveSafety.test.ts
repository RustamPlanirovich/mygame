/**
 * Игрок не теряет базу (аудит 12.2026, п. 10, 12, 13, 17, 21–24, 116–120).
 *
 * Сценарии — таблица «Проверка на бумаге» из отчёта о сохранениях, на настоящем сторе и сервере в
 * памяти. Главный вопрос каждого: что в итоге лежит на сервере.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSaveServer, createFakeStorage } from './testing/fakeSaveServer';
import { openTab, setVisibility, settle, type GameTab } from './testing/gameTab';

let server: ReturnType<typeof createFakeSaveServer>;
/** Сейв развитой базы: 5000 кредитов против стартовых. */
let saved: Record<string, any>;
const yes = async () => true;
/** Версия из списка истории: у поддельного сервера номер — порядковый. */
const version = (id: number) => ({ id, savedAt: '2026-12-23T10:00:00.000Z' });
const creditsOf = (row: { data: any } | null | undefined) => Number(row?.data.currency.credits);

const useServer = (options?: Parameters<typeof createFakeSaveServer>[0]) => {
  server = createFakeSaveServer(options);
  vi.stubGlobal('fetch', server.fetch);
};

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('localStorage', createFakeStorage({ authToken: 'test-token' }));
  useServer();
  const maker = await openTab();
  maker.setCredits(5000);
  const { buildSavePayload } = await import('./gameStore');
  saved = JSON.parse(JSON.stringify(buildSavePayload()));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('до загрузки сейва не пишется ничего', () => {
  it('ни одна причина записи не отправляет стартовую базу', async () => {
    server.addRow({ data: saved });
    const tab = await openTab();
    for (const reason of ['timer', 'hide', 'action', 'leave'] as const) {
      expect(await tab.save(reason)).toMatchObject({ ok: false, error: 'NOT_LOADED' });
    }
    expect(await tab.game().saveGameManual('контроль')).toMatchObject({ ok: false, error: 'NOT_LOADED' });
    expect(tab.snapshot()).toBe(false);
    expect(server.state.puts).toHaveLength(0);
    expect(creditsOf(server.state.rows[0])).toBe(5000);
  });

  it('новая игра без сохранений открывается и по обычному ответу, и по 404 прежнего сервера', async () => {
    for (const old of [false, true]) {
      server.state.old = old;
      const tab = await openTab();
      expect(await tab.load()).toMatchObject({ ok: true });
    }
  });

  it('вкладку скрыли, пока сейв едет: запись не уходит, база цела', async () => {
    server.addRow({ data: saved });
    const release = server.hold('GET /api/saves/latest/manual');
    const tab = await openTab();
    const loading = tab.load();
    expect(await tab.save('hide')).toMatchObject({ ok: false, error: 'NOT_LOADED' });
    release();
    expect(await loading).toMatchObject({ ok: true });
    expect(server.state.puts).toHaveLength(0);
    expect(tab.credits()).toBe(5000);
  });

  it('загрузка не удалась (500, обрыв, 404 прокси) — вкладка молчит, «Повторить» открывает базу', async () => {
    server.addRow({ data: saved });
    server.fail('GET /api/saves/latest/manual', { status: 500, error: 'INTERNAL' }, 'offline', { status: 404 });
    const tab = await openTab();
    for (let i = 0; i < 3; i++) {
      expect((await tab.load()).ok).toBe(false);
      expect(tab.session().loadError).toBeTruthy();
      expect(await tab.save()).toMatchObject({ error: 'NOT_LOADED' });
    }
    expect(await tab.load()).toMatchObject({ ok: true });
    expect(tab.session().loadError).toBeNull();
    expect(tab.credits()).toBe(5000);
    expect(server.state.puts).toHaveLength(0);
  });

  it('исключение посреди загрузки — запись закрыта, строка цела, «Повторить» работает', async () => {
    const row = server.addRow({ data: saved });
    const tab = await openTab();
    const off = tab.store.subscribe(() => {
      throw new Error('сбой посреди set');
    });
    expect(await tab.load()).toMatchObject({ ok: false, error: 'SAVE_BROKEN' });
    off();
    tab.setCredits(0);
    // Слот известен (из него открывают копии), а строка и версия — ещё нет.
    expect(tab.session()).toMatchObject({ loaded: false, slotId: 1, saveId: null, revision: null, loadError: 'SAVE_BROKEN' });
    expect(await tab.save()).toMatchObject({ ok: false, error: 'NOT_LOADED' });
    expect(creditsOf(row)).toBe(5000);
    expect(await tab.load()).toMatchObject({ ok: true });
    expect(tab.credits()).toBe(5000);
  });
});

describe('сейв на сервере не читается', () => {
  /** Применение падает: так ведёт себя загрузчик на сейве, который не разобрать. */
  const breakLoading = (tab: GameTab) =>
    tab.store.subscribe(() => {
      throw new Error('SAVE_UNREADABLE');
    });

  it('F9 посреди игры: запись закрыта, экран «Повторить», а живая база возвращается из снимка', async () => {
    const row = server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    tab.setCredits(6000);
    const off = breakLoading(tab);
    expect(await tab.load()).toMatchObject({ ok: false, error: 'SAVE_BROKEN' });
    expect(tab.session()).toMatchObject({ loaded: false, loadError: 'SAVE_BROKEN' });
    expect(await tab.save()).toMatchObject({ error: 'NOT_LOADED' });
    expect(creditsOf(row)).toBe(5000);
    off();
    expect(await tab.load()).toMatchObject({ ok: true });
    expect(tab.credits()).toBe(6000);
  });

  it('с экрана «База не открылась» можно открыть копию, прежняя партия уходит в историю', async () => {
    const copy = server.addRow({ type: 'manual', data: saved });
    const working = server.addRow({ writerId: 'phone', revision: 7, data: { ...saved, currency: { ...saved.currency, credits: '100' } } });
    const tab = await openTab();
    const off = breakLoading(tab);
    await tab.load();
    off();
    expect(await tab.actions.openSaveCopy(copy.id, yes)).toEqual({ ok: true });
    expect(tab.session()).toMatchObject({ loaded: true, halt: null });
    expect(creditsOf(working)).toBe(5000);
    expect(creditsOf(server.state.history[0])).toBe(100);
  });
});

describe('новый игрок', () => {
  it('пустой слот — новая партия, первая запись создаёт строку, вторая пишет в неё же', async () => {
    const tab = await openTab();
    expect(await tab.load()).toMatchObject({ ok: true });
    tab.setCredits(77);
    expect(await tab.save()).toEqual({ ok: true });
    expect(await tab.save()).toEqual({ ok: true });
    expect(server.state.rows).toHaveLength(1);
    expect(server.state.rows[0]).toMatchObject({ type: 'auto', revision: 2 });
    expect(server.state.puts[0].slotId).toBe(1);
  });

  it('получает выдачу администратора без перезагрузки страницы (п. 24)', async () => {
    const tab = await openTab();
    await tab.load();
    const before = tab.credits();
    server.state.grants = [{ grantId: 'g1', slotId: null, deltas: { 'currency.credits': '500' }, createdAt: 1 }];
    await tab.game().drainPendingGrants();
    expect(tab.credits()).toBe(before + 500);
  });

  it('F9 до первой записи не начинает игру заново', async () => {
    const tab = await openTab();
    await tab.load();
    tab.setCredits(77);
    expect(await tab.load()).toMatchObject({ ok: false, error: 'NO_SAVES_FOR_SLOT' });
    expect(tab.credits()).toBe(77);
    expect(await tab.save()).toEqual({ ok: true });
  });

  it('нет ни одного слота — он заводится до первой записи (п. 119)', async () => {
    useServer({ slots: [], currentSlotId: null });
    const tab = await openTab();
    expect(await tab.load()).toMatchObject({ ok: true });
    expect(tab.session().slotId).toBe(server.state.currentSlotId);
    expect(await tab.save()).toEqual({ ok: true });
  });
});

describe('слоты', () => {
  it('соседняя вкладка переключила игру — эта пишет в свою', async () => {
    useServer({ slots: [1, 2], currentSlotId: 1 });
    const mine = server.addRow({ slotId: 1, data: saved });
    const other = server.addRow({ slotId: 2, data: { ...saved, currency: { ...saved.currency, credits: '9' } } });
    const tab = await openTab();
    await tab.load();
    server.state.currentSlotId = 2;
    tab.setCredits(6000);
    expect(await tab.save()).toEqual({ ok: true });
    expect(creditsOf(mine)).toBe(6000);
    expect(creditsOf(other)).toBe(9);
    // И F9 возвращает её собственную партию, а не соседнюю.
    expect(await tab.load()).toMatchObject({ ok: true });
    expect(tab.credits()).toBe(6000);
  });

  it('уход в другую игру: начатая запись доходит, а после ухода не пишется ничего', async () => {
    const row = server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    const release = server.hold('PUT /api/saves');
    const auto = tab.save('timer');
    tab.setCredits(6000);
    const leaving = tab.actions.keepProgressBeforeLeaving(async () => false);
    release();
    await auto;
    expect(await leaving).toBe(true);
    // Сделанное во время автосейва уехало отдельной записью, а не пропало с «уже пишем» (п. 22).
    expect(creditsOf(row)).toBe(6000);
    tab.closeSession();
    const puts = server.state.puts.length;
    expect(await tab.save()).toMatchObject({ error: 'NOT_LOADED' });
    expect(server.state.puts).toHaveLength(puts);
  });

  it('записать перед уходом не вышло — игрока спрашивают, «Остаться» оставляет', async () => {
    server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    server.fail('PUT /api/saves', 'offline');
    const confirm = vi.fn(async () => false);
    expect(await tab.actions.keepProgressBeforeLeaving(confirm)).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('слот удалили в другом месте — вкладка останавливается, а не пишет «в никуда»', async () => {
    useServer({ slots: [1, 2], currentSlotId: 1 });
    server.addRow({ slotId: 1, data: saved });
    const tab = await openTab();
    await tab.load();
    server.slots.delete(1);
    server.state.currentSlotId = 2;
    server.state.rows = [];
    expect(await tab.save()).toMatchObject({ error: 'SAVE_HALTED' });
    expect(tab.session().halt?.kind).toBe('slot-gone');
    expect(server.state.rows).toHaveLength(0);
  });
});

describe('ручные сохранения — отдельные копии (п. 21)', () => {
  it('автосейв после «Сохранить как» копию не трогает', async () => {
    const working = server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    const copy = await tab.game().saveGameManual('контроль');
    tab.setCredits(6000);
    await tab.save();
    expect(creditsOf(server.state.rows.find((r) => r.id === copy.save.id))).toBe(5000);
    expect(creditsOf(working)).toBe(6000);
  });

  it('последней по времени лежит копия — открываем её, а пишем в рабочую строку', async () => {
    const working = server.addRow({ data: { ...saved, currency: { ...saved.currency, credits: '100' } } });
    const copy = server.addRow({ type: 'manual', name: 'контроль', data: saved });
    const tab = await openTab();
    await tab.load();
    expect(tab.credits()).toBe(5000);
    tab.setCredits(6000);
    await tab.save();
    expect(creditsOf(copy)).toBe(5000);
    expect(creditsOf(working)).toBe(6000);
  });

  it('открыли копию — она сразу становится рабочей партией, прежняя уходит в историю', async () => {
    const copy = server.addRow({ type: 'manual', data: saved });
    const working = server.addRow({ data: { ...saved, currency: { ...saved.currency, credits: '100' } } });
    const tab = await openTab();
    await tab.load();
    expect(await tab.actions.openSaveCopy(copy.id, yes)).toEqual({ ok: true });
    expect(tab.credits()).toBe(5000);
    expect(creditsOf(working)).toBe(5000);
    expect(creditsOf(server.state.history[0])).toBe(100);
    expect(copy.revision).toBe(1);
  });

  it('партия на экране как копия не открывается: ни вопроса, ни записи; удержанная другой вкладкой — открывается', async () => {
    const working = server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    tab.setCredits(6000);
    expect(await tab.actions.openSaveCopy(working.id, yes)).toEqual({ ok: false, error: 'SAVE_ON_SCREEN' });
    expect(tab.credits()).toBe(6000);
    expect(server.state.puts).toHaveLength(0);
    expect(server.state.history).toHaveLength(0);

    // Партию продолжили на телефоне: в этой же строке теперь не то, что на экране.
    Object.assign(working, { writerId: 'phone', revision: working.revision + 1, data: { ...saved, currency: { ...saved.currency, credits: '9000' } } });
    await tab.save();
    expect(tab.session().halt).toMatchObject({ kind: 'foreign' });
    // Партия этой вкладки в ту строку уже не запишется — ложится копией, а не пропадает (bigplan 77).
    const opened = await tab.actions.openSaveCopy(working.id, yes);
    expect(opened).toEqual({ ok: true, partyKeptAs: expect.stringMatching(/^С этой вкладки, /) });
    expect(tab.credits()).toBe(9000);
    expect(creditsOf(server.state.rows.find((r) => r.type === 'manual'))).toBe(6000);
  });

  it('прежняя версия открывается одним шагом: партия возвращается, нынешняя — в истории, лишней копии нет', async () => {
    const working = server.addRow({ data: saved });
    server.state.history.push({ ...working, data: { ...saved, currency: { ...saved.currency, credits: '100' } } });
    const tab = await openTab();
    await tab.load();
    tab.setCredits(6000);
    expect(await tab.actions.openSaveVersion(version(1), yes)).toEqual({ ok: true });
    expect(tab.credits()).toBe(100);
    expect(server.state.rows).toEqual([working]);
    expect(creditsOf(working)).toBe(100);
    expect(creditsOf(server.state.history.at(-1))).toBe(6000);
  });

  it('версия не открылась — партия на экране прежняя, а версия осталась копией, и её имя названо', async () => {
    const working = server.addRow({ data: saved });
    server.state.history.push({ ...working, data: { ...saved, saveVersion: 99_999 } });
    const tab = await openTab();
    await tab.load();
    expect(await tab.actions.openSaveVersion(version(1), yes)).toMatchObject({ ok: false, keptAs: expect.stringMatching(/^Версия 23\.12 в /) });
    expect(tab.credits()).toBe(5000);
    expect(server.state.rows.filter((r) => r.type === 'manual')).toHaveLength(1);
    expect(await tab.actions.openSaveVersion(version(77), yes)).toMatchObject({ ok: false, error: 'HISTORY_NOT_FOUND' });
  });

  it('импортировали и отложили — при следующем входе открывается своя партия, а не файл', async () => {
    server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    const file = tab.actions.exportSaveText()!;
    tab.setCredits(6000);
    expect((await tab.actions.importSaveText(file)).ok).toBe(true);
    const again = await openTab();
    await again.load();
    expect(again.credits()).toBe(6000);
  });

  it('экспорт → импорт возвращает ту же базу отдельной копией (п. 23)', async () => {
    const working = server.addRow({ data: saved });
    const tab = await openTab();
    expect(tab.actions.exportSaveText()).toBeNull();
    await tab.load();
    const file = tab.actions.exportSaveText()!;
    tab.setCredits(1);
    await tab.save();
    const imported = await tab.actions.importSaveText(file);
    expect(imported.ok).toBe(true);
    expect(creditsOf(working)).toBe(1);
    await tab.actions.openSaveCopy((imported as { saveId: number }).saveId, yes);
    expect(tab.credits()).toBe(5000);

    // «Удалить ручные сохранения» убирает копии и не трогает партию.
    expect(await tab.actions.deleteManualCopies()).toEqual({ ok: true, deleted: 1 });
    expect(server.state.rows).toEqual([working]);
  });
});

describe('закрытие вкладки: локальный снимок (п. 17)', () => {
  /** Партия открыта, сделано ещё чуть-чуть, вкладку закрывают. */
  const playAndClose = async (credits = 6000): Promise<GameTab> => {
    const tab = await openTab();
    await tab.load();
    tab.setCredits(credits);
    await settle();
    expect(tab.snapshot()).toBe(true);
    return tab;
  };

  it('последние секунды возвращаются после F5 и сразу уходят на сервер', async () => {
    const row = server.addRow({ data: saved });
    await playAndClose();
    const again = await openTab();
    await again.load();
    expect(again.credits()).toBe(6000);
    await settle();
    expect(creditsOf(row)).toBe(6000);
    // Дальше источник — сервер: снимок своё отработал.
    const third = await openTab();
    await third.load();
    await settle();
    expect(row.revision).toBe(2);
  });

  it('запись при скрытии дошла без ответа — снимок того же автора применим', async () => {
    const row = server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    server.fail('PUT /api/saves', 'lost');
    await tab.save('hide');
    tab.setCredits(6500);
    await settle();
    tab.snapshot();
    expect(row.revision).toBe(2);
    const again = await openTab();
    await again.load();
    expect(again.credits()).toBe(6500);
  });

  it('с тех пор играли на телефоне — снимок не воскресает', async () => {
    const row = server.addRow({ data: saved });
    await playAndClose();
    Object.assign(row, { revision: 9, writerId: 'phone', data: { ...saved, currency: { ...saved.currency, credits: '8000' } } });
    const again = await openTab();
    await again.load();
    expect(again.credits()).toBe(8000);
  });

  it('другой аккаунт в том же браузере чужого снимка не видит', async () => {
    server.addRow({ data: saved });
    await playAndClose();
    const stranger = await openTab(2);
    await stranger.load();
    expect(stranger.credits()).toBe(5000);
  });

  it('новичок закрыл вкладку до первого автосейва — партия на месте', async () => {
    await playAndClose(77);
    expect(server.state.rows).toHaveLength(0);
    const again = await openTab();
    await again.load();
    expect(again.credits()).toBe(77);
    await settle();
    expect(server.state.rows).toHaveLength(1);
  });
});

describe('отсутствие', () => {
  const HOUR = 3600;

  it('начислено при входе один раз: после записи и F5 второй раз не приходит (п. 118, bigplan 77)', async () => {
    const then = Date.now() - HOUR * 1000;
    server.addRow({ data: { ...saved, savedAt: then, writtenAt: then } });
    const tab = await openTab();
    await tab.load();
    expect(tab.game().offlineMining?.creditedSeconds).toBe(HOUR);
    // Окно ещё открыто, а отсутствие уже оплачено — и в сейве об этом сказано честно.
    await tab.save('timer');
    const again = await openTab();
    await again.load();
    expect(again.game().offlineMining).toBeNull();
  });

  it('закрыли до первой записи — в следующий раз считается заново, с самого ухода', async () => {
    const then = Date.now() - HOUR * 1000;
    server.addRow({ data: { ...saved, savedAt: then, writtenAt: then } });
    for (let i = 0; i < 2; i++) {
      const tab = await openTab();
      await tab.load();
      expect(tab.game().offlineMining?.creditedSeconds).toBe(HOUR);
    }
  });

  it('сейв прежней сборки с непринятой добычей: долг оплачивается, а не пропадает', async () => {
    server.addRow({ data: { ...saved, savedAt: Date.now() - HOUR * 1000, writtenAt: Date.now() } });
    const tab = await openTab();
    await tab.load();
    expect(tab.game().offlineMining?.creditedSeconds).toBe(HOUR);
  });
});

describe('скрытая вкладка и возвращение (п. 13)', () => {
  it('по таймеру молчит, при скрытии — пишет', async () => {
    server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    setVisibility('hidden');
    expect(await tab.save('timer')).toMatchObject({ ok: false, error: 'HIDDEN' });
    expect(server.state.puts).toHaveLength(0);
    expect(await tab.save('hide')).toEqual({ ok: true });
  });

  it('пока вкладка спала, играли на телефоне: ни дохода, ни записи — вопрос', async () => {
    const row = server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    Object.assign(row, { revision: 5, writerId: 'phone' });
    await tab.actions.resumeAfterAway(3600_000);
    expect(tab.session().halt?.kind).toBe('foreign');
    expect(tab.game().offlineMining).toBeNull();
    expect(await tab.save()).toMatchObject({ error: 'SAVE_HALTED' });
    expect(row.revision).toBe(5);
  });

  it('никто не играл — доход за отсутствие начислен', async () => {
    server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    await tab.actions.resumeAfterAway(3600_000);
    expect(tab.session().halt).toBeNull();
    expect(tab.game().offlineMining?.creditedSeconds).toBe(3600);
  });
});

it('сейв новой сборки старая вкладка не открывает и не пишет (п. 120)', async () => {
  const row = server.addRow({ data: { ...saved, saveVersion: 9999 } });
  const tab = await openTab();
  expect(await tab.load()).toMatchObject({ ok: false, error: 'CLIENT_OUTDATED' });
  expect(await tab.save()).toMatchObject({ ok: false });
  expect(row.revision).toBe(1);
});

/*
 * Сделанное здесь не пропадает, когда строку держит другая вкладка (bigplan 77). Раньше «Открыть», «Выйти» и «Новая игра»
 * в такой вкладке теряли её партию: одни — молча, другие — обещая, что она сохранится.
 */
describe('вкладка, которую остановили', () => {
  /** Партию продолжили на телефоне, а здесь накопили 6000. */
  const halted = async () => {
    const working = server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    tab.setCredits(6000);
    Object.assign(working, { writerId: 'phone', revision: working.revision + 1 });
    await tab.save();
    expect(tab.session().halt).toMatchObject({ kind: 'foreign' });
    return { tab, working };
  };
  const copies = () => server.state.rows.filter((r) => r.type === 'manual');

  it('уход: предлагает копию, кладёт её и отпускает; «Остаться» не кладёт ничего', async () => {
    const { tab } = await halted();
    const asked: string[] = [];
    const answer = (agreed: boolean) => async (q: { title: string }) => (asked.push(q.title), agreed);
    expect(await tab.actions.keepProgressBeforeLeaving(answer(false))).toBe(false);
    expect(copies()).toHaveLength(0);
    expect(await tab.actions.keepProgressBeforeLeaving(answer(true))).toBe(true);
    expect(copies().map(creditsOf)).toEqual([6000]);
    expect(new Set(asked)).toEqual(new Set(['Партия открыта в другом месте']));
  });

  it('копия не легла — уйти можно, только согласившись потерять', async () => {
    const { tab } = await halted();
    server.fail('PUT /api/saves', { status: 413, error: 'PAYLOAD_TOO_LARGE' }, { status: 413, error: 'PAYLOAD_TOO_LARGE' });
    const answers = [true, false];
    const asked: string[] = [];
    expect(await tab.actions.keepProgressBeforeLeaving(async (q) => (asked.push(q.confirmText ?? ''), answers.shift()!))).toBe(false);
    expect(asked).toEqual(['Отложить копией и уйти', 'Уйти без сохранения']);
  });

  it('открытие копии: партия вкладки ложится рядом; передумал у вопроса о сейфе — лишней копии нет', async () => {
    const { tab } = await halted();
    const other = server.addRow({ type: 'manual', name: 'до вклада', data: saved, vaultSeq: 0 });
    // После копии в сейф внесли: её открытие спросит о возврате.
    server.state.vaultSeq.set(1, 1);
    server.state.vault.steel = 5;
    server.state.vaultOps.set('x', { kind: 'deposit', resource: 'steel', amount: '5', slotId: 1, vaultSeq: 1 });
    expect(await tab.actions.openSaveCopy(other.id, async () => false)).toEqual({ ok: false, error: 'CANCELLED' });
    expect(copies()).toEqual([other]);
    expect(await tab.actions.openSaveCopy(other.id, yes)).toMatchObject({ ok: true, partyKeptAs: expect.any(String) });
    expect(copies().map(creditsOf).sort()).toEqual([5000, 6000]);
  });

  it('две копии в одну минуту не спорят из-за имени', async () => {
    const { tab } = await halted();
    const first = await tab.actions.keepPartyAsCopy();
    const second = await tab.actions.keepPartyAsCopy();
    expect(first.ok && second.ok && second.name).toBe(`${first.ok && first.name} (2)`);
  });

  it('«Играть здесь»: пока игрок думал, там внесли в сейф — записи нет, вопрос задаётся снова', async () => {
    const { tab, working } = await halted();
    expect(tab.session().halt?.mustLoad).toBe(false);
    server.state.vaultSeq.set(1, 1);
    working.revision++;
    const puts = server.state.puts.length;
    await tab.actions.playHere();
    expect(tab.session().halt).toMatchObject({ kind: 'foreign', mustLoad: true, revision: working.revision });
    expect(server.state.puts).toHaveLength(puts);
  });
});

it('передумал открывать прежнюю версию — служебная копия убрана (bigplan 77)', async () => {
  const working = server.addRow({ data: saved, vaultSeq: 1 });
  server.state.vaultSeq.set(1, 1);
  server.state.vault.steel = 5;
  server.state.vaultOps.set('x', { kind: 'deposit', resource: 'steel', amount: '5', slotId: 1, vaultSeq: 1 });
  server.state.history.push({ ...working, vaultSeq: 0 });
  const tab = await openTab();
  await tab.load();
  expect(await tab.actions.openSaveVersion(version(1), async () => false)).toEqual({ ok: false, error: 'CANCELLED' });
  expect(server.state.rows).toEqual([working]);
});

describe('перезапуск забега (bigplan 77)', () => {
  it('станция записана перед сбросом, новый забег — сразу после, и прежняя лежит в истории', async () => {
    const working = server.addRow({ data: saved });
    const tab = await openTab();
    await tab.load();
    tab.setCredits(7777);
    const restart = vi.fn(() => tab.store.setState((s) => ({ prestige: { ...s.prestige, prestigeCount: 1 } })));
    // Второе нажатие, пока пишется первое, второго сброса не делает.
    await Promise.all([tab.actions.restartRun(restart), tab.actions.restartRun(restart)]);
    await settle();
    expect(restart).toHaveBeenCalledTimes(1);
    expect(creditsOf(server.state.history.at(-1))).toBe(7777);
    expect(working.data.prestige.prestigeCount).toBe(1);
  });
});

describe('F5 открывает игру этой вкладки (bigplan 77)', () => {
  const reopen = async (storage: Storage, userId = 1) => {
    const tab = await openTab(userId, storage);
    await tab.load();
    return tab;
  };

  it('рядом открыли другую — здесь после перезагрузки прежняя, а новая вкладка берёт последнюю', async () => {
    useServer({ slots: [1, 2], currentSlotId: 1 });
    server.addRow({ slotId: 1, data: saved });
    server.addRow({ slotId: 2, data: { ...saved, currency: { ...saved.currency, credits: '200' } } });
    const mine = createFakeStorage();
    await reopen(mine);
    server.state.currentSlotId = 2;
    expect((await reopen(mine)).session().slotId).toBe(1);
    expect((await reopen(createFakeStorage())).session().slotId).toBe(2);
    // В этой же вкладке вошёл другой игрок: чужая игра ему не открывается.
    expect((await reopen(mine, 9)).session().slotId).toBe(2);
  });

  it('ушли в другую игру — память вкладки её не держит', async () => {
    useServer({ slots: [1, 2], currentSlotId: 1 });
    server.addRow({ slotId: 1, data: saved });
    server.addRow({ slotId: 2, data: saved });
    const mine = createFakeStorage();
    const tab = await reopen(mine);
    tab.closeSession();
    server.state.currentSlotId = 2;
    expect((await reopen(mine)).session().slotId).toBe(2);
  });

  it('игру удалили — открывается последняя, и об этом сказано', async () => {
    useServer({ slots: [1, 2], currentSlotId: 1 });
    server.addRow({ slotId: 1, data: saved });
    server.addRow({ slotId: 2, data: saved });
    const mine = createFakeStorage();
    await reopen(mine);
    server.slots.delete(1);
    server.state.currentSlotId = 2;
    const tab = await reopen(mine);
    expect(tab.session()).toMatchObject({ loaded: true, slotId: 2 });
    expect(tab.game().galaxies.notifications.map((n) => n.title)).toContain('Открыта другая ваша игра');
  });
});
