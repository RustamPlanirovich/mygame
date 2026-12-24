import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import type { Building } from '../gameTypes';
import {
  PLATFORM_BASE_SHIELD_REGEN,
  applyPlatformDamage,
  computePlatformDefense,
  computePlatformThreat,
  platformBuildLock,
  platformDefenseDps,
  type PlatformThreatInput,
} from './platformDefense';
import { TECHNOLOGIES } from '../constants/technologies';

const NOW = 1_000_000;

/** Минимальный каталог: только те поля, которые читает модуль. */
const catalog = (): Map<string, Building> =>
  new Map(
    [
      { id: 'defense_turret_mk1', combat: { dps: D(25), energyPerSecond: D(8) } },
      { id: 'defense_turret_mk2', combat: { dps: D(60), energyPerSecond: D(15) } },
      {
        id: 'shield_generator_mk1',
        defense: { shieldMaxHp: D(500), shieldRegenPerSecond: D(10), energyPerSecond: D(20) },
      },
      { id: 'radar_station_mk1' },
      { id: 'armor_plating_mk1' },
      { id: 'turret_mk1', combat: { dps: D(12), energyPerSecond: D(4) } },
      { id: 'iron_mine' },
    ].map((b) => [b.id, b as unknown as Building]),
  );

const defense = (tiles: Record<string, string>, over: Partial<Parameters<typeof computePlatformDefense>[0]> = {}) =>
  computePlatformDefense({ tiles, buildingsById: catalog(), ...over });

describe('computePlatformDefense', () => {
  it('пустая платформа: стволов нет, щит регенерирует базовым темпом', () => {
    const d = defense({});
    expect(d.turretCount).toBe(0);
    expect(d.turretDps.toNumber()).toBe(0);
    expect(d.shieldRegenPerSecond.toNumber()).toBe(PLATFORM_BASE_SHIELD_REGEN);
  });

  it('DPS берётся из каталога, а Mk.II не «считается за две Mk.I»', () => {
    const d = defense({ '0,0': 'defense_turret_mk1', '1,0': 'defense_turret_mk2' });
    expect(d.turretCount).toBe(2);
    expect(d.turretDps.toNumber()).toBe(85);
  });

  it('турель главной базы платформу не защищает', () => {
    const d = defense({ '0,0': 'turret_mk1', '1,0': 'iron_mine' });
    expect(d.turretCount).toBe(0);
    expect(d.turretDps.toNumber()).toBe(0);
  });

  it('строящаяся и выключенная турели в бою не участвуют', () => {
    const tiles = { '0,0': 'defense_turret_mk1', '1,0': 'defense_turret_mk1', '2,0': 'defense_turret_mk1' };
    const d = defense(tiles, {
      tileJobs: { '0,0': { kind: 'build' } },
      tileDisabled: { '1,0': true },
    });
    expect(d.turretCount).toBe(1);
    expect(d.turretDps.toNumber()).toBe(25);
  });

  it('генератор щита прибавляет реген к базовому', () => {
    const d = defense({ '0,0': 'shield_generator_mk1' });
    expect(d.shieldCount).toBe(1);
    expect(d.shieldRegenPerSecond.toNumber()).toBe(PLATFORM_BASE_SHIELD_REGEN + 10);
  });

  it('радар наводит турели: +25 % урона за радар, складываются только два', () => {
    const one = defense({ '0,0': 'defense_turret_mk1', '1,0': 'radar_station_mk1' });
    expect(one.radarCount).toBe(1);
    expect(one.radarDpsMultiplier).toBeCloseTo(1.25);
    expect(one.turretDps.toNumber()).toBeCloseTo(31.25);

    const three = defense({
      '0,0': 'defense_turret_mk1',
      '1,0': 'radar_station_mk1',
      '2,0': 'radar_station_mk1',
      '3,0': 'radar_station_mk1',
    });
    expect(three.radarCount).toBe(3);
    expect(three.turretDps.toNumber()).toBeCloseTo(37.5);
  });

  it('радар без турелей урона не создаёт', () => {
    const d = defense({ '0,0': 'radar_station_mk1' });
    expect(d.turretDps.toNumber()).toBe(0);
  });

  it('бронепластины складываются умножением: одна — 70 % урона, две — 49 %', () => {
    expect(defense({}).damageTakenMultiplier).toBe(1);
    expect(defense({ '0,0': 'armor_plating_mk1' }).damageTakenMultiplier).toBeCloseTo(0.7);
    const two = defense({ '0,0': 'armor_plating_mk1', '1,0': 'armor_plating_mk1' });
    expect(two.armorCount).toBe(2);
    expect(two.damageTakenMultiplier).toBeCloseTo(0.49);
  });

  it('строящаяся бронепластина урон не режет', () => {
    const d = defense({ '0,0': 'armor_plating_mk1' }, { tileJobs: { '0,0': { kind: 'build' } } });
    expect(d.armorCount).toBe(0);
    expect(d.damageTakenMultiplier).toBe(1);
  });
});

