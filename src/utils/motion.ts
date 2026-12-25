/**
 * «МЕНЬШЕ ДВИЖЕНИЯ» (bigplan 77). Страница слушалась системы, а карта — нет: мигание зданий без тока и пульс тревоги шли
 * без спроса, и выключить их в самой игре было нечем. Ответ один на страницу и карту: система просит — или игрок.
 */
import type { MotionSetting } from '../core/gameTypes.settings';

let chosen: MotionSetting = 'system';
/** Один объект на всё время: карта спрашивает двадцать раз в секунду. */
let system: MediaQueryList | null = null;

/** Настройку прочитали или поменяли: стилям её говорит атрибут на `<html>` (index.css). */
export function applyMotion(setting: MotionSetting): void {
  chosen = setting;
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-less-motion', setting === 'less');
}

export function motionReduced(): boolean {
  if (chosen === 'less') return true;
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  system ??= window.matchMedia('(prefers-reduced-motion: reduce)');
  return system.matches;
}
