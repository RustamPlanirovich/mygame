/**
 * Ввод в сейф биржи и вывод из него (аудит 12.2026, п. 25, 35).
 *
 * Было: ресурс списывался в игре, а сейф пополнялся отдельным запросом. Две вкладки или сбой между
 * запросами оставляли его и в сейве, и в сейфе; вывод терялся вместе с незаписанным сейвом или
 * приходил в ту игру, которую открыли следующей.
 *
 * Правило, которое проверяет каждый сценарий: сумма «в сохранённой партии + в сейфе» не меняется.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCENARIO_IDS } from '../core/constants/scenario';
import { D } from '../core/math/format';
import { createFakeSaveServer, createFakeStorage } from './testing/fakeSaveServer';
import { openTab, setVisibility, settle } from './testing/gameTab';

const CREDITS = '__credits__';
const PUT = 'PUT /api/saves';

let server: ReturnType<typeof createFakeSaveServer>;

// Первая сборка стора на занятой машине дольше пяти секунд, и первый сценарий падал бы по времени.
beforeAll(async () => void (await import('./marketStore')), 60_000);

beforeEach(() => {
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  vi.stubGlobal('localStorage', createFakeStorage({ authToken: 'test-token' }));
  server = createFakeSaveServer({ slots: [1, 2] });
  vi.stubGlobal('fetch', server.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const openMarketTab = async () => {
  const tab = await openTab();
  const { useMarketStore } = await import('./marketStore');
  expect(await tab.load()).toMatchObject({ ok: true });
  return { ...tab, market: useMarketStore.getState };
};

/** Вкладка с партией, где лежит столько кредитов, и с сейфом, где лежит столько. */
const start = async (credits: number, inVault = 0) => {
  const tab = await openMarketTab();
  tab.setCredits(credits);
  await tab.save();
  if (inVault) server.state.vault[CREDITS] = inVault;
  return tab;
};

const saved = (slot = 1) => Number(server.working(slot)?.data.currency.credits ?? 0);
const vault = () => server.state.vault[CREDITS] ?? 0;
const yes = async () => true;
/** Сталь на складе базы; лимит склада задаёт тест. */
const setIron = (tab: Awaited<ReturnType<typeof start>>, amount: number, max = 1000) =>
  tab.store.setState((s) => ({
    grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, steel: String(amount) } } },
    resources: { ...s.resources, steel: { ...s.resources.steel, amount: D(amount), max: D(max) } },
  }));
const steel = (tab: Awaited<ReturnType<typeof start>>) => Number(tab.game().grid.buffers.base?.steel ?? 0);
/** Пока связи нет, не проходит и вопрос об операции. */
const breakStatus = () => {
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit) => {
    if (String(input).includes('/vault-op/')) throw new TypeError('Failed to fetch');
    return real(input as string, init);
  });
  return () => vi.stubGlobal('fetch', real);
};

