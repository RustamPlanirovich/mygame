/**
 * ФЛОТ В БОЮ (аудит 12.2026, п. 147).
 *
 * ЧТО БЫЛО. «Автозащита» была выключателем без провода: корабли без назначения не делали ничего,
 * база о флоте не знала вовсе (с двадцатью дредноутами на посту она падала так же, как без них),
 * а на платформе приписанный корабль стрелял, но сам был бессмертен и опыта не получал.
 *
 * ПРАВИЛО. Корабль в каждый момент в одном месте:
 *   • на ПОСТУ — у базы, у платформы или при караване — и защищает только его;
 *   • в РЕЗЕРВЕ (без назначения): при включённой «Автозащите» летит туда, где уже идёт бой, а
 *     после боя возвращается. Флаг `onCall` отличает вызванного от приписанного игроком;
 *   • в ДОКЕ: дошёл до порога прочности — вышел из боя и чинится, потом сам вернётся на пост.
 * Один корабль не считается дважды: пост — поле корабля, а не список у каждого защищаемого.
 *
 * ФЛОТ НЕ ЗАМЕНЯЕТ ТУРЕЛИ. У базы он берёт на себя не больше FLEET_BASE_SHARE волны, у платформы и
 * каравана принимает не больше FLEET_FIRE_SHARE огня: остальное — дело обороны на клетках.
 *
 * ЦЕНА. Пустой флот — ранний выход. Большой не сверяет каждый корабль с каждым врагом: пост
 * сворачивается в одну силу (`fleetRoster`), и сводка живёт, пока жива ссылка на список кораблей, —
 * в тишине флот не обходится ни разу.
 */

import type Decimal from 'break_eternity.js';
import type { FleetState, Ship } from '../gameTypes';
import { calculateShipStats, getExperienceForLevel } from '../constants/ships';
import { D } from '../math/format';
import { balanceNumber } from '../tuning/balance';
import { getTuningVersion } from '../tuning/tuning';

/** Пост у главной базы — то же значение, что пишет в `assignedTo` панель флота. */
export const BASE_POST = 'main_base';

const GROUP = 'Флот';

export const FLEET_BASE_SHARE = balanceNumber({
  key: 'fleet.base_share',
  group: GROUP,
  section: 'Оборона базы',
  label: 'Наибольшая доля волны, которую берёт на себя флот',
  hint: 'Остальные враги доходят до турелей при любом числе кораблей',
  default: 0.7,
  min: 0,
  max: 1,
  step: 0.05,
});
export const FLEET_BASE_HALF_DPS = balanceNumber({
  key: 'fleet.base_half_dps',
  group: GROUP,
  section: 'Оборона базы',
  label: 'Урон флота, при котором он берёт половину своей доли волны',
  hint: 'Меньше — волну закрывает маленький флот; больше — нужен большой',
  unit: '/с',
  default: 100,
  min: 1,
  max: 1e9,
  step: 10,
});
export const FLEET_FIRE_SHARE = balanceNumber({
  key: 'fleet.fire_share',
  group: GROUP,
  section: 'Бой',
  label: 'Наибольшая доля вражеского огня, которую принимает флот у платформы и каравана',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});
export const FLEET_FLAGSHIP_BONUS = balanceNumber({
  key: 'fleet.flagship_bonus',
  group: GROUP,
  section: 'Бой',
  label: 'Прибавка флагмана к урону кораблей на том же посту',
  hint: '0.2 — +20 %; два флагмана не складываются',
  default: 0.2,
  min: 0,
  max: 5,
  step: 0.05,
});
const FLEET_EVASION = balanceNumber({
  key: 'fleet.evasion',
  group: GROUP,
  section: 'Бой',
  label: 'Уклонение от скорости',
  hint: '0.5 — корабль со скоростью 80 % получает на 40 % меньше урона',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});
