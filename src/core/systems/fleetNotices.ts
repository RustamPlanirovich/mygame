/**
 * ЧТО СКАЗАТЬ О ФЛОТЕ ПОСЛЕ БОЯ (аудит 12.2026, п. 147).
 *
 * Корабль — дорогая вещь, поэтому о пороге прочности игрок узнаёт до гибели, а не после. Одно
 * сообщение на событие, а не на корабль: из боя выходит обычно вся линия сразу, и двадцать
 * одинаковых плашек закрыли бы карту.
 */

import { plural } from '../i18n/plural';
import type { Notification, Ship } from '../gameTypes';
import { dockMsLeft } from './fleetBattle';
import { shipTitle } from './fleetStatus';
import { formatRemaining } from './jobs';

export interface FleetNotice {
  type: 'warning' | 'success' | 'info';
  title: string;
  message: string;
  /** Корабль спасают во «Флоте», а сообщение туда не вело: счёт идёт на секунды (bigplan 77). */
  section: NonNullable<Notification['section']>;
}

/** Как переключатель подписан во «Флоте»: сообщение звало его «Отступать на ремонт», и такого там не находили. */
export const RETREAT_LABEL = 'Уходить на ремонт';

const NAMED = 3;

const list = (ships: readonly Ship[], text: (ship: Ship) => string = shipTitle): string => {
  const named = ships.slice(0, NAMED).map(text).join(', ');
  return ships.length > NAMED ? `${named} и ещё ${ships.length - NAMED}` : named;
};

export function fleetNotices(events: {
  lost: readonly Ship[];
  endangered: readonly Ship[];
  retreated: readonly Ship[];
  promoted: readonly Ship[];
  repaired: readonly Ship[];
}): FleetNotice[] {
  const { lost, endangered, retreated, promoted, repaired } = events;
  const out: FleetNotice[] = [];
  const section = 'fleet' as const;
  if (lost.length > 0) {
    out.push({
      type: 'warning',
      title: lost.length === 1 ? '💥 Корабль погиб' : `💥 Погибло кораблей: ${lost.length}`,
      message: `${list(lost)}. Включите «${RETREAT_LABEL}» во «Флоте», чтобы корабли выходили из боя раньше.`,
      section,
    });
  }
  if (endangered.length > 0) {
    out.push({
      type: 'warning',
      title: '⚠️ Корабль на грани гибели',
      message: `${list(endangered)}: «${RETREAT_LABEL}» выключено. Отправьте в док, иначе ${endangered.length === 1 ? 'корабль погибнет' : 'корабли погибнут'}.`,
      section,
    });
  }
  if (retreated.length > 0) {
    const ms = Math.max(...retreated.map((s) => dockMsLeft(s) ?? 0));
    out.push({
      type: 'warning',
      title: retreated.length === 1 ? '🔧 Корабль вышел из боя' : `🔧 Вышли из боя: ${retreated.length}`,
      message:
        `${list(retreated)} — на ремонте` +
        (ms > 0 ? `, ${retreated.length === 1 ? 'вернётся' : 'вернутся'} в строй через ${formatRemaining(ms)}. Быстрее — «Починить сразу» за ресурсы.` : '.'),
      section,
    });
  }
  if (promoted.length > 0) {
    out.push({
      type: 'success',
      title: promoted.length === 1 ? '⭐ Новый уровень корабля' : '⭐ Новые уровни кораблей',
      message: `${list(promoted, (s) => `${shipTitle(s)} — ур. ${s.level}`)}.`,
      section,
    });
  }
  if (repaired.length > 0) {
    out.push({
      type: 'success',
      title: '🔧 Ремонт закончен',
      message: `${repaired.length} ${plural(repaired.length, 'корабль снова в строю', 'корабля снова в строю', 'кораблей снова в строю')}: ${list(repaired)}.`,
      section,
    });
  }
  return out;
}