describe('обычная операция', () => {
  it('взнос и вывод меняют партию и сейф вместе, одной записью', async () => {
    const tab = await start(1000);
    server.state.puts = [];
    expect(await tab.market().depositToVault(CREDITS, '400')).toEqual({ ok: true });
    expect([tab.credits(), saved(), vault()]).toEqual([600, 600, 400]);
    expect(await tab.market().withdrawFromVault(CREDITS, '100')).toEqual({ ok: true });
    expect([tab.credits(), saved(), vault()]).toEqual([700, 700, 300]);
    expect(server.state.puts).toHaveLength(2);
    await tab.save();
    expect([tab.credits(), saved(), vault()]).toEqual([700, 700, 300]);
  });

  it('работает и по http: там у браузера нет crypto.randomUUID, а номер обязан быть настоящим', async () => {
    const tab = await start(1000);
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(255) });
    expect(await tab.market().depositToVault(CREDITS, '400')).toEqual({ ok: true });
    expect(server.state.puts.at(-1).vaultOp.id).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });

  it('заёмное в сейф не кладут: только «кредиты минус долг банку» (bigplan 71)', async () => {
    const tab = await start(1000);
    const { useFinanceStore } = await import('./financeStore');
    expect(useFinanceStore.getState().takeLoan('standard_loan', D(20_000)).success).toBe(true);
    // На руках 21 000, долг 20 000 с процентами: своих меньше тысячи.
    const refused = await tab.market().depositToVault(CREDITS, '21000');
    expect(refused).toMatchObject({ ok: false });
    expect(refused.message).toContain('банку');
    expect([tab.credits(), vault()]).toEqual([21_000, 0]);
    // Своё вносится и при непогашенном кредите.
    expect(await tab.market().depositToVault(CREDITS, '500')).toEqual({ ok: true });
    expect([tab.credits(), saved(), vault()]).toEqual([20_500, 20_500, 500]);
    // Вернул долг — предела нет.
    tab.setCredits(50_000);
    useFinanceStore.getState().payOffLoan(useFinanceStore.getState().loans[0].id);
    const left = Math.floor(tab.credits());
    expect(left).toBeGreaterThan(20_000);
    expect(await tab.market().depositToVault(CREDITS, String(left))).toEqual({ ok: true });
  });

  it('купленное на заёмное — тоже: товары не вносятся, пока долг больше кредитов на руках (bigplan 73)', async () => {
    const tab = await start(1000);
    const { useFinanceStore } = await import('./financeStore');
    const { creditGameState, holdForVault } = await import('./vaultBridge');
    creditGameState('ore', '50');
    expect(useFinanceStore.getState().takeLoan('standard_loan', D(20_000)).success).toBe(true);
    tab.setCredits(5000);
    const puts = server.state.puts.length;
    const refused = await tab.market().depositToVault('ore', '10');
    expect(refused).toMatchObject({ ok: false });
    expect(refused.message).toContain('Товары');
    expect(server.state.puts.length).toBe(puts);
    // Второй замок: кредит взяли, пока игра ждала автосейв.
    expect(holdForVault({ id: 'x', kind: 'deposit', resource: 'ore', amount: '10' })).toBeNull();
    // Есть чем вернуть — вносите.
    tab.setCredits(50_000);
    expect(await tab.market().depositToVault('ore', '10')).toEqual({ ok: true });
  });

  it('ждёт идущий автосейв, а не отказывает', async () => {
    const tab = await start(1000);
    const release = server.hold(PUT);
    const autosave = tab.save('timer');
    const deposit = tab.market().depositToVault(CREDITS, '400');
    await settle();
    expect(vault()).toBe(0);
    release();
    expect(await autosave).toEqual({ ok: true });
    expect(await deposit).toEqual({ ok: true });
    expect([saved(), vault()]).toEqual([600, 400]);
  });

  it('первая же запись новой игры может нести операцию', async () => {
    const tab = await openMarketTab();
    tab.setCredits(1000);
    expect(await tab.market().depositToVault(CREDITS, '400')).toEqual({ ok: true });
    expect([tab.credits(), saved(), vault()]).toEqual([600, 600, 400]);
  });

  it('отказ сервера возвращает взнос, а партия и сейф остаются прежними', async () => {
    const tab = await start(1000);
    server.fail(PUT, { status: 429, error: 'RATE_LIMITED' });
    expect(await tab.market().depositToVault(CREDITS, '400')).toMatchObject({ ok: false });
    expect([tab.credits(), saved(), vault(), tab.session().vaultOp]).toEqual([1000, 1000, 0, null]);
  });

  it('вывести больше, чем в сейфе, нельзя', async () => {
    const tab = await start(1000, 50);
    expect(await tab.market().withdrawFromVault(CREDITS, '100')).toMatchObject({ ok: false });
    expect([tab.credits(), saved(), vault()]).toEqual([1000, 1000, 50]);
  });
});

describe('пока ответ в пути', () => {
  it('взнос отложен: завод его не истратит, но снимок на случай закрытия хранит его целиком', async () => {
    const tab = await start(0);
    setIron(tab, 800);
    const release = server.hold(PUT);
    const deposit = tab.market().depositToVault('steel', '800');
    await settle();
    expect(steel(tab)).toBe(0);
    tab.snapshot();
    const snapshot = JSON.parse(localStorage.getItem('saveSnapshot.v1.1.1')!);
    expect(Number(snapshot.data.grid.buffers.base.steel)).toBe(800);
    release();
    expect(await deposit).toEqual({ ok: true });
    expect([steel(tab), server.state.vault.steel]).toEqual([0, 800]);
  });

  it('склад тем временем наполнился — возврат не сжигает взнос и не превышает прежний потолок', async () => {
    const tab = await start(0);
    // На складе лежит больше лимита: такое не отбирают, пока не потрачено (п. 122).
    setIron(tab, 1500);
    server.fail(PUT, { status: 429, error: 'RATE_LIMITED' });
    const release = server.hold(PUT);
    const deposit = tab.market().depositToVault('steel', '1500');
    await settle();
    setIron(tab, 70);
    release();
    expect(await deposit).toMatchObject({ ok: false });
    expect(steel(tab)).toBe(1500);
    expect(tab.game().resources.steel.amount.toNumber()).toBe(1500);
  });
});

