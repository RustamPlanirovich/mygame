/**
 * Показанная скорость энергии = настоящая (аудит 12.2026, п. 55–57), на настоящем тике.
 *
 * Что было: шапка показывала паспортный баланс, закреплённый ресурс — другое число, а накопитель
 * менялся с третьей скоростью. При нехватке выпуск резался дважды, а здания из конца каталога
 * стояли, пока первые работали на полную. Чистая часть — в core/systems/energyBalance.test.ts.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { D } from '../core/math/format';
import { availableScenarioSteps } from '../core/constants/scenario';
import { energyNet } from '../core/systems/energyBalance';
import { requiredDepositForBuilding } from '../core/systems/deposits';
import { setTuningOverrides } from '../core/tuning/tuning';
import type { DepositType, GameState } from '../core/gameTypes';
import { applyLoadedSave, resetTickSchedule, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';

const S = () => useGameStore.getState();
const energy = () => D(S().grid.buffers.base?.energy ?? 0).toNumber();
const stock = (id: string) => D(S().grid.buffers.base?.[id as 'ore'] ?? 0).toNumber();

/** Ставит здания готовыми, добытчиков — на свои жилы, и кладёт запас на склад. */
function build(tiles: Record<string, string>, base: Record<string, number>, over: Partial<GameState> = {}) {
  useGameStore.setState((s) => {
    const counts: Record<string, number> = {};
    const deposits = { ...s.grid.deposits };
    const depositReserves = { ...s.grid.depositReserves };
    for (const [key, id] of Object.entries(tiles)) {
      counts[id] = (counts[id] ?? 0) + 1;
      const vein = requiredDepositForBuilding(id) as DepositType | null;
      if (!vein) continue;
      deposits[key] = vein;
      depositReserves[key] = { left: '1e9', total: '1e9' } as never;
    }
    const buffers = { ...s.grid.buffers, base: { ...s.grid.buffers.base } as Record<string, string> };
    for (const [id, amount] of Object.entries(base)) buffers.base[id] = String(amount);
    return {
      grid: { ...s.grid, tiles, deposits, depositReserves, buffers },
      buildings: s.buildings.map((b) => ({ ...b, count: counts[b.id] ?? 0 })),
      randomEvents: { ...s.randomEvents, eventsEnabled: false },
      combat: { ...s.combat, nextWaveAt: Date.now() + 1e12, waveEndsAt: 0 },
      ...over,
    };
  });
}

function run(seconds: number, dt = 0.1) {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    vi.advanceTimersByTime(dt * 1000);
    S().tick(dt);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-23T12:00:00Z'));
  setTuningOverrides({});
  S().resetGame();
  resetTickSchedule();
});

afterEach(() => {
  setTuningOverrides({});
  vi.useRealTimers();
});

/** Три солнечные панели, накопители, шахты, плавильня в экономном режиме, лаборатория. */
const MIXED = {
  '1,1': 'solar_panel_mk1',
  '2,1': 'solar_panel_mk1',
  '0,1': 'solar_panel_mk1',
  '0,2': 'battery_mk1',
  '0,3': 'battery_mk1',
  '1,2': 'miner_mk1',
  '2,2': 'miner_mk1',
  '3,1': 'steel_smelter_mk1',
  '3,2': 'research_center_mk1',
};