export const FLEET_RETREAT_SHARE = balanceNumber({
  key: 'fleet.retreat_share',
  group: GROUP,
  section: 'Ремонт',
  label: 'Прочность, при которой корабль уходит на ремонт',
  hint: 'Доля от полной. При выключенном отступлении на этом пороге приходит предупреждение',
  default: 0.3,
  min: 0,
  max: 0.95,
  step: 0.05,
});
export const FLEET_CALL_SHARE = balanceNumber({
  key: 'fleet.call_share',
  group: GROUP,
  section: 'Ремонт',
  label: 'Прочность, с которой корабль из резерва ещё вылетает на помощь',
  hint: 'Доля от полной: раненые остаются чиниться',
  default: 0.6,
  min: 0,
  max: 1,
  step: 0.05,
});
export const FLEET_DOCK_REPAIR_PER_MINUTE = balanceNumber({
  key: 'fleet.dock_repair_per_minute',
  group: GROUP,
  section: 'Ремонт',
  label: 'Бесплатный ремонт вне боя',
  hint: 'Доля полной прочности в минуту. Ремонт за ресурсы по-прежнему мгновенный',
  default: 0.1,
  min: 0,
  max: 60,
  step: 0.01,
});
const FLEET_XP_PER_ENEMY_LEVEL = balanceNumber({
  key: 'fleet.xp_per_enemy_level',
  group: GROUP,
  section: 'Опыт',
  label: 'Опыт за врага на каждый его уровень',
  hint: 'Делится поровну между кораблями поста. Враг у базы — первого уровня',
  default: 3,
  min: 0,
  max: 1e6,
  step: 1,
});
const FLEET_CLEAR_SECONDS = balanceNumber({
  key: 'fleet.clear_seconds',
  group: GROUP,
  section: 'Автозащита',
  label: 'За сколько секунд резерв должен добивать врага',
  hint: 'По этому сроку «Автозащита» решает, сколько кораблей отправить: меньше — летит больше',
  unit: 'с',
  default: 15,
  min: 1,
  max: 600,
  step: 1,
});

/** Выше корабль опытом не растёт — предел объявлен у поля `Ship.level`. */
export const SHIP_MAX_LEVEL = 10;

/** Корабли одного поста, свёрнутые в одну силу. */
export interface PostForce {
  count: number;
  /** Урон в секунду — уже с флагманом. */
  dps: number;
  maxHp: number;
  flagship: boolean;
  /** Сколько из них ещё не отмечены участниками боя. */
  fresh: number;
}

export interface FleetRoster {
  posts: ReadonlyMap<string, PostForce>;
  /** Все посты, к которым кто-то приписан, — вместе с теми, чьи корабли сейчас в доке. */
  homes: ReadonlySet<string>;
  /** Корабли, которых «Автозащита» может отправить: сильные первыми. */
  reserve: readonly Ship[];
  /** Сколько вызвано из резерва прямо сейчас. */
  onCall: number;
  /** Сколько отмечено участниками боя. */
  inBattle: number;
  /** Сколько кораблей не с полной прочностью. */
  damaged: number;
}

const rosters = new WeakMap<Ship[], { version: number; roster: FleetRoster }>();

const healthOf = (ship: Ship): number => {
  const max = ship.maxHp.toNumber();
  return max > 0 ? ship.hp.toNumber() / max : 0;
};

/**
 * Сводка флота. Считается один раз на список кораблей: он неизменяем, ключ — сама ссылка (и версия
 * параметров: правка администратора должна дойти и до флота, который стоит без дела).
 */
