/**
 * Строка «Статус» на карточке платформы (аудит 12.2026, п. 190).
 *
 * Карточка писала «В БЕЗОПАСНОСТИ» всегда, когда рядом нет врагов, — и на платформе без единой
 * турели тоже. Следующая волна сносила её за минуты, а игрок только что видел зелёную надпись.
 */
export interface PlatformSafetyInput {
  underAttack: boolean;
  /** Турели, которые реально стреляют (computePlatformDefense), а не `combat.turretCount`. */
  turretCount: number;
  /** Приписанные корабли, кроме тех, что в ремонте. */
  shipCount: number;
  /** Доля целого корпуса, 0..1. */
  hullRatio: number;
}

export interface PlatformSafety {
  text: string;
  tone: 'danger' | 'warning' | 'ok';
}

/** Ниже этой доли корпус — уже не «всё в порядке»: следующая волна может оказаться последней. */
const DAMAGED_HULL_RATIO = 0.5;

/**
 * «корпус 6%» — или null, когда чинить не к спеху (bigplan 71, Б31). Платформа с корпусом 58 из 1000
 * числилась «под защитой»: статус смотрел только на турели. Одно правило на карточку и плашку.
 */
export function platformHullWarning(hullRatio: number): string | null {
  if (hullRatio >= DAMAGED_HULL_RATIO) return null;
  return `корпус ${Math.max(1, Math.round(hullRatio * 100))}%`;
}

export function platformSafety({ underAttack, turretCount, shipCount, hullRatio }: PlatformSafetyInput): PlatformSafety {
  if (underAttack) return { text: '⚠️ ПОД АТАКОЙ', tone: 'danger' };
  const hull = platformHullWarning(hullRatio);
  if (turretCount === 0 && shipCount === 0) {
    return { text: `⚠️ БЕЗ ОБОРОНЫ${hull ? `, ${hull}` : ''}`, tone: 'warning' };
  }
  if (hull) return { text: `⚠️ Повреждена, ${hull}: почините`, tone: 'warning' };
  return { text: '🛡️ Под защитой, врагов нет', tone: 'ok' };
}
