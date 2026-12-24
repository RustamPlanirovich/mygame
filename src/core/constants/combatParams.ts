/**
 * ПАРАМЕТРЫ БОЯ БАЗЫ: ритм волн, прочность и восстановление базы, аварийный ремонт.
 *
 * Вынесены из `gameStore.ts` (аудит 12.2026, п. 112). Свойства врагов — `systems/waveEnemies.ts`.
 */

import { balanceDecimal, balanceNumber } from '../tuning/balance';

/*
 * 120, а не 60 (Scens/17 §4.1, Scens/18): при волне в 18 с минутный интервал держал базу в бою
 * 30 % времени — для фабричной игры много. «Мирное сосуществование» удваивает до 240.
 */
export const WAVE_INTERVAL_SECONDS = balanceNumber({
  key: 'combat.wave_interval_seconds',
  group: 'Бой',
  section: 'Волны',
  label: 'Интервал между волнами',
  hint: 'Политики «мирного» толка умножают его',
  unit: 'с',
  default: 120,
  // Меньше секунды волна начиналась бы, не успев закончиться предыдущая.
  min: 1,
  max: 86400,
  step: 5,
});

/*
 * Первая волна забега — не раньше десяти минут (Scens/18, §4). Раньше она шла на 60-й секунде,
 * а первую турель игрок физически мог поставить минут через 15–25 (сталь → технология →
 * плавильня, плюс 550 ⚡ при ёмкости 500): база стояла на 0 HP и работала на половину всё
 * это время. Если оборона появилась раньше — ждать незачем, волна через обычный интервал
 * (см. тик: waveEndsAt === 0 означает «волн в этом забеге ещё не было»).
 */
export const FIRST_WAVE_DELAY_SECONDS = balanceNumber({
  key: 'combat.first_wave_delay_seconds',
  group: 'Бой',
  section: 'Волны',
  label: 'Отсрочка первой волны забега',
  hint: 'Если оборона построена раньше — волна через обычный интервал',
  unit: 'с',
  default: 600,
  min: 0,
  max: 86400,
  step: 30,
});

export const WAVE_DURATION_SECONDS = balanceNumber({
  key: 'combat.wave_duration_seconds',
  group: 'Бой',
  section: 'Волны',
  label: 'Длительность волны',
  unit: 'с',
  default: 18,
  min: 1,
  max: 3600,
  step: 1,
});

export const SPAWN_INTERVAL_SECONDS = balanceNumber({
  key: 'combat.spawn_interval_seconds',
  group: 'Бой',
  section: 'Волны',
  label: 'Интервал появления врагов в волне',
  hint: 'Одновременно на поле не больше 40 врагов',
  unit: 'с',
  default: 1.8,
  // Ноль зациклил бы спавн в одном тике (next += 0).
  min: 0.05,
  max: 600,
  step: 0.1,
});

export const BASE_MAX_HP = balanceDecimal({
  key: 'combat.base_max_hp',
  group: 'Бой',
  section: 'База',
  label: 'Прочность базы',
  hint: 'Для нового забега: у идущего прочность лежит в сейве и меняется со следующим сбросом',
  unit: 'HP',
  default: 100,
  min: 1,
  max: 1e12,
  step: 10,
});

export const ENEMY_IMPACT_DAMAGE = balanceDecimal({
  key: 'combat.enemy_impact_damage',
  group: 'Бой',
  section: 'Волны',
  label: 'Урон врага, дошедшего до базы',
  unit: 'HP',
  default: 12,
  min: 0,
  max: 1e12,
  step: 1,
});

// Base HP mechanics
export const BASE_REGEN_PER_SECOND = balanceDecimal({
  key: 'combat.base_regen_per_second',
  group: 'Бой',
  section: 'База',
  label: 'Восстановление базы вне боя',
  unit: 'HP/с',
  default: 0.5,
  min: 0,
  max: 1e9,
  step: 0.1,
});
 // HP восстановление вне боя
export const BASE_REGEN_COOLDOWN_SECONDS = balanceNumber({
  key: 'combat.base_regen_cooldown_seconds',
  group: 'Бой',
  section: 'База',
  label: 'Задержка восстановления после удара',
  unit: 'с',
  default: 5,
  min: 0,
  max: 3600,
  step: 1,
});
 // Задержка после атаки перед регеном
export const BASE_DAMAGE_PRODUCTION_PENALTY_MAX = balanceNumber({
  key: 'combat.damage_production_penalty_max',
  group: 'Бой',
  section: 'База',
  label: 'Штраф производства при разрушенной базе',
  hint: 'Доля при 0 HP: 0.5 — производство вдвое ниже; растёт линейно с уроном',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});
 // Максимальный штраф производства (50%) при HP = 0
export const EMERGENCY_REPAIR_COST_ENERGY = balanceDecimal({
  key: 'combat.emergency_repair_cost_energy',
  group: 'Бой',
  section: 'Экстренный ремонт',
  label: 'Цена ремонта: энергия',
  unit: '⚡',
  default: 500,
  min: 0,
  max: 1e12,
  step: 10,
});
 // Стоимость экстренного ремонта
export const EMERGENCY_REPAIR_COST_STEEL = balanceDecimal({
  key: 'combat.emergency_repair_cost_steel',
  group: 'Бой',
  section: 'Экстренный ремонт',
  label: 'Цена ремонта: сталь',
  default: 50,
  min: 0,
  max: 1e12,
  step: 5,
});

export const EMERGENCY_REPAIR_HP = balanceDecimal({
  key: 'combat.emergency_repair_hp',
  group: 'Бой',
  section: 'Экстренный ремонт',
  label: 'Сколько прочности возвращает ремонт',
  unit: 'HP',
  default: 50,
  min: 0,
  max: 1e12,
  step: 5,
});
