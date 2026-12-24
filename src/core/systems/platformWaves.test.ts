/** Волны у платформ и сила их врагов (аудит 12.2026, п. 149). */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GalaxyId, PlatformEnemy } from '../gameTypes';
import { ENEMY_DEFINITIONS, calculateEnemyStats, createPlatformEnemy, type EnemyType } from '../constants/enemies';
import { GALAXIES } from '../constants/galaxies';
import { D } from '../math/format';
import { normalizePlatformEnemies, spawnPlatformWave } from './platformWaves';

afterEach(() => vi.restoreAllMocks());

const TYPES = Object.keys(ENEMY_DEFINITIONS) as EnemyType[];

describe('характеристики врага', () => {
  it('на наименьшем уровне враг ровно такой, каким описан в каталоге', () => {
    for (const type of TYPES) {
      const def = ENEMY_DEFINITIONS[type];
      const at = calculateEnemyStats(type, def.minLevel);
      expect(at.maxHp.eq(def.baseHp), type).toBe(true);
      expect(at.dps.eq(def.baseDps), type).toBe(true);
      // Чужая галактика может прислать его вне диапазона — силы это не прибавляет и не отнимает.
      expect(calculateEnemyStats(type, 1).maxHp.eq(def.baseHp), type).toBe(true);
      expect(calculateEnemyStats(type, 999).maxHp.eq(calculateEnemyStats(type, def.maxLevel).maxHp), type).toBe(true);
      expect(calculateEnemyStats(type, def.maxLevel).maxHp.gte(def.baseHp), type).toBe(true);
    }
  });

  it('ни одна галактика не присылает врага в сотни раз сильнее соседней', () => {
    // До правки: «Охотник Пустоты» 22 000 HP вместо 800, древний хранитель — 58 миллионов.
    const strongest = (id: GalaxyId) => {
      const galaxy = GALAXIES[id];
      const top = galaxy.enemyLevelRange![1];
      // Названия без описания в каталоге волна пропускает — здесь так же.
      const known = (galaxy.enemyTypes ?? []).filter((t) => ENEMY_DEFINITIONS[t as EnemyType]);
      return Math.max(...known.map((t) => calculateEnemyStats(t as EnemyType, top).maxHp.toNumber()));
    };
    const ids = Object.keys(GALAXIES) as GalaxyId[];
    for (let i = 1; i < ids.length; i++) {
      expect(strongest(ids[i]) / strongest(ids[i - 1]), `${ids[i - 1]} → ${ids[i]}`).toBeLessThan(12);
    }
  });
});

describe('волна', () => {
  it('у забытой платформы врагов не больше предела', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const galaxy = GALAXIES.galaxy_4_uranium_depths;
    expect(spawnPlatformWave(galaxy, 0)).toHaveLength(3);
    expect(spawnPlatformWave(galaxy, 11)).toHaveLength(1);
    expect(spawnPlatformWave(galaxy, 12)).toHaveLength(0);
  });
});

describe('враги из старого сейва', () => {
  const inflated = (type: EnemyType, level: number, share: number): PlatformEnemy => {
    const def = ENEMY_DEFINITIONS[type];
    const maxHp = def.baseHp.mul(def.hpPerLevel ** (level - 1));
    return { ...createPlatformEnemy(type, level), maxHp, hp: maxHp.mul(share), dps: def.baseDps.mul(def.dpsPerLevel ** (level - 1)) };
  };

  it('посчитанный по старой формуле ослабляется, доля прочности остаётся', () => {
    const type = TYPES.find((t) => ENEMY_DEFINITIONS[t].minLevel >= 10)!;
    const level = ENEMY_DEFINITIONS[type].minLevel;
    const [fixed] = normalizePlatformEnemies('galaxy_5_metal_asteroids', [inflated(type, level, 0.25)]);
    expect(fixed.maxHp.eq(ENEMY_DEFINITIONS[type].baseHp)).toBe(true);
    expect(fixed.hp.div(fixed.maxHp).toNumber()).toBeCloseTo(0.25, 6);
    expect(fixed.dps.eq(ENEMY_DEFINITIONS[type].baseDps)).toBe(true);
  });

  it('нынешнего и незнакомого не трогает — тот же массив', () => {
    const now = [createPlatformEnemy(TYPES[0], 1), { ...createPlatformEnemy(TYPES[0], 1), type: 'нет такого', maxHp: D(1e9) } as never];
    expect(normalizePlatformEnemies('galaxy_1_nebula_beginning', now)).toBe(now);
  });
});
