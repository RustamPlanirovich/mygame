/**
 * О КАКОЙ ЖИЛЕ СЕЙЧАС РЕЧЬ (bigplan 77).
 *
 * «Нажмите жилу «Руда»» — а на карте пять видов одинаково белых значков без подписей, и зелёным залита вся энергосеть,
 * в том числе клетки, где добытчик не встанет. Пока в руке добытчик или цель говорит о жиле, карта выделяет её клетки,
 * а остальные приглушает.
 */
import type { DepositType } from '../gameTypes';
import { requiredDepositForBuilding } from './deposits';

/** Шаги сценария, которым нужна жила: генератор ставят рядом с рудой, добытчик — на неё. */
export const STEP_VEIN: Readonly<Partial<Record<string, DepositType>>> = { energy: 'ore', mining: 'ore' };

export interface VeinFocus {
  deposit: DepositType;
  /** В руке добытчик этой жилы: клетки не просто показываем, а зовём на них ставить. */
  inHand: boolean;
}

export function veinFocus(handId: string | null | undefined, stepId: string | null, onPlatform: boolean): VeinFocus | null {
  const own = requiredDepositForBuilding(handId);
  if (own) return { deposit: own, inHand: true };
  // Цели говорят о базе: на платформе та же руда подсвечивалась бы зря.
  const wanted = stepId && !onPlatform ? STEP_VEIN[stepId] : undefined;
  return wanted ? { deposit: wanted, inHand: false } : null;
}

/**
 * Как рисовать свободную жилу: `place` — сюда ставить, `unpowered` — встанет, но без тока, `wanted` — о ней цель,
 * `muted` — не о ней речь, `plain` — речи о жилах нет.
 */
export type VeinMark = 'plain' | 'muted' | 'wanted' | 'place' | 'unpowered';

export function veinMark(focus: VeinFocus | null, deposit: string, powered: boolean): VeinMark {
  if (!focus) return 'plain';
  if (focus.deposit !== deposit) return 'muted';
  if (!focus.inHand) return 'wanted';
  return powered ? 'place' : 'unpowered';
}
