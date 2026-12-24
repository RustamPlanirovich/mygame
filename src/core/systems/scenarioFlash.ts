/**
 * ВСПЫШКА «✓ +300 ₡» НА КАРТОЧКЕ ЦЕЛИ (bigplan 71).
 *
 * Вспышка лежала в состоянии карточки, а гасил её таймер, привязанный к САМОМУ СВЕЖЕМУ уведомлению.
 * Приходило другое за те же две секунды — таймер отменялся, и цель навсегда оставалась
 * «выполненной», закрыв собой следующую. Теперь вспышка нигде не хранится: она выводится из времени
 * уведомления, и любое «сейчас» после срока её гасит.
 */

import type { Notification } from '../gameTypes';
import { SCENARIO_DONE_TITLE } from '../constants/scenario';

/** Сколько живёт вспышка выполненного шага. */
export const FLASH_MS = 2000;

/** Последнее «Цель выполнена» — под чужими уведомлениями тоже; список идёт от новых к старым. */
export function lastStepDone(notifications: readonly Notification[]): Notification | null {
  return notifications.find((n) => n.title === SCENARIO_DONE_TITLE) ?? null;
}

/** Сколько ещё светиться, мс. Ноль — не светится: срок вышел или уведомление из старого сейва. */
export function flashLeft(done: Pick<Notification, 'timestamp'> | null, now: number): number {
  if (!done) return 0;
  return Math.max(0, Math.min(FLASH_MS, done.timestamp + FLASH_MS - now));
}