describe('показанное и настоящее', () => {
  it.each([0.05, 0.1])('запас меняется ровно с той скоростью, что в шапке (шаг %s с)', (dt) => {
    build(MIXED, { energy: 60, ore: 20, carbon: 20 });
    useGameStore.setState((s) => ({ grid: { ...s.grid, tileSettings: { '3,1': { mode: 'economy' } as never } } }));
    run(20, dt); // простой и сглаживание успокоились
    const before = energy();
    expect(before).toBeGreaterThan(0);
    expect(S().resources.energy.max.toNumber()).toBeGreaterThan(before + 50);
    const shown = energyNet(S()).toNumber();
    run(2, dt);
    expect(Math.abs(shown)).toBeGreaterThan(0.01);
    expect((energy() - before) / 2).toBeCloseTo(shown, 3);
  });

  it('закреплённый ресурс показывает то же число, что шапка, и при полном накопителе', () => {
    build({ '1,1': 'solar_panel_mk1', '1,2': 'miner_mk1' }, { energy: 1e9 });
    run(3);
    const net = energyNet(S());
    expect(net.gt(0)).toBe(true);
    expect(S().resources.energy.production.toString()).toBe(net.toString());
    // Накопитель полон и не растёт: лишнее не вырабатывается, но и не сгорает запас.
    const full = energy();
    run(3);
    expect(energy()).toBeCloseTo(full, 6);
  });

  it('аренда подпрограмм входит в то же число', () => {
    build({ '1,1': 'solar_panel_mk1' }, { energy: 40 });
    run(1);
    const before = S().resources.energy.production.toNumber();
    useGameStore.setState((s) => ({
      demons: { ...s.demons, active: { ...s.demons.active, smart_broker: true } },
    }) as Partial<GameState>);
    run(1);
    expect(S().energyDemonRent.gte(0)).toBe(true);
    expect(before - S().resources.energy.production.toNumber()).toBeCloseTo(
      S().energyDemonRent.add(S().energyOther).toNumber(), 6,
    );
  });

  it('аренда больше выработки: запас стоит у нуля, и баланс у нуля, а не прыгает «+3 / −1»', () => {
    // Панель даёт около 3/с, «Оракул» и «Геолог» просят 4: платятся не в каждый шаг.
    build({ '1,1': 'solar_panel_mk1' }, { energy: 0 });
    useGameStore.setState((s) => ({
      demons: { ...s.demons, active: { ...s.demons.active, oracle: true, geologist: true } },
    }) as Partial<GameState>);
    run(15);
    const before = energy();
    let shown = 0;
    const seen: number[] = [];
    for (let i = 0; i < 50; i++) {
      run(0.1);
      seen.push(energyNet(S()).toNumber());
      shown += seen[i] * 0.1;
    }
    expect(S().energyDemonRent.gt(0)).toBe(true);
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(0.5);
    expect(Math.abs((energy() - before - shown) / 5)).toBeLessThan(0.1);
  });

  it('энергия, на которую «Брокер» меняет излишки, входит в то же число', () => {
    build({ '1,1': 'solar_panel_mk1' }, { energy: 5, ore: 1e6 }, {
      demons: { ...S().demons, active: { ...S().demons.active, smart_broker: true } },
    } as Partial<GameState>);
    // Склад руды полон, запас энергии держим у дна: брокеру всегда есть что менять и куда складывать.
    const step = () => {
      useGameStore.setState((s) => ({
        grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '5', ore: s.resources.ore.max.toString() } } },
      }));
      run(0.1);
      return (energy() - 5) / 0.1;
    };
    // Цена на рынке базы дрожит случайно каждый шаг, а показ сглажен и идёт за ней с задержкой: сравнение
    // с мгновенным числом падало через раз. Без дрожания обе стороны обязаны сойтись.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    let real = 0;
    for (let i = 0; i < 300; i++) real = step(); // сглаживание успокоилось
    random.mockRestore();
    const withoutBroker = S().energyProduction.sub(S().energyConsumption).sub(S().energyDemonRent).toNumber();
    expect(real).toBeGreaterThan(withoutBroker + 0.5); // брокер действительно торгует
    const shown = energyNet(S()).toNumber();
    expect(Math.abs(shown - real)).toBeLessThan(Math.abs(real) * 0.02);
  });

  it('мегаструктура, чья энергия стоит в шапке, действительно её даёт (п. 69)', () => {
    build({ '1,2': 'miner_mk1' }, { energy: 0 });
    useGameStore.setState((s) => ({
      resources: { ...s.resources },
      megastructures: {
        ...s.megastructures,
        built: { dyson_sphere: { completedAt: 0, buildProgress: 100, active: true } } as never,
      },
    }));
    run(1);
    expect(S().energyProduction.toNumber()).toBeGreaterThanOrEqual(100_000);
    expect(energy()).toBeGreaterThan(0);
  });
});