describe('ответ потерялся', () => {
  it.each(['deposit', 'withdraw'] as const)('%s прошёл — клиент узнаёт об этом по номеру и не повторяет', async (kind) => {
    const tab = await start(1000, 1000);
    server.state.puts = [];
    server.fail(PUT, 'lost');
    const run = kind === 'deposit' ? tab.market().depositToVault : tab.market().withdrawFromVault;
    expect(await run(CREDITS, '400')).toEqual({ ok: true });
    const expected = kind === 'deposit' ? [600, 600, 1400] : [1400, 1400, 600];
    expect([tab.credits(), saved(), vault()]).toEqual(expected);
    expect(server.state.puts).toHaveLength(1);
    expect(await tab.save()).toEqual({ ok: true });
    expect([tab.credits(), saved(), vault()]).toEqual(expected);
  });

  it.each(['deposit', 'withdraw'] as const)('%s не дошёл — ничего не изменилось, и опоздать он уже не может', async (kind) => {
    const tab = await start(1000, 1000);
    server.state.puts = [];
    server.fail(PUT, 'offline');
    const run = kind === 'deposit' ? tab.market().depositToVault : tab.market().withdrawFromVault;
    expect(await run(CREDITS, '400')).toMatchObject({ ok: false, message: expect.stringContaining('не прошла') });
    expect([tab.credits(), saved(), vault(), tab.session().vaultOp]).toEqual([1000, 1000, 1000, null]);
    // Обычная запись сменила ревизию: застрявший в сети запрос сервер теперь отвергнет.
    expect(server.state.puts).toHaveLength(1);
    expect(server.state.puts[0].vaultOp).toBeUndefined();
  });

  it.each([
    ['дошла', 'lost', 600, 400],
    ['не дошла', 'offline', 1000, 0],
  ] as const)('связи нет совсем, операция %s — исход выясняет ближайший автосейв', async (_name, how, credits, inVault) => {
    const tab = await start(1000);
    const restore = breakStatus();
    server.fail(PUT, how);
    expect(await tab.market().depositToVault(CREDITS, '400')).toMatchObject({ ok: false, pending: true });
    expect(tab.session().vaultOp).toMatchObject({ lost: true });
    // Пока исход неизвестен, писать партию нельзя: своя же запись вернула бы взнос на склад.
    const puts = server.state.puts.length;
    expect(await tab.save('timer')).toMatchObject({ ok: false, retry: true });
    expect(server.state.puts).toHaveLength(puts);
    expect(await tab.market().depositToVault(CREDITS, '100')).toMatchObject({ ok: false });
    restore();
    expect(await tab.save('timer')).toEqual({ ok: true });
    expect([tab.credits(), saved(), vault(), tab.session().vaultOp]).toEqual([credits, credits, inVault, null]);
    expect(tab.game().galaxies.notifications.some((n) => n.title.includes('Операция с сейфом'))).toBe(true);
  });

  it('вернулись во вкладку раньше, чем выяснили исход: это своя запись, а не чужая', async () => {
    const tab = await start(1000);
    const restore = breakStatus();
    server.fail(PUT, 'lost');
    await tab.market().depositToVault(CREDITS, '400');
    restore();
    await tab.actions.resumeAfterAway(60_000);
    expect(tab.session().halt).toBeNull();
    await tab.save();
    expect([saved(), vault()]).toEqual([tab.credits(), 400]);
  });
});

