/**
 * Часы компьютера ничего не дают (bigplan 77): перевести их вперёд, назад, закрыть страницу, открыть — база
 * получает ровно столько времени, сколько прошло на сервере.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSaveServer, createFakeStorage } from './testing/fakeSaveServer';
import { openTab, setVisibility, settle, type GameTab } from './testing/gameTab';

/** Каждая вкладка — свои копии модулей, а их здесь десятки. */
vi.setConfig({ testTimeout: 60_000 });

const HOUR = 3_600_000;
const START = 1_800_000_000_000;
/** Настоящее время и на сколько от него ушли часы компьютера. */
let real = START;
let skew = 0;
let server: ReturnType<typeof createFakeSaveServer>;

beforeEach(() => {
  real = START;
  skew = 0;
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(Date, 'now').mockImplementation(() => real + skew);
  vi.stubGlobal('localStorage', createFakeStorage({ authToken: 'test-token' }));
  server = createFakeSaveServer();
  server.state.clock = () => real;
  vi.stubGlobal('fetch', server.fetch);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ore = (tab: GameTab) => Number(tab.game().grid.buffers.base?.ore ?? 0);
const jobLeft = (tab: GameTab) => {
  const job = tab.game().grid.tileJobs?.['1,0'];
  return job ? job.startedAt + job.duration - Date.now() : null;
};

/** Новая партия: шахта, которая улучшается ещё сутки, и вылет на три часа — уже на сервере. */
async function start(): Promise<GameTab> {
  const tab = await openTab();
  await tab.load();
  tab.store.setState((s) => ({
    grid: {
      ...s.grid,
      tiles: { '0,0': 'solar_panel_mk1', '1,1': 'miner_mk1', '2,0': 'solar_panel_mk1', '1,0': 'solar_panel_mk1' },
      deposits: { '1,1': 'ore' },
      depositReserves: {},
      buffers: { base: { ore: '0' } },
      tileJobs: { '1,0': { kind: 'upgrade', buildingId: 'solar_panel_mk1', startedAt: Date.now(), duration: 24 * HOUR, targetLevel: 2 } },
    },
    buildings: s.buildings.map((b) => ({ ...b, count: b.id === 'miner_mk1' ? 1 : b.id === 'solar_panel_mk1' ? 3 : 0 })),
    expedition: { ...s.expedition, active: true, endsAt: Date.now() + 3 * HOUR },
    market: { ...s.market, nextUpdateAt: Date.now() + 1e12 },
    combat: { ...s.combat, nextWaveAt: Date.now() + 1e12, waveEndsAt: 0 },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
  }));
  expect(await tab.save()).toEqual({ ok: true });
  return tab;
}
const reload = async () => {
  const tab = await openTab();
  expect(await tab.load()).toMatchObject({ ok: true });
  await settle();
  return tab;
};
/** Вкладка заметила, что часы ушли на `ms`: игровой цикл видит именно это. */
const gap = (tab: GameTab, ms: number) => tab.actions.resumeAfterAway(ms);

describe('обновление страницы', () => {
  it('четверть часа отсутствия — четверть часа, что бы ни показывали часы', async () => {
    await start();
    real += HOUR / 4;
    const honest = ore(await reload());
    expect(honest).toBeGreaterThan(100);
    // Не упёрлась в склад: иначе сравнивать было бы нечего.
    expect(honest).toBeLessThan(900);

    for (const drift of [5 * HOUR, -5 * HOUR]) {
      server.state.rows = [];
      localStorage.clear();
      localStorage.setItem('authToken', 'test-token');
      skew = 0;
      await start();
      real += HOUR / 4;
      skew = drift;
      const tab = await reload();
      expect(ore(tab)).toBeCloseTo(honest, 0);
      // Стройка и вылет тоже прожили четверть часа, а не пять.
      expect(jobLeft(tab)).toBeCloseTo(23.75 * HOUR, -4);
      expect(tab.game().expedition.endsAt - Date.now()).toBeCloseTo(2.75 * HOUR, -4);
    }
  });

  it('вперёд, назад и снова вперёд с записью между ними — ничего', async () => {
    await start();
    for (const move of [HOUR, 0, HOUR, 0, 26 * HOUR]) {
      skew = move;
      real += 1000;
      const tab = await reload();
      expect(await tab.save()).toEqual({ ok: true });
      expect(jobLeft(tab)).toBeGreaterThan(23.9 * HOUR);
    }
    expect(ore(await reload())).toBeLessThan(10);
  });

  it('снимок после перевода часов назад открывается: он новее строки сервера', async () => {
    const tab = await start();
    skew = -3 * HOUR;
    await gap(tab, -3 * HOUR);
    tab.setCredits(777_000);
    expect(tab.snapshot()).toBe(true);
    real += HOUR;
    const again = await reload();
    // Стартовая тысяча — в строке сервера; сверху — награды за цели сценария.
    expect(again.credits()).toBeGreaterThanOrEqual(777_000);
    expect(ore(again)).toBeGreaterThan(100);
  });
});

describe('открытая вкладка', () => {
  it('ноутбук спал два часа — засчитаны оба', async () => {
    const tab = await start();
    real += 2 * HOUR;
    await gap(tab, 2 * HOUR);
    expect(ore(tab)).toBeGreaterThan(100);
    expect(jobLeft(tab)).toBeCloseTo(22 * HOUR, -4);
    expect(tab.game().offlineMining?.creditedSeconds).toBe(7200);
  });

  it('часы перевели на ходу туда и обратно — ничего, и сроки на месте', async () => {
    const tab = await start();
    for (const move of [HOUR, -HOUR, HOUR, -2 * HOUR]) {
      skew += move;
      real += 200;
      await gap(tab, move);
      expect(jobLeft(tab)).toBeCloseTo(24 * HOUR, -4);
    }
    expect(ore(tab)).toBeLessThan(2);
    expect(tab.game().offlineMining).toBeNull();
  });

  it('связи нет — база ждёт, а с первым ответом сервера получает своё один раз', async () => {
    const tab = await start();
    real += 2 * HOUR;
    server.fail('GET /api/saves/working', 'offline');
    await gap(tab, 2 * HOUR);
    expect(ore(tab)).toBe(0);
    expect(jobLeft(tab)).toBeCloseTo(24 * HOUR, -4);
    await tab.actions.settleAway();
    const got = ore(tab);
    expect(got).toBeGreaterThan(100);
    await tab.actions.settleAway();
    expect(ore(tab)).toBe(got);
  });

  it('закрыли, не дождавшись связи: снимок помнит, сколько прожито, и ничего не пропало', async () => {
    const tab = await start();
    real += 2 * HOUR;
    server.fail('GET /api/saves/working', 'offline');
    await gap(tab, 2 * HOUR);
    tab.snapshot();
    const again = await reload();
    expect(ore(again)).toBeGreaterThan(100);
    expect(again.game().offlineMining?.elapsedSeconds).toBe(7200);
  });

  it('пока вкладка спала, играли на телефоне — ни секунды', async () => {
    const tab = await start();
    real += 2 * HOUR;
    Object.assign(server.state.rows[0], { revision: 9, writerId: 'phone' });
    await gap(tab, 2 * HOUR);
    expect(tab.session().halt?.kind).toBe('foreign');
    expect(ore(tab)).toBe(0);
  });
});

it('сервер прежней сборки времени не называет: считаем по часам компьютера, как раньше', async () => {
  server.state.clock = null;
  setVisibility('visible');
  await start();
  real += 2 * HOUR;
  expect(ore(await reload())).toBeGreaterThan(100);
});
