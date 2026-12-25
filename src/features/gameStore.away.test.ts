/**
 * Отлучка сходится с живой игрой (bigplan 77).
 *
 * Чистый расчёт отрезками проверяет awayRun.test.ts. Здесь — то, чего он не видит: ставки, которые записал
 * настоящий шаг, и начисление на склад базы. Главная проверка — одна и та же база прожила время с игроком и без
 * него: при доле 100 % разницы быть не должно.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { D } from '../core/math/format';
import type { GameState, ResourceType } from '../core/gameTypes';
import { setTuningOverrides } from '../core/tuning/tuning';
import { forecastAway } from '../core/systems/awayForecast';
import { baseOutputMeter } from '../core/systems/outputMeter';

const S = () => useGameStore.getState();
const START = 1_800_000_000_000;
let now = START;

const ORE: Record<string, string> = {
  miner_mk1: 'ore', carbon_harvester_mk1: 'carbon', ice_harvester_mk1: 'ice', titanium_mine_mk1: 'titanium',
};

/** База по списку зданий: станции вперемежку, чтобы сеть доставала до каждой клетки. */
function place(ids: string[], stock: Partial<Record<ResourceType, number>> = {}): string[] {
  now = START;
  S().resetGame();
  const tiles: Record<string, string> = {};
  const deposits: Record<string, string> = {};
  const keys: string[] = [];
  ids.forEach((id, i) => {
    const key = `${i % 6},${Math.floor(i / 6)}`;
    keys.push(key);
    tiles[key] = id;
    if (ORE[id]) deposits[key] = ORE[id];
  });
  const counts: Record<string, number> = {};
  for (const id of ids) counts[id] = (counts[id] ?? 0) + 1;
  useGameStore.setState((s) => {
    const base: Record<string, string> = {};
    for (const [k, v] of Object.entries(stock)) base[k] = String(v);
    const resources = { ...s.resources };
    for (const key of Object.keys(resources) as ResourceType[]) {
      const amount = stock[key] ?? 0;
      base[key] = String(amount);
      resources[key] = { ...resources[key], amount: D(amount) };
    }
    return {
      grid: {
        ...s.grid, tiles, deposits: deposits as GameState['grid']['deposits'], depositReserves: {}, tileJobs: {},
        tileLevels: Object.fromEntries(keys.map((k) => [k, 1])), buffers: { base },
      },
      resources,
      buildings: s.buildings.map((b) => ({ ...b, count: counts[b.id] ?? 0 })),
      combat: { ...s.combat, nextWaveAt: now + 1e12, waveEndsAt: 0 },
      market: { ...s.market, nextUpdateAt: now + 1e12 },
      randomEvents: { ...s.randomEvents, eventsEnabled: false },
      culture: { ...s.culture },
    };
  });
  return keys;
}

const live = (seconds: number) => {
  for (let i = 0; i < seconds * 5; i += 1) {
    now += 200;
    S().tick(0.2);
  }
};
const leave = (seconds: number) => {
  const since = now;
  now += seconds * 1000;
  S().creditOfflineMining(since);
};
const stockOf = (...ids: ResourceType[]) => Object.fromEntries(ids.map((id) => [id, S().resources[id].amount.toNumber()]));

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  setTuningOverrides({});
});
afterEach(() => {
  setTuningOverrides({});
  vi.restoreAllMocks();
});

const MIX = [
  'solar_panel_mk1', 'miner_mk1', 'solar_panel_mk1', 'carbon_harvester_mk1', 'solar_panel_mk1', 'miner_mk1',
  'steel_smelter_mk1', 'solar_panel_mk1', 'miner_mk1', 'solar_panel_mk1', 'carbon_harvester_mk1', 'solar_panel_mk1',
];

