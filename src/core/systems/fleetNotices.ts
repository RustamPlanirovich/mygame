/**
 * ЧТО СКАЗАТЬ О ФЛОТЕ ПОСЛЕ БОЯ (аудит 12.2026, п. 147).
 *
 * Корабль — дорогая вещь, поэтому о пороге прочности игрок узнаёт до гибели, а не после. Одно
 * сообщение на событие, а не на корабль: из боя выходит обычно вся линия сразу, и двадцать
 * одинаковых плашек закрыли бы карту.
 */

import type { Ship } from '../gameTypes';
import { SHIP_DEFINITIONS } from '../constants/ships';
import { dockMsLeft } from './fleetBattle';
import { formatRemaining } from './jobs';

export interface FleetNotice {
  type: 'warning' | 'success' | 'info';
  title: string;
  message: string;
}

const NAMED = 3;

const list = (ships: readonly Ship[], text = (s: Ship) => `${SHIP_DEFINITIONS[s.type].name} «${s.name}»`): string => {
  const named = ships.slice(0, NAMED).map(text).join(', ');
  return ships.length > NAMED ? `${named} и ещё ${ships.length - NAMED}` : named;
};

const plural = (n: number, one: string, few: string, many: string): string => {
  const d = n % 100;
  if (d >= 11 && d <= 14) return many;
  return n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? few : many;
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
  if (lost.length > 0) {
    out.push({
      type: 'warning',
      title: lost.length === 1 ? '💥 Корабль погиб' : `💥 Погибло кораблей: ${lost.length}`,
      message: `${list(lost)}. Включите «Отступать на ремонт» в разделе «Флот», чтобы корабли выходили из боя раньше.`,
    });
  }
  if (endangered.length > 0) {
    out.push({
      type: 'warning',
      title: '⚠️ Корабль на грани гибели',
      message: `${list(endangered)}: отступление выключено. Отправьте на ремонт, иначе ${endangered.length === 1 ? 'корабль погибнет' : 'корабли погибнут'}.`,
    });
  }
  if (retreated.length > 0) {
    const ms = Math.max(...retreated.map((s) => dockMsLeft(s) ?? 0));
    out.push({
      type: 'warning',
      title: retreated.length === 1 ? '🔧 Корабль вышел из боя' : `🔧 Вышли из боя: ${retreated.length}`,
      message:
        `${list(retreated)} — на ремонте` +
        (ms > 0 ? `, вернётся в строй через ${formatRemaining(ms)}. Быстрее — отремонтировать за ресурсы.` : '.'),
    });
  }
  if (promoted.length > 0) {
    out.push({
      type: 'success',
      title: promoted.length === 1 ? '⭐ Новый уровень корабля' : '⭐ Новые уровни кораблей',
      message: `${list(promoted, (s) => `${SHIP_DEFINITIONS[s.type].name} «${s.name}» — ур. ${s.level}`)}.`,
    });
  }
  if (repaired.length > 0) {
    out.push({
      type: 'success',
      title: '🔧 Ремонт закончен',
      message: `${repaired.length} ${plural(repaired.length, 'корабль снова в строю', 'корабля снова в строю', 'кораблей снова в строю')}: ${list(repaired)}.`,
    });
  }
  return out;
}
