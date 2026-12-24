/**
 * ГДЕ КОРАБЛЬ И ЧТО ОН ДЕЛАЕТ — СЛОВАМИ (аудит 12.2026, п. 147).
 *
 * Панель флота показывала `ship.status`: «Защита» значила «когда-то приписан», а «Автозащита» — что
 * горит зелёная кнопка. Строка собирается здесь из того же поста и того же резерва, по которым
 * считается бой, поэтому панель, плашка тревоги и сам бой не могут разойтись.
 */

import { platformTitle } from '../i18n/label';
import type { Caravan, Ship } from '../gameTypes';
import { formatPercent } from '../math/format';
import { BASE_POST, FLEET_CALL_SHARE, dockMsLeft, fleetRoster, fleetWaveShare } from './fleetBattle';
import { caravanRoute } from './caravanBattle';
import { formatRemaining } from './jobs';

export interface FleetPost {
  id: string;
  name: string;
}

/** Куда можно приписать корабль: база, платформы и караваны, которые ещё в пути. */
export function fleetPosts(
  platforms: ReadonlyArray<{ id: string; name: string }>,
  caravans: readonly Caravan[],
): FleetPost[] {
  return [
    { id: BASE_POST, name: 'Главная база' },
    ...platforms.map((p) => ({ id: p.id, name: platformTitle(p.name) })),
    ...caravans.map((c) => ({ id: c.id, name: `Караван ${caravanRoute(c, platforms)}` })),
  ];
}

export interface ShipStatusLine {
  text: string;
  tone: 'reserve' | 'post' | 'called' | 'dock';
}

export function shipStatus(ship: Ship, posts: readonly FleetPost[], autoDefend: boolean): ShipStatusLine {
  const place = posts.find((p) => p.id === ship.assignedTo)?.name;
  if (ship.status === 'repairing') {
    const ms = dockMsLeft(ship);
    const then = place ? `потом вернётся: ${place}` : 'потом — в резерв';
    return {
      tone: 'dock',
      text: ms === null ? 'В доке: чинится только за ресурсы' : `В доке ещё ${formatRemaining(ms)}, ${then}`,
    };
  }
  if (place) {
    if (ship.onCall) return { tone: 'called', text: `Вылетел на помощь: ${place}` };
    const home = posts.find((p) => p.id === ship.homePost)?.name;
    return { tone: 'post', text: `На посту: ${place}${home ? `. После рейса вернётся: ${home}` : ''}` };
  }
  if (!autoDefend) return { tone: 'reserve', text: 'В резерве: «Автозащита» выключена, в бой не летит' };
  if (ship.hp.lt(ship.maxHp.mul(FLEET_CALL_SHARE.get()))) {
    return { tone: 'reserve', text: `В резерве, чинится: вылетит с ${formatPercent(FLEET_CALL_SHARE.get(), 0)} прочности` };
  }
  return { tone: 'reserve', text: 'В резерве: вылетит туда, где начнётся бой' };
}

/**
 * Где сейчас флот — одной строкой: «Главная база 3 · Резерв 1 · В доке 1» (bigplan 73). Каждый корабль посчитан
 * один раз: чинящийся — в доке, хоть пост за ним и остаётся.
 */
export function fleetSummary(ships: readonly Ship[], posts: readonly FleetPost[]): { name: string; count: number }[] {
  const docked = ships.filter((ship) => ship.status === 'repairing').length;
  const ready = ships.filter((ship) => ship.status !== 'repairing');
  const known = posts.map(({ id, name }) => ({ name, count: ready.filter((ship) => ship.assignedTo === id).length }));
  const reserve = ready.length - known.reduce((sum, { count }) => sum + count, 0);
  return [...known, { name: 'Резерв', count: reserve }, { name: 'В доке', count: docked }].filter(({ count }) => count > 0);
}

/** Кто сейчас у базы и какую долю волны берёт на себя. `null` — у базы никого. */
export function baseGuard(ships: Ship[], damageMult: number): { count: number; share: number } | null {
  if (ships.length === 0) return null;
  const force = fleetRoster(ships).posts.get(BASE_POST);
  return force ? { count: force.count, share: fleetWaveShare(force.dps * damageMult) } : null;
}

/**
 * Кто встретит следующую волну у базы. Резерв с «Автозащитой» прилетает только к началу боя:
 * «кораблей нет, держат турели» рядом с зелёной кнопкой было неправдой.
 */
export function baseGuardLine(ships: Ship[], autoDefend: boolean, damageMult: number): string {
  const guard = baseGuard(ships, damageMult);
  if (guard) return `У базы кораблей: ${guard.count} — берут на себя ${formatPercent(guard.share, 0)} волны, остальное — турелям.`;
  const reserve = autoDefend ? fleetRoster(ships).reserve.length : 0;
  return reserve > 0
    ? `На посту у базы никого, но к волне вылетит резерв: готово кораблей — ${reserve}.`
    : 'У базы кораблей нет: волну держат только турели и щиты.';
}