describe('страницу закрыли посреди операции', () => {
  it.each([
    ['взнос дошёл', 'deposit', 'lost', 600, 1400],
    ['взнос не дошёл', 'deposit', 'offline', 1000, 1000],
    ['вывод дошёл', 'withdraw', 'lost', 1400, 600],
    ['вывод не дошёл', 'withdraw', 'offline', 1000, 1000],
  ] as const)('%s — после F5 всё сходится, со снимком и без него', async (_name, kind, how, credits, inVault) => {
    for (const keepSnapshot of [true, false]) {
      const tab = await start(1000, 1000);
      const restore = breakStatus();
      server.fail(PUT, how);
      const run = kind === 'deposit' ? tab.market().depositToVault : tab.market().withdrawFromVault;
      await run(CREDITS, '400');
      tab.snapshot();
      restore();
      if (!keepSnapshot) localStorage.removeItem('saveSnapshot.v1.1.1');
      const again = await openMarketTab();
      await settle();
      expect(await again.save()).toEqual({ ok: true });
      expect([again.credits(), saved(), vault(), again.session().vaultOp]).toEqual([credits, credits, inVault, null]);
    }
  });

  it('вкладку закрыли, пока запрос идёт: снимок не воскрешает внесённое', async () => {
    const tab = await start(1000);
    const release = server.hold(PUT);
    void tab.market().depositToVault(CREDITS, '400');
    await settle();
    tab.snapshot();
    tab.closeSession();
    release();
    await settle();
    expect([saved(), vault()]).toEqual([600, 400]);
    const again = await openMarketTab();
    await settle();
    await again.save();
    expect([again.credits(), saved(), vault()]).toEqual([600, 600, 400]);
  });
});

describe('две вкладки', () => {
  it('во второй нельзя «Играть здесь» поверх операции: состояние о ней не знает', async () => {
    const a = await start(1000);
    const b = await openMarketTab();
    await a.market().depositToVault(CREDITS, '1000');
    await b.save();
    expect(b.session().halt).toMatchObject({ kind: 'foreign', mustLoad: true });
    await b.actions.playHere();
    expect(b.session().halt).toMatchObject({ mustLoad: true });
    expect([saved(), vault()]).toEqual([0, 1000]);
  });

  it('операцию провели, пока игрок читал вопрос, — «Играть здесь» тоже не пишет', async () => {
    const a = await start(1000);
    const b = await openMarketTab();
    await a.save();
    await b.save();
    expect(b.session().halt).toMatchObject({ kind: 'foreign', mustLoad: false });
    await a.market().depositToVault(CREDITS, '1000');
    await b.actions.playHere();
    expect(b.session().halt).toMatchObject({ mustLoad: true });
    expect([saved(), vault()]).toEqual([0, 1000]);
  });

  it('ввод из отставшей вкладки отклоняется целиком', async () => {
    const a = await start(1000);
    const b = await openMarketTab();
    await a.save();
    expect(await b.market().depositToVault(CREDITS, '1000')).toMatchObject({ ok: false });
    expect([b.credits(), saved(), vault()]).toEqual([1000, 1000, 0]);
    expect(b.session().halt).toMatchObject({ kind: 'foreign', mustLoad: false });
  });

  it('без операций сейфа выбор прежний', async () => {
    const a = await start(1000);
    const b = await openMarketTab();
    await a.save();
    b.setCredits(2000);
    await b.save();
    await b.actions.playHere();
    expect([b.session().halt, saved()]).toEqual([null, 2000]);
  });
});

describe('слоты и обновление сервера', () => {
  it('вывод приходит в игру, где его начали, а не в открытую следующей', async () => {
    const a = await start(0, 1000);
    const restore = breakStatus();
    server.fail(PUT, 'lost');
    await a.market().withdrawFromVault(CREDITS, '1000');
    restore();
    server.state.currentSlotId = 2;
    const b = await openMarketTab();
    b.setCredits(0);
    await b.market().settlePendingWithdrawals();
    await b.save();
    expect([b.credits(), saved(2), saved(1), vault()]).toEqual([0, 0, 1000, 0]);
  });

  it('копию не открываем, пока исход операции неизвестен', async () => {
    const tab = await start(1000);
    const copy = await tab.game().saveGameManual('копия');
    const restore = breakStatus();
    server.fail(PUT, 'lost');
    await tab.market().depositToVault(CREDITS, '400');
    expect(await tab.actions.openSaveCopy(copy.save.id, yes)).toMatchObject({ ok: false, error: 'VAULT_OP_PENDING' });
    restore();
    expect(await tab.actions.openSaveCopy(copy.save.id, yes)).toMatchObject({ ok: true });
    expect(tab.session().vaultOp).toBeNull();
  });

  it('сервер прежней сборки операцию не проводит — взнос возвращается', async () => {
    const tab = await start(1000);
    server.state.old = true;
    expect(await tab.market().depositToVault(CREDITS, '400')).toMatchObject({
      ok: false,
      message: expect.stringContaining('Сервер обновляется'),
    });
    expect([tab.credits(), saved(), vault()]).toEqual([1000, 1000, 0]);
  });
});