describe('applyPlatformDamage', () => {
  const hull = (shieldHp: number, armor: number, hp: number) => ({
    shieldHp: D(shieldHp),
    armor: D(armor),
    hp: D(hp),
  });
  const nums = (h: ReturnType<typeof applyPlatformDamage>) => [
    h.shieldHp.toNumber(),
    h.armor.toNumber(),
    h.hp.toNumber(),
  ];

  it('урон идёт щит → броня → корпус; броня списывает половину удара', () => {
    // 100 в щит, остаток 200 в броню: списано 100 брони, до корпуса не дошло.
    expect(nums(applyPlatformDamage(hull(100, 500, 1000), D(300)))).toEqual([0, 400, 1000]);
    // Броня 50 гасит 100 урона, остальные 50 — корпусу.
    expect(nums(applyPlatformDamage(hull(0, 50, 1000), D(150)))).toEqual([0, 0, 950]);
  });

  it('бронепластины режут урон до щита', () => {
    expect(nums(applyPlatformDamage(hull(100, 0, 1000), D(100), 0.5))).toEqual([50, 0, 1000]);
  });

  it('корпус не уходит в минус', () => {
    expect(nums(applyPlatformDamage(hull(0, 0, 10), D(1000)))).toEqual([0, 0, 0]);
  });
});

describe('platformDefenseDps', () => {
  it('обесточенные турели не стреляют, а приписанные корабли — стреляют', () => {
    const d = defense({ '0,0': 'defense_turret_mk1', '1,0': 'defense_turret_mk2' });
    expect(platformDefenseDps(d, 0).toNumber()).toBe(0);
    expect(platformDefenseDps(d, 0, D(40)).toNumber()).toBe(40);
  });

  it('дефицит энергии режет урон турелей пропорционально', () => {
    const d = defense({ '0,0': 'defense_turret_mk1' });
    expect(platformDefenseDps(d, 0.5).toNumber()).toBe(12.5);
    expect(platformDefenseDps(d, 1).toNumber()).toBe(25);
  });

  it('эффективность за пределами 0..1 не ломает урон', () => {
    const d = defense({ '0,0': 'defense_turret_mk1' });
    expect(platformDefenseDps(d, 5).toNumber()).toBe(25);
    expect(platformDefenseDps(d, Number.NaN).toNumber()).toBe(0);
  });
});

const threat = (over: Partial<PlatformThreatInput> = {}): PlatformThreatInput => ({
  hp: D(1000),
  maxHp: D(1000),
  armor: D(200),
  shieldHp: D(500),
  enemies: [],
  defenseDps: D(0),
  now: NOW,
  ...over,
});