export function fleetRoster(ships: Ship[]): FleetRoster {
  const version = getTuningVersion();
  const known = rosters.get(ships);
  if (known && known.version === version) return known.roster;

  const posts = new Map<string, PostForce>();
  const homes = new Set<string>();
  const reserve: Ship[] = [];
  let onCall = 0;
  let inBattle = 0;
  let damaged = 0;
  for (const ship of ships) {
    const health = healthOf(ship);
    if (health < 1) damaged++;
    if (ship.onCall) onCall++;
    if (ship.inBattle) inBattle++;
    if (ship.assignedTo) homes.add(ship.assignedTo);
    if (ship.status === 'repairing') continue;
    const post = ship.assignedTo;
    if (!post) {
      if (health >= FLEET_CALL_SHARE.get()) reserve.push(ship);
      continue;
    }
    const force = posts.get(post) ?? { count: 0, dps: 0, maxHp: 0, flagship: false, fresh: 0 };
    force.count++;
    if (!ship.inBattle) force.fresh++;
    force.dps += ship.dps.toNumber();
    force.maxHp += ship.maxHp.toNumber();
    if (ship.type === 'flagship') force.flagship = true;
    posts.set(post, force);
  }
  for (const force of posts.values()) if (force.flagship) force.dps *= 1 + FLEET_FLAGSHIP_BONUS.get();
  reserve.sort((a, b) => b.dps.toNumber() - a.dps.toNumber());

  const roster: FleetRoster = { posts, homes, reserve, onCall, inBattle, damaged };
  rosters.set(ships, { version, roster });
  return roster;
}

/** Какую долю волны у базы берёт на себя флот с таким уроном. Растёт с уроном, но не до целого. */
export function fleetWaveShare(dps: number): number {
  if (!(dps > 0)) return 0;
  return FLEET_BASE_SHARE.get() * (dps / (dps + FLEET_BASE_HALF_DPS.get()));
}

/**
 * Берёт ли флот на себя врага с этим номером в волне.
 *
 * Не жребий, а раскладка по номеру: при доле 0.3 это три врага из каждых десяти в любом забеге.
 * Случайность здесь означала бы, что один и тот же флот то держит базу, то нет.
 */
export function isIntercepted(order: number | undefined, share: number): boolean {
  if (order === undefined || !(share > 0)) return false;
  return Math.floor((order + 1) * share + 0.5) > Math.floor(order * share + 0.5);
}

/** Какую долю огня принимает флот: по запасу прочности, но не больше предела. */
export function fleetFireShare(force: PostForce | null, targetHp: number): number {
  if (!force || force.maxHp <= 0) return 0;
  return Math.min(FLEET_FIRE_SHARE.get(), force.maxHp / (force.maxHp + Math.max(0, targetHp)));
}

/** Какую долю удара корабль пропускает мимо себя: больше скорость ничего не даёт (bigplan 77). */
export const shipEvasion = (speed: number): number => FLEET_EVASION.get() * speed;

/**
 * Доля удара, которая доходит до корпуса корабля.
 *
 * Броня сравнивается с силой удара, а не вычитается: вычитание делало бы дредноут неуязвимым для
 * мелочи, и единственный урон флоту наносили бы боссы. Скорость даёт уклонение.
 */
export function shipDamageFactor(ship: Pick<Ship, 'armor' | 'speed'>, enemyPower: number): number {
  const power = Math.max(1, enemyPower);
  const armor = Math.max(0, ship.armor.toNumber());
  return (power / (power + armor)) * Math.max(0, 1 - shipEvasion(ship.speed));
}

/** Корабль с новым опытом: уровни растут, пока хватает накопленного, прочность — вместе с ними. */
export function withExperience(ship: Ship, gained: number): Ship {
  if (!(gained > 0) || ship.level >= SHIP_MAX_LEVEL) return ship;
  let { level } = ship;
  let experience = ship.experience + gained;
  while (level < SHIP_MAX_LEVEL && experience >= getExperienceForLevel(level)) {
    experience -= getExperienceForLevel(level);
    level++;
  }
  if (level >= SHIP_MAX_LEVEL) experience = 0;
  if (level === ship.level) return { ...ship, experience };
  const stats = calculateShipStats(ship.type, level, ship.upgradeLevel);
  return {
    ...ship,
    level,
    experience,
    maxHp: stats.maxHp,
    // Раненый остаётся раненым в той же доле: уровень — не бесплатный ремонт.
    hp: ship.maxHp.gt(0) ? ship.hp.mul(stats.maxHp).div(ship.maxHp) : stats.maxHp,
    dps: stats.dps,
    armor: stats.armor,
  };
}