describe('вывод на склад, где мало места (п. 206)', () => {
  it('начисляется, сколько влезло, остальное остаётся в сейфе, и игроку это сказано', async () => {
    const tab = await start(0);
    server.state.vault.steel = 500;
    setIron(tab, 900);
    const result = await tab.market().withdrawFromVault('steel', '300');
    expect(result).toMatchObject({ ok: true, warning: expect.stringMatching(/Сталь, 100\. Ещё 200 осталось в сейфе/) });
    expect([steel(tab), server.state.vault.steel]).toEqual([1000, 400]);
    tab.game().tick(0.1);
    expect(steel(tab)).toBe(1000);
  });

  it('склад полон — в сейф даже не обращаемся', async () => {
    const tab = await start(0);
    server.state.vault.steel = 500;
    // Больше лимита: место не «минус пятьсот», его просто нет.
    setIron(tab, 1500);
    server.state.puts = [];
    expect(await tab.market().withdrawFromVault('steel', '300')).toMatchObject({ ok: false, message: expect.stringContaining('заполнен') });
    expect([steel(tab), server.state.vault.steel, server.state.puts.length]).toEqual([1500, 500, 0]);
  });

  it('пока шёл ответ, завод занял место — выведенное ложится сверх лимита, а не сгорает', async () => {
    const tab = await start(0);
    server.state.vault.steel = 500;
    setIron(tab, 900);
    const release = server.hold(PUT);
    const withdraw = tab.market().withdrawFromVault('steel', '100');
    await settle();
    setIron(tab, 990);
    release();
    expect(await withdraw).toEqual({ ok: true });
    tab.game().tick(0.1);
    expect([steel(tab), tab.game().resources.steel.amount.toNumber(), server.state.vault.steel]).toEqual([1090, 1090, 400]);
  });

  it('у кредитов склада нет — выводятся все', async () => {
    const tab = await start(1000, 1e9);
    expect(await tab.market().withdrawFromVault(CREDITS, '1000000000')).toEqual({ ok: true });
    expect(vault()).toBe(0);
  });
});