describe('нехватка наказывает один раз и всех одинаково (п. 57)', () => {
  /** Руда и лёд за 10 секунд при заданной выработке. Здания — из начала и из конца списка добытчиков. */
  const mined = (stations: number) => {
    S().resetGame();
    resetTickSchedule();
    const tiles: Record<string, string> = {};
    for (let i = 0; i < stations; i++) tiles[`${i},0`] = 'generator_mk1';
    for (let i = 0; i < 3; i++) {
      tiles[`${i},1`] = 'miner_mk1';
      tiles[`${i},2`] = 'ice_extractor_mk1';
    }
    build(tiles, { energy: 0, ore: 0, ice: 0 });
    run(25); // разгон: сначала наполняется буфер клетки, потом груз едет на склад
    const ore = stock('ore');
    const ice = stock('ice');
    run(10);
    return { ore: stock('ore') - ore, ice: stock('ice') - ice, efficiency: S().energyEfficiency };
  };

  it('половина энергии — половина выпуска, а не четверть, и у обоих видов шахт', () => {
    const half = mined(5);
    expect(half.efficiency).toBeGreaterThan(0.2);
    expect(half.efficiency).toBeLessThan(0.9);
    const full = (() => {
      const saved = mined(5);
      useGameStore.setState((s) => ({
        grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '1e6' } } },
      }));
      const ore = stock('ore');
      const ice = stock('ice');
      run(10);
      expect(S().energyEfficiency).toBe(1);
      return { ...saved, ore: stock('ore') - ore, ice: stock('ice') - ice };
    })();
    expect(half.ore / full.ore).toBeCloseTo(half.efficiency, 1);
    expect(half.ice / full.ice).toBeCloseTo(half.efficiency, 1);
  });
});

describe('плата зданий без выпуска (п. 55)', () => {
  const LAB = { '1,1': 'solar_panel_mk1', '1,2': 'research_center_mk1' };

  it('верхняя доля 0 выключает плату целиком', () => {
    build(LAB, { energy: 40 }, { energySupportShare: 1 });
    run(1);
    expect(S().energyConsumption.toNumber()).toBeGreaterThan(0);
    setTuningOverrides({ 'energy.support_max_share': 0 });
    run(0.2);
    expect(S().energyConsumption.toNumber()).toBe(0);
    expect(S().energyFlow.supportFull).toBeGreaterThan(0);
  });

  it('сейв без доли начинает с нуля, доля растёт и переживает сохранение', () => {
    build(LAB, { energy: 40 });
    const old = JSON.parse(JSON.stringify(serializeGame(S())));
    delete old.energy.supportShare;
    applyLoadedSave(old);
    expect(S().energySupportShare).toBe(0);
    run(36, 1);
    expect(S().energySupportShare).toBeCloseTo(0.001, 6);
    applyLoadedSave(JSON.parse(JSON.stringify(serializeGame(S()))));
    expect(S().energySupportShare).toBeCloseTo(0.001, 6);
  });

  it('новая партия начинает с нуля, престиж набранную долю не сбрасывает', () => {
    expect(S().energySupportShare).toBe(0);
    useGameStore.setState((s) => ({
      energySupportShare: 0.4,
      prestige: { ...s.prestige, runPeakValuePerSec: D(100) },
      scenario: { ...s.scenario, completedIds: availableScenarioSteps(0).map((step) => step.id) },
    }));
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(1);
    expect(S().energySupportShare).toBe(0.4);
    S().resetGame();
    expect(S().energySupportShare).toBe(0);
  });

  it('старой базе говорят, чего не хватит, один раз', () => {
    build({ ...LAB, '2,2': 'research_center_mk1', '2,1': 'research_center_mk1' }, { energy: 40 }, { energySupportShare: 0 });
    run(40);
    const said = S().galaxies.notifications.filter((n) => n.title === 'Энергии скоро не хватит');
    expect(said).toHaveLength(1);
    expect(said[0].message).toMatch(/В конце не хватит .+\/с — это \d+ × «/);
  });
});