/** Снять корабль с поста: приписанный помнит пост и вернётся на него, вызванный — нет. */
const toDock = (ship: Ship): Ship =>
  ship.onCall
    ? { ...ship, assignedTo: undefined, onCall: undefined, status: 'repairing' }
    : { ...ship, status: 'repairing' };

/** Вернуть в строй: на свой пост или в резерв. */
export const fromDock = (ship: Ship): Ship => ({ ...ship, status: ship.assignedTo ? 'defending' : 'idle' });

/** Приписать корабль. Пустая цель — в резерв; чинящийся останется в доке и вернётся уже туда. */
export function assignShipTo(ship: Ship, targetId: string | undefined): Ship {
  const next: Ship = { ...ship, assignedTo: targetId || undefined, onCall: undefined, homePost: undefined };
  return ship.status === 'repairing' ? next : fromDock(next);
}

/**
 * Приказ игрока. Охрана каравана — дело на один рейс, поэтому прежний пост корабль запоминает (bigplan 73):
 * раньше после рейса он уходил в резерв, и база молча оставалась без него. С каравана на караван переходит
 * с тем же постом; любой другой приказ — новый пост, и помнить нечего.
 */
export function orderShip(ship: Ship, targetId: string, caravans: ReadonlyArray<{ id: string }>): Ship {
  const escorts = (post: string | undefined) => caravans.some((caravan) => caravan.id === post);
  const next = assignShipTo(ship, targetId);
  // Вызванный «Автозащитой» стоял не на своём посту: его место — резерв.
  if (!escorts(targetId) || ship.onCall) return next;
  const home = escorts(ship.assignedTo) ? ship.homePost : ship.assignedTo;
  return home ? { ...next, homePost: home } : next;
}

/** Отправить на ремонт руками: до порога, не дожидаясь отступления. */
export const sendToDock = (ship: Ship): Ship => (healthOf(ship) >= 1 ? ship : toDock(ship));

/** Прочность без урона — чинить нечего. */
export const isDamaged = (ship: Ship): boolean => healthOf(ship) < 1;

/** Сколько миллисекунд до полной прочности в доке; null — ремонт выключен в редакторе. */
export function dockMsLeft(ship: Ship): number | null {
  const perMinute = FLEET_DOCK_REPAIR_PER_MINUTE.get();
  return perMinute > 0 ? (Math.max(0, 1 - healthOf(ship)) / perMinute) * 60_000 : null;
}

/**
 * Флот на время одного шага игры.
 *
 * Бой базы, платформ и караванов идёт в разных местах тика, а корабли у них общие: все три
 * обращаются сюда, и урон, полученный у платформы, виден каравану того же шага. Список кораблей
 * подменяется только настоящим изменением — `ships === fleet.ships` значит «новую ссылку в стор не
 * класть».
 */
export class FleetSession {
  ships: Ship[];
  /** Посты, где идёт бой: там не чинятся и оттуда не отзывают. */
  readonly engaged = new Set<string>();
  readonly retreated: Ship[] = [];
  readonly lost: Ship[] = [];
  /** Перешли порог при выключенном отступлении: ещё можно спасти. */
  readonly endangered: Ship[] = [];
  readonly promoted: Ship[] = [];
  /** Сколько кораблей на этом шаге вышли из боя живыми (bigplan 72). */
  survived = 0;

  private readonly autoDefend: boolean;
  private readonly autoRetreat: boolean;
  private readonly damageMult: number;

  constructor(fleet: Pick<FleetState, 'ships' | 'autoDefend' | 'autoRetreat'>, damageMult = 1) {
    this.ships = fleet.ships;
    this.autoDefend = fleet.autoDefend;
    this.autoRetreat = fleet.autoRetreat !== false;
    this.damageMult = damageMult;
  }