describe('старая копия возвращает и сейф (п. 205)', () => {
  const deposited = async () => {
    const tab = await start(1000);
    const copy = await tab.game().saveGameManual('копия');
    await tab.market().depositToVault(CREDITS, '400');
    return { tab, id: copy.save.id as number };
  };

  it('спрашивает, чем это обернётся для сейфа; согласие — ресурс не удваивается', async () => {
    const { tab, id } = await deposited();
    const confirm = vi.fn(yes);
    expect(await tab.actions.openSaveCopy(id, confirm)).toEqual({ ok: true });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]).toMatchObject([{ message: expect.stringContaining('Кредиты: из сейфа уйдёт 400') }]);
    expect([tab.credits(), saved(), vault()]).toEqual([1000, 1000, 0]);
    expect(tab.session().vaultSeq).toBe(server.state.vaultSeq.get(1));
    // Дальше партия пишется и ходит в сейф как обычно.
    tab.setCredits(1100);
    expect(await tab.save()).toEqual({ ok: true });
    expect(await tab.market().depositToVault(CREDITS, '100')).toEqual({ ok: true });
    expect([saved(), vault()]).toEqual([1000, 100]);
  });

  it('передумал — не изменилось ничего, и партия пишется дальше', async () => {
    const { tab, id } = await deposited();
    expect(await tab.actions.openSaveCopy(id, async () => false)).toEqual({ ok: false, error: 'CANCELLED' });
    expect([tab.credits(), saved(), vault()]).toEqual([600, 600, 400]);
    tab.setCredits(650);
    expect(await tab.save()).toEqual({ ok: true });
    expect(saved()).toBe(650);
  });

  it('с тех пор сейф не трогали — вопроса нет', async () => {
    const { tab } = await deposited();
    const later = await tab.game().saveGameManual('после взноса');
    tab.setCredits(5);
    const confirm = vi.fn(yes);
    expect(await tab.actions.openSaveCopy(later.save.id, confirm)).toEqual({ ok: true });
    expect([confirm.mock.calls.length, tab.credits(), vault()]).toEqual([0, 600, 400]);
  });

  it('внесённое уже продано — отказ словами, партия и сейф прежние', async () => {
    const { tab } = await deposited();
    const empty = server.addRow({ type: 'manual', vaultSeq: 0, data: structuredClone(server.working(1)!.data) });
    empty.data.currency.credits = '50';
    server.state.vault[CREDITS] = 100;
    expect(await tab.actions.openSaveCopy(empty.id, yes)).toMatchObject({
      ok: false,
      error: 'VAULT_ROLLBACK_SHORT',
      message: expect.stringContaining('Кредиты: 250'),
    });
    expect([tab.credits(), saved(), vault(), tab.session().loaded]).toEqual([600, 600, 100, true]);
  });

  it('нечитаемая копия настоящую партию не вытесняет', async () => {
    const { tab } = await deposited();
    const broken = server.addRow({ type: 'manual', vaultSeq: 0, data: { saveVersion: 1 } });
    expect(await tab.actions.openSaveCopy(broken.id, yes)).toMatchObject({ ok: false, error: 'SAVE_UNREADABLE' });
    expect(server.state.requests).not.toContain(`POST /api/saves/${broken.id}/open`);
    expect([tab.credits(), saved(), vault()]).toEqual([600, 600, 400]);
  });

  it('последние секунды прежней партии уходят в историю, а F5 открывает копию без дохода за отсутствие', async () => {
    const { tab, id } = await deposited();
    tab.setCredits(777);
    tab.snapshot();
    await tab.actions.openSaveCopy(id, yes);
    expect(Number(server.state.history.at(-1)!.data.currency.credits)).toBe(777);
    const again = await openMarketTab();
    expect([again.credits(), again.game().offlineMining, vault()]).toEqual([1000, null, 0]);
  });

  it('ответ на открытие потерялся — вкладка со старым состоянием поверх копии не пишет', async () => {
    const { tab, id } = await deposited();
    server.state.holds.clear();
    const open = `POST /api/saves/${id}/open`;
    // Первый запрос вернёт вопрос, второй проведёт открытие, но ответ на него не дойдёт.
    const real = globalThis.fetch;
    let opens = 0;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const response = await real(input, init);
      if (`${init?.method} ${input}` === open && ++opens === 2) throw new TypeError('Failed to fetch');
      return response;
    });
    expect(await tab.actions.openSaveCopy(id, yes)).toMatchObject({ ok: false, error: 'NETWORK' });
    expect(await tab.save()).toMatchObject({ ok: false });
    expect(tab.session().halt).toMatchObject({ kind: 'foreign', mustLoad: true });
    expect([saved(), vault()]).toEqual([1000, 0]);
  });

  it('файл помнит, что было внесено: экспорт → взнос → импорт ничего не удваивает', async () => {
    const tab = await start(1000);
    const file = tab.actions.exportSaveText()!;
    await tab.market().depositToVault(CREDITS, '400');
    const imported = await tab.actions.importSaveText(file);
    expect(await tab.actions.openSaveCopy((imported as { saveId: number }).saveId, yes)).toEqual({ ok: true });
    expect([tab.credits(), vault()]).toEqual([1000, 0]);

    // Взнос был до файла — в файле он уже учтён, спрашивать не о чем.
    await tab.market().depositToVault(CREDITS, '200');
    const later = await tab.actions.importSaveText(tab.actions.exportSaveText()!);
    const confirm = vi.fn(yes);
    expect(await tab.actions.openSaveCopy((later as { saveId: number }).saveId, confirm)).toEqual({ ok: true });
    expect([confirm.mock.calls.length, tab.credits(), vault()]).toEqual([0, 800, 200]);

    // Файл без отметки (сделан до обновления) не знает ни одной операции.
    const { vaultMark: _mark, ...old } = JSON.parse(tab.actions.exportSaveText()!);
    await tab.market().depositToVault(CREDITS, '300');
    const again = await tab.actions.importSaveText(JSON.stringify(old));
    expect(await tab.actions.openSaveCopy((again as { saveId: number }).saveId, yes)).toEqual({ ok: true });
    // В файле 800 кредитов, а из сейфа ушло всё, что внесла эта игра: ни одной лишней единицы.
    expect(tab.credits() + vault()).toBeLessThanOrEqual(1000);
    expect(vault()).toBe(0);
  });
});