describe('база живёт одинаково с игроком и без него', () => {
  const compare = (ids: string[], stock: Partial<Record<ResourceType, number>>, seconds: number, watch: ResourceType[], spare = 0.03) => {
    setTuningOverrides({ 'offline.efficiency': 1 });
    place(ids, stock);
    live(60);
    live(seconds);
    const played = stockOf(...watch);
    place(ids, stock);
    live(60);
    leave(seconds);
    const away = stockOf(...watch);
    for (const id of watch) {
      const room = S().resources[id].max.toNumber() * 0.01 + 2;
      expect(away[id], `${id}: живьём ${played[id]}`).toBeGreaterThan(played[id] * (1 - spare) - room);
      expect(away[id], `${id}: живьём ${played[id]}`).toBeLessThan(played[id] * (1 + spare) + room);
    }
  };

  it('при доле 100 % отлучка даёт то же, что живые шаги', () => {
    compare(MIX, { ore: 50, carbon: 50 }, 900, ['ore', 'carbon', 'steel', 'energy']);
  });

  it('и когда не хватает энергии', () => {
    compare(MIX.map((id, i) => (id === 'solar_panel_mk1' && i > 2 ? 'miner_mk1' : id)), { ore: 50, carbon: 50, energy: 300 }, 600, ['ore', 'carbon', 'steel', 'energy'], 0.05);
  });

  it('и когда станция живёт на топливе, а сырья — на пару минут', () => {
    compare(
      ['gas_power_plant_mk1', 'steel_smelter_mk1', 'steel_smelter_mk1', 'solar_panel_mk1', 'carbon_harvester_mk1', 'miner_mk1'],
      { ore: 40, carbon: 400, natural_gas: 60, energy: 100 }, 400, ['ore', 'carbon', 'steel', 'natural_gas'], 0.06,
    );
  });
});

