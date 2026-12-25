/**
 * Отсутствие проходит через загрузку сейва (bigplan 41, 77).
 *
 * Тест идёт через настоящий loadGame: сам расчёт исправен, а ломалось не раз звено между сейвом и им — ставка,
 * которой в сейве не оказалось, часы, сдвинутая отметка времени. Поэтому и база здесь настоящая: шахта и панели.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { D } from '../core/math/format';
import { createFakeStorage } from './testing/fakeSaveServer';

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

/** Столько шахта копит, не упираясь в склад базы. */
const SPAN = 900;
const HOUR = 3600;
let now = 1_800_000_000_000;
const S = () => useGameStore.getState();
const ore = () => D(S().grid.buffers.base?.ore ?? 0).toNumber();

/** База из одной шахты: руда копится, ничего не кончается. */
function mine(): void {
  S().resetGame();
  useGameStore.setState((s) => ({
    grid: {
      ...s.grid,
      tiles: { '0,0': 'solar_panel_mk1', '1,0': 'miner_mk1', '2,0': 'solar_panel_mk1' },
      deposits: { '1,0': 'ore' },
      depositReserves: {},
      buffers: { base: { ore: '0' } },
    },
    buildings: s.buildings.map((b) => ({ ...b, count: b.id === 'miner_mk1' ? 1 : b.id === 'solar_panel_mk1' ? 2 : 0 })),
    market: { ...s.market, nextUpdateAt: Date.now() + 1e12 },
    combat: { ...s.combat, nextWaveAt: Date.now() + 1e12, waveEndsAt: 0 },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
  }));
}

const makeSave = (agoSeconds: number) => {
  mine();
  const data = { ...serializeGame(S()), savedAt: Date.now() - agoSeconds * 1000, writtenAt: Date.now() - agoSeconds * 1000 };
  S().resetGame();
  return data;
};

const stubApi = (data: unknown) => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    json(String(url).includes('/latest/manual') ? { ok: true, save: { id: 7, revision: 3, name: 'test', save_type: 'manual', data } } : { ok: true }),
  ));
};
const open = async (data: unknown) => {
  stubApi(data);
  expect(await S().loadGame()).toMatchObject({ ok: true });
};

/** Сколько руды шахта даёт за секунду при игроке. */
const rate = () => {
  mine();
  const live = (seconds: number) => {
    for (let i = 0; i < seconds * 5; i++) {
      now += 200;
      S().tick(0.2);
    }
  };
  live(30);
  const from = ore();
  live(120);
  return (ore() - from) / 120;
};

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.stubGlobal('localStorage', createFakeStorage({ authToken: 'test-token' }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  S().resetGame();
});

describe('отсутствие после загрузки сейва', () => {
  it('три четверти обычной добычи, и она уже на складе', async () => {
    const perSecond = rate();
    expect(perSecond).toBeGreaterThan(0);
    await open(makeSave(SPAN));

    const report = S().offlineMining!;
    expect(report.creditedSeconds).toBe(SPAN);
    expect(report.efficiency).toBeCloseTo(0.75, 6);
    const gain = report.gains.find((g) => g.resource === 'ore')!.amount.toNumber();
    expect(gain / (perSecond * SPAN * 0.75)).toBeCloseTo(1, 2);
    expect(ore()).toBeCloseTo(gain, 0);
    // Склад базы и показанное количество — одно число: иначе первый же шаг стёр бы начисленное.
    S().tick(0.2);
    expect(S().resources.ore.amount.toNumber()).toBeGreaterThanOrEqual(gain);
  });

  it('закрыть окно — не забрать ещё раз', async () => {
    await open(makeSave(HOUR));
    const before = ore();
    S().claimOfflineMining();
    S().claimOfflineMining();
    expect(S().offlineMining).toBeNull();
    expect(ore()).toBe(before);
  });

  it('усиление гильдии берётся из сейва и действует только до своего срока', async () => {
    await open(makeSave(SPAN));
    const plain = ore();
    const data = makeSave(SPAN);
    await open({ ...data, guildBoosts: [{ kind: 'production', strength: 25, from: data.savedAt - 1000, until: data.savedAt + (SPAN * 1000) / 2 }] });
    expect(ore() / plain).toBeCloseTo(1.125, 2);
  });

  it('перезагрузка страницы окна не открывает, а время всё равно засчитано', async () => {
    await open(makeSave(20));
    expect(S().offlineMining).toBeNull();
    expect(ore()).toBeGreaterThan(rate() * 20 * 0.7);
  });

  it('чужой рассказ не переживает загрузку другого сейва', async () => {
    await open(makeSave(HOUR));
    expect(S().offlineMining).not.toBeNull();
    await open(makeSave(0));
    expect(S().offlineMining).toBeNull();
  });
});

describe('вкладка была открыта, но стояла', () => {
  it('короткая отлучка начисляется молча и не закрывает непрочитанное окно', () => {
    mine();
    S().creditOfflineMining(Date.now() - SPAN * 1000);
    const first = S().offlineMining;
    const before = ore();
    S().creditOfflineMining(Date.now() - 10 * 1000);
    expect(ore()).toBeGreaterThan(before);
    expect(S().offlineMining).toBe(first);
  });

  it('пока сервер молчит, сроки стоят; потом проходит ровно столько, сколько он сказал', () => {
    mine();
    const now = Date.now();
    useGameStore.setState((s) => ({ expedition: { ...s.expedition, active: true, endsAt: now + 30_000 } }));
    // Часы ушли на час вперёд — на самом деле прошло десять секунд.
    S().freezeTimers(HOUR * 1000);
    expect(S().expedition.endsAt).toBe(now + 30_000 + HOUR * 1000);
    S().passAway(10_000);
    expect(S().expedition.endsAt).toBe(now + 20_000 + HOUR * 1000);
  });

  it('«Время в игре» сна не считает', () => {
    mine();
    const from = S().stats.currentSessionStart;
    S().freezeTimers(HOUR * 1000);
    S().passAway(HOUR * 1000);
    expect(S().stats.currentSessionStart).toBe(from + HOUR * 1000);
  });
});
