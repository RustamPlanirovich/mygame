/**
 * ГДЕ КОРАБЛЬ И ЧТО ОН ДЕЛАЕТ — СЛОВАМИ (аудит 12.2026, п. 147).
 *
 * Панель флота показывала `ship.status`: «Защита» значила «когда-то приписан», а «Автозащита» — что
 * горит зелёная кнопка. Строка собирается здесь из того же поста и того же резерва, по которым
 * считается бой, поэтому панель, плашка тревоги и сам бой не могут разойтись.
 */

import { platformTitle } from '../i18n/label';
import type { Caravan, FleetState, Ship } from '../gameTypes';
import { SHIP_DEFINITIONS } from '../constants/ships';
import { formatPercent } from '../math/format';
import { BASE_POST, FLEET_CALL_SHARE, FleetSession, baseNeedDps, dockMsLeft, fleetRoster, fleetWaveShare, isDamaged } from './fleetBattle';
import { caravanRoute } from './caravanBattle';
import { formatRemaining } from './jobs';

/** «Корвет «HMS Thunder-133»»: по одному имени не понять, кого шлют и кого разбирают (bigplan 77). */
export const shipTitle = (ship: Pick<Ship, 'type' | 'name'>): string => `${SHIP_DEFINITIONS[ship.type].name} «${ship.name}»`;

/** Сильные первыми. */
export const strongestFirst = (ships: readonly Ship[]): Ship[] => [...ships].sort((a, b) => b.dps.cmp(a.dps) || b.maxHp.cmp(a.maxHp));

/**
 * Порядок карточек: повреждённые, потом сильные (bigplan 77). Стояли по дате постройки, и флагман был последним.
 * Среди повреждённых — тоже по силе, а не по ранам: в бою прочность меняется каждый шаг, и карточки прыгали бы.
 */
export function shipsInOrder(ships: readonly Ship[]): Ship[] {
  const sorted = strongestFirst(ships);
  return [...sorted.filter(isDamaged), ...sorted.filter((ship) => !isDamaged(ship))];
}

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
 * Кто встретит следующую волну: пост у базы и те, кого «Автозащита» позовёт из резерва, — столько же, сколько позовёт
 * бой. Прогноз резерв считал, а «Бой» о нём молчал: «держит до» росло вдвое, и отчего — не видно (bigplan 77).
 */
export function waveGuard(
  fleet: Pick<FleetState, 'ships' | 'autoDefend' | 'autoRetreat'>,
  damageMult: number,
): { count: number; called: number; share: number } | null {
  if (fleet.ships.length === 0) return null;
  const session = new FleetSession(fleet, damageMult);
  const posted = session.force(BASE_POST)?.count ?? 0;
  session.engage(BASE_POST, baseNeedDps);
  const count = session.force(BASE_POST)?.count ?? 0;
  return count > 0 ? { count, called: count - posted, share: fleetWaveShare(session.dps(BASE_POST)) } : null;
}

/** Предложением — для «Флота». */
export function baseGuardLine(ships: Ship[], autoDefend: boolean, damageMult: number): string {
  const guard = waveGuard({ ships, autoDefend }, damageMult);
  if (!guard) return 'У базы кораблей нет: волну держат только турели и щиты.';
  const { count, called, share } = guard;
  const take = `${formatPercent(share, 0)} волны, остальное — турелям.`;
  if (called === 0) return `У базы кораблей: ${count} — берут на себя ${take}`;
  return called === count
    ? `На посту у базы никого, но к волне вылетит резерв: кораблей ${called}, возьмут на себя ${take}`
    : `К волне у базы будет кораблей: ${count}, из них ${called} из резерва, — возьмут на себя ${take}`;
}
