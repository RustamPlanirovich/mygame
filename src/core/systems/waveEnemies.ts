/**
 * ВРАГИ ВОЛНЫ У БАЗЫ: их свойства, из кого состоит волна, рождение одного врага.
 *
 * Вынесено из `gameStore.ts` (аудит 12.2026, п. 112). Враги платформ — `platformDefense.ts`.
 */

import type Decimal from 'break_eternity.js';
import type { Enemy } from '../gameTypes';
import { D } from '../math/format';
import { balanceNumber, tuneFields } from '../tuning/balance';

export const ENEMY_TRAITS: Record<Enemy['type'], { dps: Decimal; contactRange: number; shieldPierce: number }> = {
  // Быстрый, но не слишком опасный.
  scout: { dps: D(0.9), contactRange: 0.20, shieldPierce: 0 },
  // Мелочь, давит числом: раньше входит в контакт, но слабее.
  swarmer: { dps: D(0.6), contactRange: 0.28, shieldPierce: 0 },
  // Медленный, но опасный: часть урона проходит сквозь щит.
  brute: { dps: D(1.6), contactRange: 0.22, shieldPierce: 0.30 },
};

/*
 * Враги волн базы (не путать с врагами платформ из constants/enemies): прочность, скорость,
 * урон вблизи и доля урона сквозь щит. Параметры группы «Бой», подгруппа — тип врага.
 */
const WAVE_ENEMY_STATS: Record<Enemy['type'], { maxHp: Decimal; speed: number }> = {
  scout: { maxHp: D(18), speed: 0.10 },
  swarmer: { maxHp: D(12), speed: 0.085 },
  brute: { maxHp: D(34), speed: 0.06 },
};

const WAVE_ENEMY_LABEL: Record<Enemy['type'], string> = {
  scout: 'Враг волны: разведчик',
  swarmer: 'Враг волны: роевик',
  brute: 'Враг волны: громила',
};

for (const type of Object.keys(ENEMY_TRAITS) as Array<Enemy['type']>) {
  const section = WAVE_ENEMY_LABEL[type];
  tuneFields(WAVE_ENEMY_STATS[type], {
    prefix: `combat.enemy.${type}`,
    group: 'Бой',
    section,
    fields: {
      maxHp: { label: 'Прочность', unit: 'ед.', min: 0.1, max: 1e12, step: 1 },
      speed: {
        label: 'Скорость',
        hint: 'Доля пути до базы в секунду: 0.1 — дойдёт за 10 с',
        min: 0.001,
        max: 10,
        step: 0.005,
      },
    },
  });
  tuneFields(ENEMY_TRAITS[type], {
    prefix: `combat.enemy.${type}`,
    group: 'Бой',
    section,
    fields: {
      dps: { label: 'Урон вблизи базы', unit: 'ед./с', min: 0, max: 1e12, step: 0.1 },
      contactRange: {
        label: 'Дистанция, с которой начинает бить',
        hint: 'Доля пути: 0.2 — последние 20% пути',
        // Ноль недопустим: на него делится расчёт близости.
        min: 0.01,
        max: 1,
        step: 0.01,
      },
      shieldPierce: {
        label: 'Доля урона сквозь щит',
        min: 0,
        max: 1,
        step: 0.05,
      },
    },
  });
}

const WAVE_ENEMY_SPEED_JITTER = balanceNumber({
  key: 'combat.enemy_speed_jitter',
  group: 'Бой',
  section: 'Волны',
  label: 'Случайная прибавка к скорости врага',
  hint: 'Сверху к скорости типа: от нуля до этого числа',
  default: 0.03,
  min: 0,
  max: 10,
  step: 0.005,
});

const WAVE_SCOUT_SHARE = balanceNumber({
  key: 'combat.wave_scout_share',
  group: 'Бой',
  section: 'Волны',
  label: 'Доля разведчиков в волне',
  default: 0.6,
  min: 0,
  max: 1,
  step: 0.05,
});

const WAVE_SWARMER_SHARE = balanceNumber({
  key: 'combat.wave_swarmer_share',
  group: 'Бой',
  section: 'Волны',
  label: 'Доля роевиков в волне',
  hint: 'Остаток после разведчиков и роевиков — громилы',
  default: 0.25,
  min: 0,
  max: 1,
  step: 0.05,
});

export const enemyDamageFactor = (distance: number, contactRange: number) => {
  // 0 when far, ramps to 1 when very close.
  const f = (contactRange - distance) / contactRange;
  return Math.max(0, Math.min(1, f));
};

const makeEnemyId = () => `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/** Кто выпал при жребии `r` от нуля до единицы. */
const enemyTypeAt = (r: number): Enemy['type'] => {
  const scoutShare = WAVE_SCOUT_SHARE.get();
  if (r < scoutShare) return 'scout';
  // 0.6 + 0.25 в double ровно 0.85 — прежний порог без правки не сдвигается.
  if (r < scoutShare + WAVE_SWARMER_SHARE.get()) return 'swarmer';
  return 'brute';
};

/** Враг волны. `power` — сила волны (waveThreat.ts): множит прочность, а урон берётся из неё же в бою. */
export const createEnemy = (order: number, power = 1): Enemy => {
  const type = enemyTypeAt(Math.random());
  const stats = WAVE_ENEMY_STATS[type];
  const maxHp = power === 1 ? stats.maxHp : stats.maxHp.mul(power);
  return {
    id: makeEnemyId(),
    type,
    maxHp,
    hp: maxHp,
    distance: 1,
    speed: stats.speed + Math.random() * WAVE_ENEMY_SPEED_JITTER.get(),
    order,
    ...(power === 1 ? {} : { power }),
  };
};

/** Шаг золотого сечения: раскладывает номера по жребию ровно, и доли типов выходят и на десятке врагов. */
const EVEN_STEP = 0.618034;

/** Средний враг с таким номером — для расчёта наперёд (waveForecast.ts): без случайности. */
export function typicalEnemy(order: number): { type: Enemy['type']; hp: number; speed: number } {
  const type = enemyTypeAt(((order + 1) * EVEN_STEP) % 1);
  const stats = WAVE_ENEMY_STATS[type];
  return { type, hp: stats.maxHp.toNumber(), speed: stats.speed + WAVE_ENEMY_SPEED_JITTER.get() / 2 };
}

export const pickMaxHpEnemyIndex = (enemies: Enemy[]) => {
  if (enemies.length === 0) return -1;
  let best = 0;
  for (let i = 1; i < enemies.length; i++) {
    if (enemies[i].hp.gt(enemies[best].hp)) best = i;
  }
  return best;
};