describe('отлучка с настоящей базы', () => {
  it('дважды по часу — то же, что раз по два', () => {
    const ids = ['ore', 'carbon', 'steel', 'energy'] as const;
    // Клетка улучшается ещё час и двадцать минут: граница отрезка лежит во второй половине.
    const prepare = () => {
      place(MIX, { ore: 50, carbon: 900, energy: 20 });
      live(5);
      useGameStore.setState((s) => ({
        grid: { ...s.grid, tileJobs: { '1,0': { kind: 'upgrade', buildingId: 'miner_mk1', startedAt: now, duration: 4800_000, targetLevel: 9 } } },
        signalInterception: { ...s.signalInterception, activeBoosts: [{ type: 'production', multiplier: 7, startedAt: now, expiresAt: now + 3700_000 } as never] },
      }));
    };
    prepare();
    leave(2 * 3600);
    const once = stockOf(...ids);
    prepare();
    leave(3600);
    leave(3600);
    const twice = stockOf(...ids);
    // Два расчёта — два измерительных шага по 0,2 с: разница не больше их выпуска.
    for (const id of ids) expect(Math.abs(twice[id] - once[id])).toBeLessThan(5);
    expect(S().grid.tileLevels!['1,0']).toBe(9);
  });

  it('завод без сырья показывает, что потрачено и на сколько хватило', () => {
    place(['solar_panel_mk1', 'steel_smelter_mk1', 'solar_panel_mk1'], { ore: 31, carbon: 5000 });
    live(1);
    leave(3 * 3600);
    const { spent, gains, starving, work } = S().offlineMining!;
    const ore = spent.find((row) => row.resource === 'ore')!;
    expect(ore.amount.toNumber()).toBeGreaterThan(20);
    expect(ore.lastedSeconds).toBeGreaterThan(5);
    expect(ore.lastedSeconds).toBeLessThan(120);
    expect(S().resources.ore.amount.toNumber()).toBeLessThan(1);
    // Стали — столько, на сколько хватило руды, а не на три часа работы.
    expect(gains.find((g) => g.resource === 'steel')!.amount.toNumber()).toBeLessThan(40);
    expect(starving[0]).toMatchObject({ resource: 'ore', building: 'steel_smelter_mk1', tiles: ['1,0'] });
    expect(work.kind).toBe('stopped');
  });

  it('буст платится, только пока шёл', () => {
    const steps = (multiplier: number) => {
      place(['solar_panel_mk1', 'miner_mk1', 'solar_panel_mk1']);
      live(1);
      if (multiplier > 1) {
        useGameStore.setState((s) => ({ signalInterception: { ...s.signalInterception, activeBoosts: [{ type: 'production', multiplier, startedAt: now, expiresAt: now + 30_000 } as never] } }));
        S().tick(0.2);
      }
      leave(600);
      return S().resources.ore.amount.toNumber();
    };
    const plain = steps(1);
    const boosted = steps(7);
    // Час минус тридцать секунд обычной работы и тридцать — в семь раз быстрее.
    expect(boosted / plain).toBeGreaterThan((600 + 6 * 30) / 600 - 0.05);
    expect(boosted / plain).toBeLessThan((600 + 6 * 30) / 600 + 0.05);
    expect(S().signalInterception.activeBoosts).toHaveLength(1);
  });

  it('здание, которое достроилось через пять секунд после ухода, работает всю отлучку', () => {
    const mined = (job: boolean) => {
      place(['solar_panel_mk1', 'miner_mk1', 'solar_panel_mk1']);
      live(1);
      if (job) {
        useGameStore.setState((s) => ({
          grid: { ...s.grid, tileJobs: { '1,0': { kind: 'upgrade', buildingId: 'miner_mk1', startedAt: now - 1000, duration: 6000, targetLevel: 2 } } },
        }));
        S().tick(0.2);
      }
      leave(600);
      return S().resources.ore.amount.toNumber();
    };
    const plain = mined(false);
    const upgraded = mined(true);
    expect(upgraded / plain).toBeGreaterThan(1.9);
    expect(S().offlineMining!.done).toEqual([{ tile: '1,0', building: 'miner_mk1', kind: 'upgrade', level: 2 }]);
  });

  it('товар, который при игроке продаёт Брокер, за отлучку ложится на склад', () => {
    place(['solar_panel_mk1', 'miner_mk1', 'solar_panel_mk1', 'miner_mk1', 'solar_panel_mk1', 'solar_panel_mk1'], { energy: 400, ore: 100 });
    useGameStore.setState((s) => ({
      demons: { ...s.demons, active: { ...s.demons.active, smart_broker: true } },
      grid: { ...s.grid, tileSettings: { '1,0': { mode: 'normal', autoSell: [{ resource: 'ore', enabled: true, threshold: 0, minPrice: 0 }] } as never } },
    }));
    live(30);
    const before = S().resources.ore.amount.toNumber();
    const credits = S().currency.credits.toNumber();
    leave(3600);
    const ore = S().offlineMining!.gains.find((g) => g.resource === 'ore')!;
    expect(ore.capped).toBe(true);
    expect(S().resources.ore.amount.toNumber()).toBeGreaterThan(before);
    expect(S().resources.ore.amount.toNumber()).toBeCloseTo(S().resources.ore.max.toNumber(), 0);
    expect(S().currency.credits.toNumber() - credits).toBeLessThan(200);
  });

  it('содержание политики списано за всё время, а без влияния политика погасла', () => {
    const away = (influence: number) => {
      place(['solar_panel_mk1', 'miner_mk1', 'solar_panel_mk1']);
      useGameStore.setState((s) => ({
        currency: { ...s.currency, influence: D(influence) },
        politics: { ...s.politics, activePolicies: ['overtime'] as never },
      }));
      live(1);
      leave(600);
      return S().offlineMining!;
    };
    const rich = away(1000);
    expect(rich.policies!.spent.toNumber()).toBeGreaterThan(20);
    expect(S().currency.influence.toNumber()).toBeCloseTo(1000 - rich.policies!.spent.toNumber(), 0);
    const richOre = S().resources.ore.amount.toNumber();
    const broke = away(5);
    expect(broke.policies!.offAfter).toBeGreaterThan(0);
    expect(S().resources.ore.amount.toNumber()).toBeLessThan(richOre);
    S().tick(0.2);
    S().tick(0.2);
    expect(S().politics.activePolicies).toEqual([]);
  });

  it('«если уйти сейчас» обещает ровно то, что потом скажет окно', () => {
    place(MIX, { ore: 300, carbon: 600, energy: 200 });
    live(5);
    const forecast = forecastAway(S(), baseOutputMeter, now)!;
    expect(forecast.stops.length).toBeGreaterThan(1);
    leave(12 * 3600);
    const report = S().offlineMining!;
    for (const stop of forecast.stops) {
      const told = stop.kind === 'full'
        ? report.gains.find((g) => g.resource === stop.resource)?.fullAfter
        : report.spent.find((x) => x.resource === stop.resource)?.lastedSeconds;
      // Перед начислением проходит один измерительный шаг, отсюда доли секунды.
      expect(Math.abs((told ?? NaN) - stop.after), `${stop.resource}: ${told} против ${stop.after}`).toBeLessThan(5);
    }
    expect(forecast.stops.map((x) => x.after)).toEqual(forecast.stops.map((x) => x.after).sort((a, b) => a - b));
  });

  it('большая база считается за доли секунды', () => {
    const goods = S().buildings.filter((b) => Object.keys(b.production ?? {}).some((r) => r !== 'energy')).map((b) => b.id);
    const ids = Array.from({ length: 900 }, (_, i) => (i % 3 === 0 ? 'solar_panel_mk1' : goods[(i * 7) % goods.length]));
    place(ids, Object.fromEntries((Object.keys(S().resources) as ResourceType[]).map((r) => [r, 300])));
    useGameStore.setState((s) => ({ grid: { ...s.grid, width: 40, height: 160 } }));
    live(2);
    const startedAt = performance.now();
    leave(12 * 3600);
    const ms = performance.now() - startedAt;
    console.log(`отлучка с базы на 900 зданий (${goods.length} видов): ${ms.toFixed(0)} мс`);
    expect(ms).toBeLessThan(900);
  });
});
