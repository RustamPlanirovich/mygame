/**
 * ВОЛНА ИЗ БУДУЩЕГО (bigplan 73). Часы компьютера спешили, партия записалась, часы поправили — и сроки боя
 * остались в будущем: «Атака · 13 669 с», волна на четыре часа вместо сорока секунд.
 *
 * Сдвигаем сроки ровно на столько, на сколько спешила последняя запись. Минута — на обычное расхождение часов.
 */
import type { CombatState } from '../gameTypes';

const TOLERANCE_MS = 60_000;

export function settleFutureWave(combat: CombatState, lastTick: number, now: number): CombatState {
  const ahead = lastTick - now;
  if (!(ahead > TOLERANCE_MS)) return combat;
  const back = (at: number) => (at > 0 ? Math.max(0, at - ahead) : at);
  return {
    ...combat,
    waveEndsAt: back(combat.waveEndsAt),
    nextWaveAt: back(combat.nextWaveAt),
    nextSpawnAt: back(combat.nextSpawnAt),
    lastDamageAt: back(combat.lastDamageAt),
  };
}