describe('computePlatformThreat', () => {
  it('без врагов — тишина и срок следующей волны', () => {
    const t = computePlatformThreat(threat({ nextWaveAt: NOW + 42_000 }));
    expect(t.level).toBe('calm');
    expect(t.underAttack).toBe(false);
    expect(t.secondsToDestruction).toBeNull();
    expect(t.secondsToNextWave).toBe(42);
  });

  it('запас прочности = щит + броня×2 + корпус', () => {
    const t = computePlatformThreat(threat({ enemies: [{ hp: D(100), dps: D(20) }] }));
    // 500 щита + 200 брони, гасящей 50% (значит 400 урона) + 1000 корпуса.
    expect(t.effectiveHp.toNumber()).toBe(1900);
    expect(t.secondsToDestruction).toBeCloseTo(95);
  });

  it('без обороны платформа обречена, срок считается по текущему урону', () => {
    const t = computePlatformThreat(
      threat({ hp: D(100), armor: D(0), shieldHp: D(0), enemies: [{ hp: D(50), dps: D(10) }] }),
    );
    expect(t.level).toBe('undefended');
    expect(t.incomingDps.toNumber()).toBe(10);
    expect(t.secondsToDestruction).toBeCloseTo(10);
    expect(t.secondsToClear).toBeNull();
  });

  it('оборона держит, если добьёт волну раньше, чем платформа развалится', () => {
    const t = computePlatformThreat(
      threat({ enemies: [{ hp: D(100), dps: D(20) }], defenseDps: D(50) }),
    );
    expect(t.level).toBe('holding');
    expect(t.secondsToClear).toBeCloseTo(2);
  });

  it('оборона не справляется — это «losing», а не «держит»', () => {
    const t = computePlatformThreat(
      threat({
        hp: D(50),
        armor: D(0),
        shieldHp: D(0),
        enemies: [{ hp: D(10_000), dps: D(100) }],
        defenseDps: D(1),
      }),
    );
    expect(t.level).toBe('losing');
    expect(t.secondsToDestruction).toBeCloseTo(0.5);
  });

  it('добитые враги не стреляют и не считаются целями', () => {
    const t = computePlatformThreat(
      threat({ enemies: [{ hp: D(0), dps: D(999) }], defenseDps: D(10) }),
    );
    expect(t.enemies).toBe(0);
    expect(t.incomingDps.toNumber()).toBe(0);
    expect(t.level).toBe('calm');
  });

  it('бронепластины уменьшают урон по платформе и продлевают срок', () => {
    const t = computePlatformThreat(
      threat({
        hp: D(100),
        armor: D(0),
        shieldHp: D(0),
        enemies: [{ hp: D(50), dps: D(10) }],
        damageTakenMultiplier: 0.5,
      }),
    );
    expect(t.incomingDps.toNumber()).toBe(5);
    expect(t.secondsToDestruction).toBeCloseTo(20);
  });

  it('у врага без dps в сейве урон считается дефолтным', () => {
    const t = computePlatformThreat(threat({ enemies: [{ hp: D(10) }] }));
    expect(t.incomingDps.toNumber()).toBe(10);
  });

  it('уничтоженная платформа — destroyed, а не «беззащитна»', () => {
    const t = computePlatformThreat(
      threat({ hp: D(0), enemies: [{ hp: D(10), dps: D(5) }] }),
    );
    expect(t.level).toBe('destroyed');
    expect(t.underAttack).toBe(false);
    expect(t.hullRatio).toBe(0);
  });
});

describe('platformBuildLock: платформа — только когда её есть чем защитить (bigplan 58)', () => {
  it('без турели платформы строить нельзя и называется технология турели Mk.I', () => {
    expect(platformBuildLock({ basic_mining: true })).toBe('defense_systems');
    // Не строкой из воздуха: это ровно та технология, что открывает турель платформы.
    expect(TECHNOLOGIES.defense_systems.unlocks.buildings).toContain('defense_turret_mk1');
  });

  it('с «Защитными системами» строить можно', () => {
    expect(platformBuildLock({ defense_systems: true })).toBeNull();
  });

  it('радар и оружейный завод без турели замок не снимают: стрелять по-прежнему нечем', () => {
    expect(platformBuildLock({ advanced_weapons: true, radar_tech: true })).toBe('defense_systems');
  });
});

describe('политика и улучшение «Защита» в обороне платформы (аудит 12.2026, пп. 149, 164)', () => {
  const tiles = { '0,0': 'defense_turret_mk1', '1,0': 'armor_plating_mk1' };

  it('«Укрепление обороны»: урон турелей ×2, урон по платформе вдвое меньше', () => {
    const plain = defense(tiles);
    const fortified = defense(tiles, { policy: { damage: 1, defense: 2 } });
    expect(fortified.turretDps.div(plain.turretDps).toNumber()).toBeCloseTo(2, 9);
    expect(fortified.damageTakenMultiplier).toBeCloseTo(plain.damageTakenMultiplier / 2, 9);
    // Политика на урон прочности не прибавляет.
    const angry = defense(tiles, { policy: { damage: 1.5, defense: 1 } });
    expect(angry.turretDps.div(plain.turretDps).toNumber()).toBeCloseTo(1.5, 9);
    expect(angry.damageTakenMultiplier).toBe(plain.damageTakenMultiplier);
  });

  it('уровень «Защиты» ускоряет собственное восстановление щита, но не генераторы', () => {
    const own = (level: number, extra: Record<string, string> = {}) => defense(extra, { defenseLevel: level }).shieldRegenPerSecond.toNumber();
    expect(own(0)).toBe(PLATFORM_BASE_SHIELD_REGEN);
    expect(own(3)).toBeCloseTo(PLATFORM_BASE_SHIELD_REGEN * 1.3 ** 3, 9);
    expect(own(3, { '0,0': 'shield_generator_mk1' }) - own(3)).toBeCloseTo(10, 9);
  });
});
