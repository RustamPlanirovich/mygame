/** Караваны (аудит 12.2026, п. 148): защита меняет исход, а не только цену в панели. */

import { describe, expect, it } from 'vitest';
import type { Caravan, GalaxyId } from '../gameTypes';
import { D } from '../math/format';
import {
  caravanArrivalChance,
  caravanCapacity,
  caravanHull,
  caravanRoute,
  caravanSeconds,
  overCapacity,
  routeRisk,
  stepCaravanBattle,
  type CaravanStepInput,
} from './caravanBattle';
import { trimCargoToCapacity } from '../logistics/cargoInput';

const HOME: GalaxyId = 'galaxy_1_nebula_beginning';
/** Галактика и «Защита», которая к ней разумна: цена уровня — доля цены открытия галактики. */
const ROUTES: Array<[GalaxyId, number]> = [
  ['galaxy_2_gas_giants', 5],
  ['galaxy_3_crystal_belts', 7],
  ['galaxy_4_uranium_depths', 9],
  ['galaxy_5_metal_asteroids', 11],
  ['galaxy_6_energy_nebula', 13],
  ['galaxy_7_ancient_ruins', 15],
];

/** Свой генератор (mulberry32): исход не должен зависеть ни от запуска, ни от соседних тестов. */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const caravan = (to: GalaxyId, defenseLevel: number, over: Partial<Caravan> = {}): Caravan =>
  ({
    id: 'c1',
    fromId: 'main_base',
    toId: 'p1',
    fromGalaxyId: HOME,
    toGalaxyId: to,
    cargo: { steel: D(1) },
    status: 'traveling',
    progress: 0,
    riskLevel: routeRisk(HOME, to),
    defense: D(caravanHull(defenseLevel)),
    maxDefense: D(caravanHull(defenseLevel)),
    ...over,
  }) as Caravan;

const quiet = { now: 0, defenseLevel: 0, escortDps: 0, escortShare: 0 };

/** Один рейс до конца пути или гибели. Время в засаде — тоже время пути, как в игре. */
function trip(start: Caravan, seconds: number, dt: number, step: Partial<CaravanStepInput>): boolean {
  let current = start;
  for (let t = 0; t < seconds; t += dt) {
    const result = stepCaravanBattle(current, { ...quiet, dt, now: t, ...step });
    if (result.event === 'destroyed') return false;
    current = result.caravan;
  }
  return true;
}

function arrived(to: GalaxyId, level: number, trips: number, step: Partial<CaravanStepInput> = {}, dt = 1): number {
  const random = seeded(20261224);
  let ok = 0;
  for (let i = 0; i < trips; i++) if (trip(caravan(to, level), 180, dt, { random, ...step })) ok++;
  return ok / trips;
}

describe('60 рейсов по галактикам', () => {
  it.each(ROUTES)('%s: с «Защитой» %i-го уровня доходит большинство, без неё — заметно меньше', (to, level) => {
    const guarded = arrived(to, level, 60);
    const bare = arrived(to, 0, 60);
    expect(guarded).toBeGreaterThanOrEqual(0.7);
    expect(bare).toBeLessThan(guarded - 0.12);
    expect(bare).toBeGreaterThan(0);
  });
});

describe('шанс дойти на панели', () => {
  it.each(ROUTES)('%s: формула совпадает с боем', (to, level) => {
    for (const defenseLevel of [0, level]) {
      const shown = caravanArrivalChance({ from: HOME, to, seconds: 180, defenseLevel });
      expect(Math.abs(shown - arrived(to, defenseLevel, 3000)), `защита ${defenseLevel}`).toBeLessThan(0.04);
    }
  });

  it('с уместной «Защитой» — около 80–90 %, растёт с уровнем и со скоростью', () => {
    for (const [to, level] of ROUTES) {
      const at = (defenseLevel: number, speed = 0) =>
        caravanArrivalChance({ from: HOME, to, seconds: caravanSeconds(HOME, to, speed), defenseLevel });
      expect(at(level), to).toBeGreaterThan(0.75);
      expect(at(level), to).toBeLessThan(0.95);
      expect(at(level + 5), to).toBeGreaterThan(at(level));
      expect(at(level, 3), to).toBeGreaterThan(at(level));
    }
    // Статья справки называет эти доли словами: два из трёх, два из пяти, один из четырёх.
    const bare = (to: GalaxyId) => caravanArrivalChance({ from: HOME, to, seconds: 180, defenseLevel: 0 });
    expect(bare('galaxy_2_gas_giants')).toBeCloseTo(2 / 3, 1);
    expect(bare('galaxy_4_uranium_depths')).toBeCloseTo(2 / 5, 1);
    expect(bare('galaxy_7_ancient_ruins')).toBeCloseTo(1 / 4, 1);
  });
});