  force(post: string): PostForce | null {
    return this.ships.length === 0 ? null : fleetRoster(this.ships).posts.get(post) ?? null;
  }

  /** Урон поста в секунду с политиками. */
  dps(post: string): number {
    return (this.force(post)?.dps ?? 0) * this.damageMult;
  }

  /** Вылетит ли кто-нибудь по тревоге — для сообщения в начале волны. */
  get hasReserve(): boolean {
    return this.autoDefend && this.ships.length > 0 && fleetRoster(this.ships).reserve.length > 0;
  }

  /** Идёт бой: позвать из резерва столько, сколько не хватает до `needDps`. */
  engage(post: string, needDps: () => number): void {
    if (this.ships.length === 0) return;
    this.engaged.add(post);
    this.callReserve(post, needDps);
    this.enlist(post);
  }

  private callReserve(post: string, needDps: () => number): void {
    if (!this.hasReserve) return;
    let missing = needDps() - this.dps(post);
    if (!(missing > 0)) return;
    const called = new Set<string>();
    for (const ship of fleetRoster(this.ships).reserve) {
      if (missing <= 0) break;
      called.add(ship.id);
      missing -= ship.dps.toNumber() * this.damageMult;
    }
    this.ships = this.ships.map((s) =>
      called.has(s.id) ? { ...s, assignedTo: post, onCall: true, status: 'defending' as const } : s,
    );
  }

  /**
   * Отметить участников боя — всех, кто стоит на этом посту. Отметку снимает standDown, поэтому список
   * меняется дважды за бой, а не каждый шаг: `fresh` в сводке говорит, что отмечать больше некого.
   */
  private enlist(post: string): void {
    if (!this.force(post)?.fresh) return;
    this.ships = this.ships.map((s) =>
      s.assignedTo === post && s.status !== 'repairing' && !s.inBattle ? { ...s, inBattle: true } : s,
    );
  }

  /** Урон по кораблям поста: по запасу прочности, с бронёй и уклонением. */
  hit(post: string, damage: number, enemyPower: number): void {
    const force = this.force(post);
    if (!force || !(damage > 0)) return;
    const threshold = FLEET_RETREAT_SHARE.get();
    const gone = new Set<string>();
    this.ships = this.ships.map((ship) => {
      if (ship.assignedTo !== post || ship.status === 'repairing') return ship;
      const max = ship.maxHp.toNumber();
      const hp = ship.hp.toNumber();
      const taken = damage * (max / force.maxHp) * shipDamageFactor(ship, enemyPower);
      const limit = max * threshold;
      const left = hp - taken;
      if (left > limit) return { ...ship, hp: D(left) };
      if (this.autoRetreat) {
        /*
         * На пороге корабль уходит с тем, что было у порога: добивать отступающего значило бы, что
         * при редком шаге флот гибнет, а при частом — нет.
         */
        const retreating = toDock({ ...ship, hp: D(Math.min(hp, limit)) });
        this.retreated.push(retreating);
        return retreating;
      }
      const hurt = { ...ship, hp: D(Math.max(0, left)) };
      if (left <= 0) {
        gone.add(ship.id);
        this.lost.push(hurt);
      } else if (hp > limit) {
        this.endangered.push(hurt);
      }
      return hurt;
    });
    if (gone.size > 0) this.ships = this.ships.filter((s) => !gone.has(s.id));
  }

  /** Опыт за убитых: поровну всем, кто на посту. `levels` — сумма уровней убитых врагов. */
  reward(post: string, levels: number): void {
    const force = this.force(post);
    const share = force ? (levels * FLEET_XP_PER_ENEMY_LEVEL.get()) / force.count : 0;
    if (!(share > 0)) return;
    let changed = false;
    const next = this.ships.map((ship) => {
      if (ship.assignedTo !== post || ship.status === 'repairing') return ship;
      const grown = withExperience(ship, share);
      if (grown !== ship) changed = true;
      if (grown.level > ship.level) this.promoted.push(grown);
      return grown;
    });
    if (changed) this.ships = next;
  }

