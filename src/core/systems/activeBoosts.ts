/**
 * ВРЕМЕННЫЕ БУСТЫ (аудит 12.2026, пп. 61, 64).
 *
 * Сигнал «×7 производство на 30 с» и «Космическая аномалия» складывали буст в список, плашка его
 * показывала, а выпуск базы о нём не знал: функция, умножающая производство на бусты, не
 * вызывалась ни разу. Теперь список сворачивается здесь в два числа, и берёт их шаг игры.
 *
 * ОДИНАКОВЫЕ НЕ ПЕРЕМНОЖАЮТСЯ. Два «×7» подряд дали бы ×49: награда за клик стала бы больше всего
 * остального в игре. Второй такой же продлевает первый; разные бусты умножаются друг на друга.
 */

import type { ActiveBoost } from '../gameTypes';

export interface BoostEffects {
  /** Множитель выпуска базы. */
  production: number;
  /** Множитель расхода энергии зданиями: 0 — энергия бесплатна. */
  energyCost: number;
}

/** Общий объект «бустов нет»: список пуст почти всегда, и шаг не должен платить за это. */
const NONE: BoostEffects = { production: 1, energyCost: 1 };

export function boostEffects(boosts: readonly ActiveBoost[], now: number): BoostEffects {
  if (boosts.length === 0) return NONE;
  const strongest = new Map<string, number>();
  let energyCost = 1;
  for (const boost of boosts) {
    if (now >= boost.expiresAt) continue;
    if (boost.energyCost !== undefined) energyCost = Math.min(energyCost, Math.max(0, boost.energyCost));
    strongest.set(boost.type, Math.max(strongest.get(boost.type) ?? 0, boost.multiplier));
  }
  let production = 1;
  for (const multiplier of strongest.values()) production *= multiplier;
  return { production, energyCost };
}

/** Добавить буст. Такой же ещё действует — он продлевается, а не ложится вторым. */
export function addBoost(boosts: readonly ActiveBoost[], boost: ActiveBoost, now: number): ActiveBoost[] {
  const alive = boosts.filter((b) => now < b.expiresAt);
  const same = alive.find((b) => b.type === boost.type && b.multiplier === boost.multiplier);
  if (!same) return [...alive, boost];
  const left = same.expiresAt - now;
  return [...alive.filter((b) => b !== same), { ...boost, expiresAt: boost.expiresAt + left }];
}
