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
}

export interface PlatformSafety {
  text: string;
  tone: 'danger' | 'warning' | 'ok';
}

export function platformSafety({ underAttack, turretCount, shipCount }: PlatformSafetyInput): PlatformSafety {
  if (underAttack) return { text: '⚠️ ПОД АТАКОЙ', tone: 'danger' };
  if (turretCount === 0 && shipCount === 0) return { text: '⚠️ БЕЗ ОБОРОНЫ', tone: 'warning' };
  return { text: '🛡️ Под защитой, врагов нет', tone: 'ok' };
}
