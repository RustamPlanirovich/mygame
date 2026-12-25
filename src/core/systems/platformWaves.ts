/**
 * ВОЛНЫ У ПЛАТФОРМ (аудит 12.2026, п. 149).
 *
 * Жило прямо в тике и второй копией в действии, которое никто не вызывал; ни срока, ни размера
 * волны, ни силы врагов галактики в редакторе не было. Здесь — только «кто прилетел»: стрельба и
 * урон остаются в `platformDefense.ts`.
 */

import type { Galaxy, PlatformEnemy } from '../gameTypes';
import {
  bossesBetween,
  createPlatformEnemy,
  ENEMY_DEFINITIONS,
  getBossForLevel,
  normalizePlatformEnemy,
  type EnemyType,
} from '../constants/enemies';
import { GALAXIES } from '../constants/galaxies';
import { balanceNumber, tuneFields } from '../tuning/balance';
import type { NumberParam } from '../tuning/tuning';

export const PLATFORM_WAVE_INTERVAL_SECONDS = balanceNumber({
  key: 'platform.wave_interval_seconds',
  group: 'Платформы',
  section: 'Волны',
  label: 'Время между волнами у платформы',
  unit: 'с',
  default: 120,
  min: 10,
  max: 86_400,
  step: 10,
});
/** Отсрочка первой волны у новой платформы: её же называет вопрос перед оплатой (bigplan 71, А8). */
export const PLATFORM_FIRST_WAVE_SECONDS = balanceNumber({
  key: 'platform.first_wave_seconds',
  group: 'Платформы',
  section: 'Волны',
  label: 'Первая волна после постройки платформы',
  unit: 'с',
  default: 120,
  min: 10,
  max: 86_400,
  step: 10,
});
const PLATFORM_WAVE_MAX_ENEMIES = balanceNumber({
  key: 'platform.wave_max_enemies',
  group: 'Платформы',
  section: 'Волны',
  label: 'Наибольшее число врагов в волне',
  hint: 'В волне от одного до этого числа',
  default: 3,
  min: 1,
  max: 50,
  int: true,
});
/*
 * Неотбитые волны складываются, и без предела у забытой платформы копились сотни врагов: каждый
 * шаг обходил их всех, а отбиться было уже нельзя никакой достройкой.
 */
const PLATFORM_ENEMY_CAP = balanceNumber({
  key: 'platform.enemy_cap',
  group: 'Платформы',
  section: 'Волны',
  label: 'Сколько врагов может собраться у одной платформы',
  hint: 'Пока их столько, новая волна не прилетает',
  default: 12,
  min: 1,
  max: 200,
  int: true,
});

const powerByGalaxy: Record<string, NumberParam> = {};
for (const galaxy of Object.values(GALAXIES)) {
  powerByGalaxy[galaxy.id] = balanceNumber({
    key: `galaxies.${galaxy.id}.enemy_power`,
    group: 'Галактики',
    section: galaxy.name,
    label: 'Сила врагов у платформ',
    hint: 'Множитель прочности и урона',
    default: 1,
    min: 0.01,
    max: 100,
    step: 0.05,
  });
  tuneFields(galaxy, {
    prefix: `galaxies.${galaxy.id}`,
    group: 'Галактики',
    section: galaxy.name,
    fields: {
      bossChance: { label: 'Шанс босса вместо обычного врага', hint: '0.2 — каждый пятый', min: 0, max: 1, step: 0.01 },
    },
  });
}

/** Множитель силы врагов галактики. */
export const galaxyEnemyPower = (galaxyId: string): number => powerByGalaxy[galaxyId]?.get() ?? 1;

/**
 * САМЫЕ ТЯЖЁЛЫЕ ВОЛНЫ ГАЛАКТИКИ (bigplan 77): прогноз обязан держать не среднюю волну, а любую возможную.
 *
 * Волна из одного вида всегда не легче смешанной: за бой платформа получает Σ урон × min(запас, запас соседа), и смесь
 * двух видов никогда не дороже обеих чистых волн сразу. Поэтому хватает по одной волне на вид — на верхнем уровне и в
 * полном составе, а виды, которые и слабее, и мягче другого, отброшены.
 */
export function strongestPlatformWaves(galaxy: Galaxy): { usual: PlatformEnemy[][]; bosses: PlatformEnemy[][] } {
  const range = galaxy.enemyLevelRange;
  if (!range) return { usual: [], bosses: [] };
  const power = galaxyEnemyPower(galaxy.id);
  const count = PLATFORM_WAVE_MAX_ENEMIES.get();
  const wavesOf = (types: readonly EnemyType[]): PlatformEnemy[][] => {
    const top = types.map((type) => createPlatformEnemy(type, range[1], power));
    const hardest = top.filter(
      (e, i) => !top.some((o, j) => i !== j && o.maxHp.gte(e.maxHp) && o.dps.gte(e.dps) && (j < i || o.maxHp.gt(e.maxHp) || o.dps.gt(e.dps))),
    );
    return hardest.map((e) => Array.from({ length: count }, () => e));
  };
  return {
    usual: wavesOf((galaxy.enemyTypes ?? []).filter((t) => ENEMY_DEFINITIONS[t as EnemyType]) as EnemyType[]),
    bosses: (galaxy.bossChance ?? 0) > 0 ? wavesOf(bossesBetween(range[0], range[1])) : [],
  };
}

export const platformEnemyCap = (): number => PLATFORM_ENEMY_CAP.get();

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

/** Новая волна. Пустой список — прилетать некому или у платформы уже собрался предел. */
export function spawnPlatformWave(galaxy: Galaxy, already: number): PlatformEnemy[] {
  const range = galaxy.enemyLevelRange;
  if (!range) return [];
  const wanted = Math.floor(Math.random() * PLATFORM_WAVE_MAX_ENEMIES.get()) + 1;
  const room = Math.max(0, PLATFORM_ENEMY_CAP.get() - already);
  const types = (galaxy.enemyTypes ?? []).filter((t) => ENEMY_DEFINITIONS[t as EnemyType]);
  const power = galaxyEnemyPower(galaxy.id);
  const wave: PlatformEnemy[] = [];
  for (let i = 0; i < Math.min(wanted, room); i++) {
    const boss = Math.random() < (galaxy.bossChance ?? 0);
    const level = range[0] + Math.floor(Math.random() * (range[1] - range[0] + 1));
    const type = boss ? getBossForLevel(level) : types.length > 0 ? pick(types) : null;
    if (type) wave.push(createPlatformEnemy(type as EnemyType, level, power));
  }
  return wave;
}

/** Враги платформы из сейва — пересчитать записанных по старой формуле. Та же ссылка, если таких нет. */
export function normalizePlatformEnemies(galaxyId: string, enemies: PlatformEnemy[]): PlatformEnemy[] {
  const power = galaxyEnemyPower(galaxyId);
  const next = enemies.map((e) => normalizePlatformEnemy(e, power));
  return next.some((e, i) => e !== enemies[i]) ? next : enemies;
}