/*
 * Партия из файла другой игры (bigplan 77): её склад и касса уже есть в той игре, и каждый взнос в общий сейф удваивал бы
 * их. Играть можно, вносить — после первого престижа. Свой файл той же игры замка не получает.
 */
describe('партия из файла другой игры', () => {
  /** Файл сделан в первой игре, открыт во второй. */
  const opened = async () => {
    server = createFakeSaveServer({ slots: [1, 2] });
    vi.stubGlobal('fetch', server.fetch);
    const donor = await start(1000);
    const file = donor.actions.exportSaveText()!;
    server.state.currentSlotId = 2;
    const tab = await start(10);
    expect(tab.session().slotId).toBe(2);
    const imported = await tab.actions.importSaveText(file);
    expect(imported).toMatchObject({ ok: true, fromOther: true });
    expect(await tab.actions.openSaveCopy((imported as { saveId: number }).saveId, yes)).toEqual({ ok: true });
    expect([tab.credits(), tab.session().fileRun]).toEqual([1000, { prestiges: 0, ascensions: 0 }]);
    return tab;
  };
  const refusedByServer = (tab: Awaited<ReturnType<typeof start>>) => {
    // Вкладка, которая про замок «забыла»: последнее слово за сервером.
    tab.setCredits(1000);
    return tab.actions && import('./saveRevision').then((m) => m.patchSaveSession({ fileRun: null }));
  };

  it('взнос закрыт и до запроса, и на сервере; вывод своего открыт', async () => {
    const tab = await opened();
    const puts = server.state.puts.length;
    const refused = await tab.market().depositToVault(CREDITS, '400');
    expect(refused).toMatchObject({ ok: false, message: expect.stringContaining('из файла другой игры') });
    expect(server.state.puts).toHaveLength(puts);
    server.state.vault[CREDITS] = 50;
    expect(await tab.market().withdrawFromVault(CREDITS, '50')).toEqual({ ok: true });
    expect([tab.credits(), vault()]).toEqual([1050, 0]);

    await refusedByServer(tab);
    const late = await tab.market().depositToVault(CREDITS, '400');
    expect(late).toMatchObject({ ok: false });
    expect(late.message).not.toMatch(/[A-Z_]{4,}/);
    expect([tab.credits(), vault()]).toEqual([1000, 0]);
  });

  it('отметка переживает F5, копию и новый файл из этой партии', async () => {
    const tab = await opened();
    await tab.save();
    const again = await openMarketTab();
    expect(again.session().fileRun).toEqual({ prestiges: 0, ascensions: 0 });
    const copy = await again.game().saveGameManual('рядом');
    expect(await again.actions.openSaveCopy(copy.save.id, yes)).toEqual({ ok: true });
    expect(again.session().fileRun).not.toBeNull();
    // Файл, сделанный здесь и открытый здесь же, — «свой», но партия в нём та же чужая.
    const round = await again.actions.importSaveText(again.actions.exportSaveText()!);
    expect(await again.actions.openSaveCopy((round as { saveId: number }).saveId, yes)).toEqual({ ok: true });
    expect(await again.market().depositToVault(CREDITS, '1')).toMatchObject({ ok: false });
  });

  /** Глава пройдена, склад полон, «Квантовая Память» куплена целиком. */
  const readyToPrestige = (tab: Awaited<ReturnType<typeof start>>) => {
    setIron(tab, 1000);
    tab.store.setState((s) => ({
      scenario: { ...s.scenario, completedIds: [...SCENARIO_IDS] },
      prestige: { ...s.prestige, upgrades: { quantum_production: 1, quantum_resource_retention: 5 } },
    }));
  };

  it('престиж снимает замок, но склад через «Квантовую Память» не проносит', async () => {
    const tab = await opened();
    readyToPrestige(tab);
    await tab.actions.restartRun(() => tab.game().performPrestige());
    await tab.save();
    expect(tab.game().prestige.prestigeCount).toBe(1);
    expect(tab.session().fileRun).toBeNull();
    expect(steel(tab)).toBeLessThan(500);
    tab.setCredits(300);
    expect(await tab.market().depositToVault(CREDITS, '100')).toEqual({ ok: true });
  });

  it('в своей партии «Квантовая Память» склад переносит как раньше', async () => {
    const tab = await start(1000);
    readyToPrestige(tab);
    tab.game().performPrestige();
    expect(tab.game().prestige.prestigeCount).toBe(1);
    expect(steel(tab)).toBeGreaterThanOrEqual(500);
  });

  it('файл своей же игры замка не получает — вносить можно', async () => {
    const tab = await start(1000);
    const imported = await tab.actions.importSaveText(tab.actions.exportSaveText()!);
    expect(imported).toMatchObject({ ok: true, fromOther: false });
    expect(await tab.actions.openSaveCopy((imported as { saveId: number }).saveId, yes)).toEqual({ ok: true });
    expect(await tab.market().depositToVault(CREDITS, '400')).toEqual({ ok: true });
    expect([tab.credits(), vault()]).toEqual([600, 400]);
  });
});