  /**
   * Конец шага: вызванные, чей бой кончился, летят в резерв; с пропавшего поста корабль свободен —
   * охранник каравана возвращается на свой прежний, если тот ещё есть. Уцелевшие участники законченного
   * боя сосчитаны. Ушедший в док бой тоже пережил; погибшего в списке уже нет.
   */
  standDown(posts: ReadonlyArray<ReadonlyArray<{ id: string }>>): void {
    if (this.ships.length === 0) return;
    const { homes, onCall, inBattle } = fleetRoster(this.ships);
    const missing = (post: string) => post !== BASE_POST && !posts.some((list) => list.some((p) => p.id === post));
    let orphans = false;
    for (const post of homes) if (missing(post)) orphans = true;
    if (!orphans && onCall === 0 && inBattle === 0) return;
    let changed = false;
    const next = this.ships.map((ship) => {
      let s = ship;
      if (s.inBattle && (!s.assignedTo || s.status === 'repairing' || !this.engaged.has(s.assignedTo))) {
        this.survived++;
        changed = true;
        s = { ...s, inBattle: undefined };
      }
      if (!s.assignedTo) return s;
      const recalled = s.onCall && (!this.autoDefend || !this.engaged.has(s.assignedTo));
      if (!recalled && !missing(s.assignedTo)) return s;
      changed = true;
      return assignShipTo(s, !recalled && s.homePost && !missing(s.homePost) ? s.homePost : undefined);
    });
    if (changed) this.ships = next;
  }

  /** Ремонт вне боя. Возвращает починившихся — их ждёт сообщение, только если они были в доке. */
  repair(dt: number): Ship[] {
    if (this.ships.length === 0 || !(dt > 0) || fleetRoster(this.ships).damaged === 0) return [];
    const heal = (FLEET_DOCK_REPAIR_PER_MINUTE.get() * dt) / 60;
    if (!(heal > 0)) return [];
    const back: Ship[] = [];
    let changed = false;
    const next = this.ships.map((ship) => {
      if (healthOf(ship) >= 1) return ship;
      const docked = ship.status === 'repairing';
      if (!docked && ship.assignedTo && this.engaged.has(ship.assignedTo)) return ship;
      changed = true;
      const hp: Decimal = ship.hp.add(ship.maxHp.mul(heal)).min(ship.maxHp);
      if (!docked || hp.lt(ship.maxHp)) return { ...ship, hp };
      const ready = fromDock({ ...ship, hp });
      back.push(ready);
      return ready;
    });
    if (changed) this.ships = next;
    return back;
  }
}

/** Сколько урона нужно, чтобы добить врагов с такой прочностью вовремя. */
export const dpsToClear = (enemyHp: number): number => enemyHp / FLEET_CLEAR_SECONDS.get();

/**
 * Сколько урона нужно у базы. Доля волны растёт с уроном всё медленнее, поэтому резерв летит до
 * четырёх «половинных» уронов — это 80 % того, что флот вообще может взять на себя.
 */
export const baseNeedDps = (): number => FLEET_BASE_HALF_DPS.get() * 4;

/**
 * Освободить корабли, чей пост исчез (аудит 12.2026, п. 146). Такой корабль вечно числился «на
 * защите» и не защищал ничего. Смотрим на живые посты, а не на только что удалённый: так лечатся и
 * сейвы, где платформа исчезла раньше.
 */
export function releaseOrphanShips(ships: Ship[], posts: ReadonlyArray<{ id: string }>): Ship[] {
  const session = new FleetSession({ ships, autoDefend: true });
  // Вызванных не трогаем: их отзовёт ближайший шаг, а здесь известны только посты.
  for (const post of fleetRoster(ships).homes) session.engaged.add(post);
  session.standDown([posts]);
  return session.ships;
}