describe('шаг логистики', () => {
  it('исход не зависит от длины шага', () => {
    const at = (dt: number) => arrived('galaxy_4_uranium_depths', 9, 2000, {}, dt);
    expect(Math.abs(at(0.25) - at(1))).toBeLessThan(0.04);
  });

  it('охрана добивает засаду, принимает часть огня и получает опыт', () => {
    const under = stepCaravanBattle(caravan('galaxy_4_uranium_depths', 0), { ...quiet, dt: 1, random: () => 0 });
    expect(under.event).toBe('ambush');
    expect(under.caravan.status).toBe('under_attack');
    const alone = stepCaravanBattle(under.caravan, { ...quiet, dt: 1, random: () => 0.999 });
    const shared = stepCaravanBattle(under.caravan, { ...quiet, dt: 1, random: () => 0.999, escortDps: 200, escortShare: 0.5 });
    const lost = (c: Caravan) => c.maxDefense!.sub(c.defense).toNumber();
    expect(lost(alone.caravan)).toBeGreaterThan(0);
    expect(lost(shared.caravan)).toBeCloseTo(lost(alone.caravan) / 2, 6);
    expect(shared.escortDamage).toBeCloseTo(lost(alone.caravan) / 2, 6);
    let c = shared.caravan;
    let done = shared;
    for (let i = 0; i < 10 && done.event !== 'repelled'; i++) {
      done = stepCaravanBattle(c, { ...quiet, dt: 1, random: () => 0.999, escortDps: 200, escortShare: 0.5 });
      c = done.caravan;
    }
    expect(done.event).toBe('repelled');
    expect(done.kills).toBe(1);
    expect(done.killedLevels).toBeGreaterThan(0);
    expect(c).toMatchObject({ status: 'traveling', underAttackBy: undefined });
  });

  it('караван без охраны, не оторвавшись, гибнет', () => {
    const under = stepCaravanBattle(caravan('galaxy_7_ancient_ruins', 0), { ...quiet, dt: 1, random: () => 0 }).caravan;
    expect(trip(under, 60, 1, { random: () => 0.999 })).toBe(false);
  });

  it('караван из старого сейва получает прочность, а рейдера с уроном в сотни сменяет обычная засада', () => {
    const old = caravan('galaxy_4_uranium_depths', 0, {
      maxDefense: undefined,
      defense: D(10),
      status: 'under_attack',
      underAttackBy: [{ id: 'x', type: 'pirate_raider', level: 9, hp: D(5000), maxHp: D(5000), dps: D(114) } as never],
    });
    const step = stepCaravanBattle(old, { ...quiet, defenseLevel: 4, dt: 1, random: () => 0.999 });
    expect(step.event).toBeNull();
    expect(step.caravan.maxDefense!.toNumber()).toBe(caravanHull(4));
    expect(step.caravan.underAttackBy![0].dps.toNumber()).toBeLessThan(114);
    expect(step.caravan.defense.toNumber()).toBeGreaterThan(caravanHull(4) * 0.9);
  });

  it('вне засады спокойный шаг не создаёт новый объект', () => {
    const c = caravan('galaxy_2_gas_giants', 5);
    expect(stepCaravanBattle(c, { ...quiet, dt: 1, random: () => 0.999 }).caravan).toBe(c);
  });
});

describe('вместимость', () => {
  it('растёт с уровнем; ровно полный караван — не перегруз', () => {
    expect(caravanCapacity(0).toNumber()).toBe(20_000);
    expect(caravanCapacity(1).toNumber()).toBe(24_000);
    expect(overCapacity(D(0.1).add(19_999.7).add(0.2), 0)).toBe(false);
    expect(overCapacity(D(20_001), 0)).toBe(true);
    expect(overCapacity(D(20_001), 1)).toBe(false);
  });

  it('груз обрезается по порядку, лишнее не едет', () => {
    const cut = trimCargoToCapacity([['ore', D(15_000)], ['steel', D(9_000)], ['ice', D(5)]], caravanCapacity(0));
    expect(cut.map(([type, amount]) => [type, amount.toNumber()])).toEqual([['ore', 15_000], ['steel', 5_000]]);
  });
});

it('маршрут назван словами, а не началом id', () => {
  const c = { fromId: 'main_base', toId: 'p1' };
  expect(caravanRoute(c, [{ id: 'p1', name: 'Альфа' }])).toBe('База → «Альфа»');
  expect(caravanRoute(c, [])).toBe('База → «платформы нет»');
});