describe('выводы, начатые старым клиентом', () => {
  const ID = '00000000-0000-4000-8000-000000000001';
  const mark = (at: number, owner = 'anon') => localStorage.setItem(`market.vaultWithdrawals.v1.${owner}`, JSON.stringify({ [ID]: at }));
  beforeEach(() => {
    server = createFakeSaveServer({ slots: [1] });
    vi.stubGlobal('fetch', server.fetch);
    server.state.withdrawals = [{ id: ID, resource: CREDITS, amount: '500' }];
  });

  it('отметки нет — приходит вместе с записью партии, один раз', async () => {
    const tab = await start(1000);
    expect(await tab.market().settlePendingWithdrawals({ auto: true })).toEqual({ settled: 1, left: 0 });
    expect([tab.credits(), saved(), server.state.withdrawals]).toEqual([1500, 1500, []]);
    expect(await tab.market().settlePendingWithdrawals({ auto: true })).toEqual({ settled: 0, left: 0 });
    expect(tab.credits()).toBe(1500);
  });

  it.each(['anon', '1'])('начислен, и сейв записан после этого — только закрываем заявку (отметка под «%s»)', async (owner) => {
    mark(Date.now() - 60_000, owner);
    await start(1500);
    const tab = await openMarketTab();
    expect(await tab.market().settlePendingWithdrawals({ auto: true })).toEqual({ settled: 1, left: 0 });
    expect([tab.credits(), server.state.withdrawals]).toEqual([1500, []]);
  });

  it('начислен, но сейв с начислением не дошёл — начисляем снова: раньше вывод пропадал', async () => {
    await start(1000);
    mark(Date.now() + 1000);
    const tab = await openMarketTab();
    expect(await tab.market().settlePendingWithdrawals({ auto: true })).toEqual({ settled: 1, left: 0 });
    expect([tab.credits(), saved()]).toEqual([1500, 1500]);
  });

  it('игр несколько — сам не выбирает, спрашивает один раз; «Забрать» начисляет сюда', async () => {
    server.slots.add(2);
    const tab = await start(1000);
    for (let i = 0; i < 2; i++) {
      expect(await tab.market().settlePendingWithdrawals({ auto: true })).toEqual({ settled: 0, left: 1 });
    }
    expect(tab.credits()).toBe(1000);
    expect(tab.game().galaxies.notifications.filter((n) => n.title.includes('незавершённые выводы'))).toHaveLength(1);
    expect(await tab.market().settlePendingWithdrawals()).toEqual({ settled: 1, left: 0 });
    expect([tab.credits(), saved()]).toEqual([1500, 1500]);
  });
});

it('скрытая вкладка не мешает операции, начатой до ухода', async () => {
  const tab = await start(1000);
  const release = server.hold(PUT);
  const deposit = tab.market().depositToVault(CREDITS, '400');
  await settle();
  setVisibility('hidden');
  release();
  expect(await deposit).toEqual({ ok: true });
  expect([saved(), vault()]).toEqual([600, 400]);
});
