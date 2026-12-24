/**
 * Усиления гильдии в настоящем шаге: выпуск, исследования, пик, отсутствие
 * (docs/GUILD_TREASURY_PLAN.md). Сравниваем одну и ту же базу с усилением и без него.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setGuildBoosts, type GuildBoost } from '../core/systems/guildBoosts';
import { SANDBOX_MAP_ID } from '../core/constants/maps';
import { D } from '../core/math/format';
import type { GameState } from '../core/gameTypes';
import type { MapId } from '../core/gameTypes.maps';
import { buildSavePayload, resetTickSchedule, useGameStore } from './gameStore';
import { useMarketStore } from './marketStore';

const S = () => useGameStore.getState();
const HOUR = 3_600_000;
const NOW = new Date('2026-12-24T12:00:00Z').getTime();
const boost = (kind: GuildBoost['kind'], strength: number, until = NOW + 24 * HOUR): GuildBoost => ({ kind, strength, from: NOW - HOUR, until });

/** Добытчик на жиле и лаборатория с запасом энергии. */
const TILES = { '1,1': 'generator_mk1', '1,2': 'miner_mk1', '2,1': 'research_center_mk1' };
const setUp = () => {
  S().resetGame();
  resetTickSchedule();
  useGameStore.setState((s) => ({
    grid: {
      ...s.grid,
      tiles: { ...TILES },
      deposits: { ...s.grid.deposits, '1,2': 'ore' },
      depositReserves: { ...s.grid.depositReserves, '1,2': { left: '1e9', total: '1e9' } as never },
      buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '1e6', ore: '0' } },
    },
    buildings: s.buildings.map((b) => ({ ...b, count: Object.values(TILES).filter((id) => id === b.id).length })),
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
    combat: { ...s.combat, nextWaveAt: NOW + 1e12, waveEndsAt: 0 },
  }));
};

/** Прирост руды и очков исследований за `seconds` и пик, если усиление включено или нет. */
const measure = (boosts: GuildBoost[], patch: Partial<GameState> = {}, seconds = 20) => {
  vi.setSystemTime(NOW);
  setUp();
  useGameStore.setState(patch);
  setGuildBoosts(boosts);
  const step = () => {
    vi.advanceTimersByTime(100);
    S().tick(0.1);
  };
  step();
  // По запасу, а не по счётчику «за всё время»: в песочнице он стоит (bigplan 73). Руду здесь никто не тратит.
  const produced = () =>
    Object.values(S().grid.buffers).reduce((sum, cell) => sum.add(cell?.ore ?? 0), D(0));
  const [ore, rp] = [produced(), S().currency.researchPoints];
  for (let i = 0; i < seconds * 10; i += 1) step();
  return {
    ore: produced().sub(ore).toNumber(),
    rp: S().currency.researchPoints.sub(rp).toNumber(),
    peak: D(S().prestige.runPeakValuePerSec ?? 0).toNumber(),
  };
};

beforeEach(() => {
  vi.useFakeTimers();
  // Двойная добыча и прочие броски кубика не должны решать исход сравнения.
  vi.spyOn(Math, 'random').mockReturnValue(0.99);
});
afterEach(() => {
  setGuildBoosts([]);
  vi.restoreAllMocks();
  vi.useRealTimers();
  S().resetGame();
});

describe('шаг игры', () => {
  it('«Общая смена» поднимает выпуск, «Общий архив» — исследования, пик престижа не меняется', () => {
    const plain = measure([]);
    expect(plain.ore).toBeGreaterThan(0);
    expect(plain.rp).toBeGreaterThan(0);
    expect(plain.peak).toBeGreaterThan(0);

    const shift = measure([boost('production', 10)]);
    expect(shift.ore / plain.ore).toBeCloseTo(1.1, 6);
    expect(shift.rp / plain.rp).toBeCloseTo(1, 6);
    expect(shift.peak / plain.peak).toBeCloseTo(1, 6);

    const archive = measure([boost('research', 15)]);
    expect(archive.rp / plain.rp).toBeCloseTo(1.15, 6);
    expect(archive.ore / plain.ore).toBeCloseTo(1, 6);
  });

  it('истёкшее не действует, хотя список ещё не обновился', () => {
    const plain = measure([]);
    expect(measure([boost('production', 10, NOW)]).ore).toBeCloseTo(plain.ore, 9);
  });

  it('в «Карте дня» и «Творческом режиме» усилений нет', () => {
    const patches: Partial<GameState>[] = [
      { daily: { day: '2026-12-24', seed: 1, startedAt: NOW, submittedScore: null } },
      { maps: { ...S().maps, currentMapId: SANDBOX_MAP_ID as MapId } },
    ];
    for (const patch of patches) {
      const plain = measure([], patch);
      const boosted = measure([boost('production', 10), boost('research', 15)], patch);
      expect(plain.ore).toBeGreaterThan(0);
      expect([boosted.ore, boosted.rp]).toEqual([plain.ore, plain.rp]);
    }
  });
});

describe('отсутствие', () => {
  /** Доход за 4 часа, если ушёл с усилением, которое кончится через `left` мс. */
  const away = (boosts?: GuildBoost[], patch: Partial<GameState> = {}) => {
    vi.setSystemTime(NOW);
    S().resetGame();
    useGameStore.setState((s) => ({
      resources: { ...s.resources, ore: { ...s.resources.ore, amount: D(0), max: D(1e9), production: D(1.1) } },
    }));
    useGameStore.setState(patch);
    if (boosts) setGuildBoosts(boosts);
    vi.setSystemTime(NOW + 4 * HOUR);
    S().creditOfflineMining(NOW);
    return S().offlineMining!.gains.find((g) => g.resource === 'ore')!.amount.toNumber();
  };

  it('усиление кончилось через час — остальные три часа без него', () => {
    const always = away([boost('production', 10)]);
    expect(always).toBeCloseTo(1.1 * 4 * 3600 * 0.75, 6);
    expect(away([boost('production', 10, NOW + HOUR)])).toBeCloseTo((1.1 + 3) * 3600 * 0.75, 6);
  });

  it('в «Карте дня» ставка усиления не содержала — и вычитать нечего', () => {
    const daily = { daily: { day: '2026-12-24', seed: 1, startedAt: NOW, submittedScore: null } };
    expect(away([boost('production', 10, NOW + HOUR)], daily)).toBeCloseTo(1.1 * 4 * 3600 * 0.75, 6);
  });

  it('сейв помнит усиления, с которыми посчитаны его ставки', () => {
    setGuildBoosts([boost('production', 10)]);
    expect(buildSavePayload().guildBoosts).toEqual([boost('production', 10)]);
    useGameStore.setState({ daily: { day: '2026-12-24', seed: 1, startedAt: NOW, submittedScore: null } });
    expect(buildSavePayload().guildBoosts).toEqual([]);
  });
});

it('ушёл из гильдии — усиление пропадает сразу', () => {
  vi.setSystemTime(NOW);
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
  const active = [{ kind: 'production' as const, strength: 10, startsAt: NOW - HOUR, endsAt: NOW + HOUR, forMe: true }];
  const boosts = { serverNow: NOW, slots: 1, activeMembers: 5, hours: 24, maxHours: 72, active, offers: [], log: [] };
  useMarketStore.setState({ myGuild: { id: 'g', boosts } as never });
  expect(buildSavePayload().guildBoosts).toHaveLength(1);
  useMarketStore.setState({ myGuild: null });
  expect(buildSavePayload().guildBoosts).toEqual([]);
  vi.unstubAllGlobals();
});
