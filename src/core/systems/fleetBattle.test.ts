/** Флот в бою (аудит 12.2026, п. 147): где корабль, что защищает, когда выходит из боя и гибнет. */

import { describe, expect, it } from 'vitest';
import type { Ship, ShipType } from '../gameTypes';
import { SHIP_DEFINITIONS, calculateShipStats, getExperienceForLevel } from '../constants/ships';
import { D } from '../math/format';
import {
  BASE_POST,
  FleetSession,
  SHIP_MAX_LEVEL,
  assignShipTo,
  orderShip,
  baseNeedDps,
  dockMsLeft,
  fleetFireShare,
  fleetRoster,
  fleetWaveShare,
  isIntercepted,
  releaseOrphanShips,
  sendToDock,
  shipDamageFactor,
  shipEvasion,
  withExperience,
} from './fleetBattle';
import { fleetNotices } from './fleetNotices';
import { baseGuard, baseGuardLine, fleetPosts, fleetSummary, shipStatus, shipTitle, shipsInOrder, waveGuard } from './fleetStatus';

let n = 0;
const ship = (type: ShipType, over: Partial<Ship> = {}): Ship => {
  const stats = calculateShipStats(type, 1);
  return {
    id: `ship${++n}`,
    type,
    name: `К-${n}`,
    level: 1,
    experience: 0,
    upgradeLevel: 0,
    hp: stats.maxHp,
    ...stats,
    status: over.assignedTo ? 'defending' : 'idle',
    ...over,
  } as Ship;
};
const session = (ships: Ship[], over: { autoDefend?: boolean; autoRetreat?: boolean } = {}, mult = 1) =>
  new FleetSession({ ships, autoDefend: true, ...over }, mult);
const hpOf = (s: Ship) => s.hp.div(s.maxHp).toNumber();

describe('доля волны у базы', () => {
  it('растёт с уроном флота, но предел не пройден ни при каком числе кораблей', () => {
    expect(fleetWaveShare(0)).toBe(0);
    expect(fleetWaveShare(100)).toBeCloseTo(0.35, 5);
    expect(fleetWaveShare(200)).toBeGreaterThan(fleetWaveShare(100));
    expect(fleetWaveShare(1e9)).toBeLessThanOrEqual(0.7);
  });

  it('перехват идёт по номеру врага: ровно доля волны в любом забеге', () => {
    for (const share of [0.1, 0.35, 0.47, 0.7]) {
      const taken = Array.from({ length: 100 }, (_, i) => isIntercepted(i, share)).filter(Boolean).length;
      expect(taken, `доля ${share}`).toBe(Math.round(share * 100));
    }
    // Врагов без номера (старый сейв посреди волны) флот не трогает, пустой флот — никого.
    expect(isIntercepted(undefined, 0.7)).toBe(false);
    expect(isIntercepted(3, 0)).toBe(false);
  });
});

describe('один корабль — один пост', () => {
  it('стрелять по двум местам сразу корабль не может, а вызванный уходит из резерва', () => {
    const fleet = session([ship('dreadnought', { assignedTo: 'a' }), ship('dreadnought')]);
    fleet.engage('a', () => 0);
    expect(fleet.dps('a')).toBe(200);
    expect(fleet.dps('b')).toBe(0);
    fleet.engage('b', () => 100);
    expect(fleet.dps('b')).toBe(200);
    // Третьему месту лететь некому: резерв пуст, а с чужого поста корабль не снимают.
    fleet.engage('c', () => 100);
    expect(fleet.dps('c')).toBe(0);
    expect(fleet.ships.map((s) => s.assignedTo)).toEqual(['a', 'b']);
  });

  it('летит столько, сколько не хватает, а не весь резерв', () => {
    const fleet = session([ship('fighter'), ship('dreadnought'), ship('cruiser'), ship('corvette')]);
    fleet.engage(BASE_POST, () => 250);
    // Сильные первыми: дредноут 200 + крейсер 80.
    expect(fleet.ships.filter((s) => s.onCall).map((s) => s.type).sort()).toEqual(['cruiser', 'dreadnought']);
  });

  it('без «Автозащиты» резерв стоит, раненый тоже не вылетает', () => {
    const off = session([ship('dreadnought')], { autoDefend: false });
    off.engage('a', () => 100);
    expect(off.ships[0].assignedTo).toBeUndefined();
    const hurt = ship('dreadnought');
    const wounded = session([{ ...hurt, hp: hurt.maxHp.mul(0.5) }]);
    wounded.engage('a', () => 100);
    expect(wounded.ships[0].assignedTo).toBeUndefined();
  });

  it('после боя вызванный возвращается в резерв, приписанный остаётся', () => {
    const fleet = session([ship('fighter', { assignedTo: 'a' }), ship('dreadnought')]);
    fleet.engage('a', () => 100);
    const next = session(fleet.ships);
    next.engaged.add('a');
    next.standDown([[{ id: 'a' }]]);
    expect(next.ships.map((s) => s.assignedTo)).toEqual(['a', 'a']);
    const calm = session(next.ships);
    calm.standDown([[{ id: 'a' }]]);
    expect(calm.ships.map((s) => [s.assignedTo, s.status, s.onCall])).toEqual([
      ['a', 'defending', undefined],
      [undefined, 'idle', undefined],
    ]);
  });

  it('пост исчез — корабль в резерве, база постом остаётся всегда (п. 146)', () => {
    const freed = releaseOrphanShips([ship('fighter', { assignedTo: 'нет' }), ship('fighter', { assignedTo: BASE_POST })], []);
    expect(freed.map((s) => [s.assignedTo, s.status])).toEqual([
      [undefined, 'idle'],
      [BASE_POST, 'defending'],
    ]);
    const ships = [ship('fighter', { assignedTo: 'p' })];
    expect(releaseOrphanShips(ships, [{ id: 'p' }])).toBe(ships);
  });
});

describe('урон, отступление и гибель', () => {
  it('урон делится по прочности; броня и скорость его режут', () => {
    const fleet = session([ship('fighter', { assignedTo: 'a' }), ship('dreadnought', { assignedTo: 'a' })]);
    fleet.hit('a', 160, 50);
    const [small, big] = fleet.ships;
    expect(small.maxHp.sub(small.hp).toNumber()).toBeCloseTo(10 * shipDamageFactor(small, 50), 6);
    expect(big.maxHp.sub(big.hp).toNumber()).toBeCloseTo(150 * shipDamageFactor(big, 50), 6);
    // Дредноут медленный, но броня 180 против удара 50 держит лучше, чем уклонение истребителя.
    expect(shipDamageFactor(big, 50)).toBeLessThan(shipDamageFactor(small, 50));
    // Слабых ударов броня держит больше, но неуязвимым не делает.
    expect(shipDamageFactor(big, 5)).toBeLessThan(shipDamageFactor(big, 500));
    expect(shipDamageFactor(big, 5)).toBeGreaterThan(0);
  });

  it('на пороге корабль уходит в док живым, каким бы сильным ни был удар', () => {
    for (const damage of [2_000, 1e9]) {
      const fleet = session([ship('dreadnought', { assignedTo: 'a' })]);
      fleet.hit('a', damage * 10, 1e9);
      expect(fleet.lost).toHaveLength(0);
      expect(fleet.retreated).toHaveLength(1);
      expect(fleet.ships[0]).toMatchObject({ status: 'repairing', assignedTo: 'a' });
      expect(hpOf(fleet.ships[0])).toBeCloseTo(0.3, 6);
      // В доке он не защищает и под огонь не попадает.
      expect(fleet.dps('a')).toBe(0);
      const before = fleet.ships[0].hp;
      fleet.hit('a', damage, 100);
      expect(fleet.ships[0].hp).toBe(before);
    }
  });

  it('отступление выключено: сначала предупреждение, потом гибель', () => {
    const start = ship('dreadnought', { assignedTo: 'a' });
    const fleet = session([start], { autoRetreat: false });
    const blow = (start.maxHp.toNumber() * 0.75) / shipDamageFactor(start, 1000);
    fleet.hit('a', blow, 1000);
    expect(fleet.endangered).toHaveLength(1);
    expect(fleet.lost).toHaveLength(0);
    expect(fleetNotices({ ...fleet, repaired: [] })[0].title).toContain('на грани гибели');
    // Второй удар ниже порога предупреждения уже не повторяет.
    fleet.hit('a', blow * 0.01, 1000);
    expect(fleet.endangered).toHaveLength(1);
    fleet.hit('a', blow, 1000);
    expect(fleet.lost.map((s) => s.id)).toEqual([start.id]);
    expect(fleet.ships).toHaveLength(0);
  });

  it('старый сейв без настройки отступает: гибель — только по решению игрока', () => {
    const fleet = new FleetSession({ ships: [ship('fighter', { assignedTo: 'a' })], autoDefend: false });
    fleet.hit('a', 1e6, 1e6);
    expect(fleet.lost).toHaveLength(0);
    expect(fleet.ships).toHaveLength(1);
  });
});

describe('ремонт', () => {
  it('в доке — 10 % в минуту, потом сам возвращается на пост', () => {
    const hurt = ship('cruiser', { assignedTo: 'a' });
    const docked = sendToDock({ ...hurt, hp: hurt.maxHp.mul(0.5) });
    expect(dockMsLeft(docked)).toBeCloseTo(5 * 60_000, 0);
    const fleet = session([docked]);
    expect(fleet.repair(60)).toHaveLength(0);
    expect(hpOf(fleet.ships[0])).toBeCloseTo(0.6, 6);
    expect(fleet.repair(241).map((s) => s.id)).toEqual([hurt.id]);
    expect(fleet.ships[0]).toMatchObject({ status: 'defending', assignedTo: 'a' });
    expect(hpOf(fleet.ships[0])).toBe(1);
  });

  it('на посту в бою не чинится, вне боя — чинится', () => {
    const hurt = ship('cruiser', { assignedTo: 'a' });
    const half = { ...hurt, hp: hurt.maxHp.mul(0.5) };
    const fighting = session([half]);
    fighting.engaged.add('a');
    fighting.repair(60);
    expect(fighting.ships[0]).toBe(half);
    const calm = session([half]);
    calm.repair(60);
    expect(hpOf(calm.ships[0])).toBeCloseTo(0.6, 6);
  });

  it('переназначение чинящегося не вынимает его из дока, целый корабль в док не встаёт', () => {
    const hurt = ship('cruiser');
    const docked = sendToDock({ ...hurt, hp: hurt.maxHp.mul(0.5) });
    expect(assignShipTo(docked, 'b')).toMatchObject({ status: 'repairing', assignedTo: 'b' });
    expect(assignShipTo(hurt, 'b')).toMatchObject({ status: 'defending', assignedTo: 'b' });
    expect(assignShipTo(ship('cruiser', { assignedTo: 'b' }), '')).toMatchObject({ status: 'idle', assignedTo: undefined });
    expect(sendToDock(hurt)).toBe(hurt);
  });
});

describe('опыт и флагман', () => {
  it('опыт делится поровну, уровень поднимает характеристики, рана остаётся раной', () => {
    const fleet = session([ship('fighter', { assignedTo: 'a' }), ship('fighter', { assignedTo: 'a' }), ship('fighter')]);
    fleet.reward('a', 20);
    expect(fleet.ships.map((s) => s.experience)).toEqual([30, 30, 0]);

    const hurt = { ...ship('cruiser'), hp: SHIP_DEFINITIONS.cruiser.baseHp.mul(0.5) };
    const grown = withExperience(hurt, getExperienceForLevel(1) + 10);
    expect([grown.level, grown.experience]).toEqual([2, 10]);
    expect(grown.maxHp.eq(calculateShipStats('cruiser', 2).maxHp)).toBe(true);
    expect(hpOf(grown)).toBeCloseTo(0.5, 6);
    const top = withExperience(hurt, 1e9);
    expect(top.level).toBe(SHIP_MAX_LEVEL);
    expect(withExperience(top, 100)).toBe(top);
  });

  it('флагман даёт +20 % своему посту, второй не складывается', () => {
    const at = (types: ShipType[]) => fleetRoster(types.map((t) => ship(t, { assignedTo: 'a' }))).posts.get('a')!.dps;
    expect(at(['dreadnought', 'flagship'])).toBeCloseTo(350 * 1.2, 6);
    expect(at(['dreadnought', 'flagship', 'flagship'])).toBeCloseTo(500 * 1.2, 6);
    const apart = fleetRoster([ship('dreadnought', { assignedTo: 'a' }), ship('flagship', { assignedTo: 'b' })]);
    expect(apart.posts.get('a')!.dps).toBe(200);
  });

  it('огонь флот принимает по запасу прочности и не больше половины', () => {
    const force = (count: number) => fleetRoster(Array.from({ length: count }, () => ship('fighter', { assignedTo: 'a' }))).posts.get('a')!;
    expect(fleetFireShare(null, 1000)).toBe(0);
    expect(fleetFireShare(force(1), 900)).toBeCloseTo(0.1, 6);
    expect(fleetFireShare(force(50), 900)).toBe(0.5);
  });
});

describe('цена шага', () => {
  /** Корабль, который считает, сколько раз прочли его прочность. */
  const counted = (over: Partial<Ship>, reads: { n: number }): Ship => {
    const base = ship('dreadnought', over);
    const hp = base.hp;
    return Object.defineProperty({ ...base }, 'hp', { enumerable: true, get: () => (reads.n++, hp) }) as Ship;
  };

  it('в тишине флот не обходится ни разу и ссылка не меняется', () => {
    const reads = { n: 0 };
    const ships = Array.from({ length: 200 }, (_, i) => counted(i % 2 ? { assignedTo: BASE_POST } : {}, reads));
    fleetRoster(ships);
    const once = reads.n;
    for (let i = 0; i < 100; i++) {
      const fleet = session(ships);
      fleet.standDown([[], []]);
      fleet.repair(0.1);
      expect(fleet.ships).toBe(ships);
    }
    expect(reads.n).toBe(once);
  });
});

describe('что видит игрок', () => {
  const posts = fleetPosts([{ id: 'p', name: 'Альфа' }], [{ id: 'c', fromId: BASE_POST, toId: 'p' } as never]);

  it('посты названы словами, статус говорит место и срок', () => {
    expect(posts.map((p) => p.name)).toEqual(['Главная база', 'Платформа «Альфа»', 'Караван База → «Альфа»']);
    expect(shipStatus(ship('fighter', { assignedTo: 'p' }), posts, true).text).toBe('На посту: Платформа «Альфа»');
    expect(shipStatus(ship('fighter', { assignedTo: 'p', onCall: true }), posts, true).tone).toBe('called');
    expect(shipStatus(ship('fighter'), posts, true).text).toContain('вылетит туда');
    expect(shipStatus(ship('fighter'), posts, false).text).toContain('выключена');
    const hurt = ship('fighter', { assignedTo: BASE_POST });
    const docked = shipStatus(sendToDock({ ...hurt, hp: hurt.maxHp.mul(0.5) }), posts, true);
    expect(docked).toEqual({ tone: 'dock', text: 'В доке ещё 5м 00с, потом вернётся: Главная база' });
  });

  it('сводка считает каждый корабль один раз, чинящийся — в доке, а не на посту (bigplan 73)', () => {
    const hurt = ship('fighter', { assignedTo: BASE_POST });
    const ships = [ship('fighter', { assignedTo: BASE_POST }), sendToDock({ ...hurt, hp: hurt.maxHp.mul(0.5) }), ship('corvette'), ship('corvette', { assignedTo: 'p' })];
    expect(fleetSummary(ships, posts)).toEqual([
      { name: 'Главная база', count: 1 },
      { name: 'Платформа «Альфа»', count: 1 },
      { name: 'Резерв', count: 1 },
      { name: 'В доке', count: 1 },
    ]);
    expect(fleetSummary([], posts)).toEqual([]);
  });

  it('доля волны на плашке — та же, что в бою, с политикой на урон', () => {
    const ships = [ship('dreadnought', { assignedTo: BASE_POST }), ship('dreadnought', { assignedTo: 'p' })];
    expect(baseGuard(ships, 1)).toEqual({ count: 1, share: fleetWaveShare(200) });
    expect(baseGuard(ships, 1.5)!.share).toBeCloseTo(fleetWaveShare(session(ships, {}, 1.5).dps(BASE_POST)), 9);
    expect(baseGuard([ship('fighter')], 1)).toBeNull();
    expect(baseGuardLine(ships, false, 1)).toContain('У базы кораблей: 1');
    // Резерв у базы не числится, но с «Автозащитой» к волне прилетит — и панель обязана это сказать.
    expect(baseGuardLine([ship('fighter')], true, 1)).toContain('вылетит резерв: кораблей 1');
    expect(baseGuardLine([ship('fighter')], false, 1)).toContain('только турели');
    expect(baseGuardLine([], true, 1)).toContain('только турели');
    expect(baseNeedDps()).toBe(400);
  });

  it('к волне считается и резерв — теми же кораблями, что позовёт бой (bigplan 77)', () => {
    const ships = [ship('dreadnought', { assignedTo: BASE_POST }), ship('cruiser'), ship('fighter', { status: 'repairing' }), ship('corvette', { assignedTo: 'p' })];
    const fight = session(ships);
    fight.engage(BASE_POST, baseNeedDps);
    expect(waveGuard({ ships, autoDefend: true }, 1)).toEqual({ count: 2, called: 1, share: fleetWaveShare(fight.dps(BASE_POST)) });
    expect(waveGuard({ ships, autoDefend: false }, 1)).toMatchObject({ count: 1, called: 0 });
    expect(waveGuard({ ships: [ship('fighter')], autoDefend: false }, 1)).toBeNull();
    expect(baseGuardLine(ships, true, 1)).toContain('кораблей: 2, из них 1 из резерва');
  });

  it('карточки: повреждённые, потом сильные; рана не переставляет их посреди боя (bigplan 77)', () => {
    const [weak, strong, hurt, hurtMore] = [
      ship('fighter'),
      ship('flagship'),
      ship('cruiser', { hp: D(100) }),
      ship('corvette', { hp: D(1) }),
    ];
    expect(shipsInOrder([weak, strong, hurtMore, hurt]).map((s) => s.type)).toEqual(['cruiser', 'corvette', 'flagship', 'fighter']);
    expect(shipTitle(weak)).toBe(`${SHIP_DEFINITIONS.fighter.name} «${weak.name}»`);
  });

  it('уклонение на карточке — то самое, что в бою', () => {
    const fighter = ship('fighter', { armor: D(0) });
    expect(shipDamageFactor(fighter, 10)).toBeCloseTo(1 - shipEvasion(fighter.speed), 9);
    expect(shipEvasion(fighter.speed)).toBeGreaterThan(0.3);
  });

  it('каждое сообщение о флоте ведёт во «Флот»', () => {
    const one = [ship('fighter')];
    const notices = fleetNotices({ lost: one, endangered: one, retreated: one, promoted: one, repaired: one });
    expect(notices.map((n) => n.section)).toEqual(Array(5).fill('fleet'));
  });

  it('двадцать кораблей вышли из боя — одно сообщение, а не двадцать', () => {
    const many = Array.from({ length: 20 }, () => sendToDock({ ...ship('fighter'), hp: D(30) }));
    const notices = fleetNotices({ lost: [], endangered: [], retreated: many, promoted: [], repaired: [] });
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toContain('20');
    expect(notices[0].message).toContain('и ещё 17');
    expect(notices[0].message).toContain('7м 00с');
  });
});

describe('охранник каравана возвращается на прежний пост (bigplan 73)', () => {
  const caravans = [{ id: 'c' }, { id: 'c2' }];
  /** Конец шага, когда живы только эти посты. */
  const after = (s: Ship, posts: string[]) => {
    const fleet = session([s], { autoDefend: false });
    fleet.standDown([posts.map((id) => ({ id }))]);
    return fleet.ships[0];
  };

  it('с базы или платформы — обратно туда же, из резерва — в резерв', () => {
    for (const home of [BASE_POST, 'a']) {
      const escort = orderShip(ship('cruiser', { assignedTo: home }), 'c', caravans);
      expect(escort).toMatchObject({ assignedTo: 'c', homePost: home, status: 'defending' });
      // Пока рейс идёт, корабль при караване.
      expect(after(escort, ['a', 'c'])).toBe(escort);
      expect(after(escort, ['a'])).toMatchObject({ assignedTo: home, homePost: undefined, status: 'defending' });
    }
    expect(after(orderShip(ship('cruiser'), 'c', caravans), ['a'])).toMatchObject({ assignedTo: undefined, status: 'idle' });
  });

  it('поста больше нет — резерв; в доке корабль и остаётся, но числится за своим постом', () => {
    const escort = orderShip(ship('cruiser', { assignedTo: 'a' }), 'c', caravans);
    expect(after(escort, [])).toMatchObject({ assignedTo: undefined, homePost: undefined, status: 'idle' });
    expect(after({ ...escort, status: 'repairing' }, ['a'])).toMatchObject({ assignedTo: 'a', status: 'repairing' });
  });

  it('с каравана на караван — пост прежний; новый приказ его забывает; вызванный с поста не уходил', () => {
    const escort = orderShip(ship('cruiser', { assignedTo: BASE_POST }), 'c', caravans);
    expect(orderShip(escort, 'c2', caravans)).toMatchObject({ assignedTo: 'c2', homePost: BASE_POST });
    expect(orderShip(escort, 'a', caravans).homePost).toBeUndefined();
    expect(orderShip(escort, '', caravans)).toMatchObject({ assignedTo: undefined, homePost: undefined });
    expect(orderShip(ship('cruiser', { assignedTo: 'a', onCall: true }), 'c', caravans).homePost).toBeUndefined();
  });

  it('карточка корабля говорит, куда он вернётся', () => {
    const posts = [{ id: BASE_POST, name: 'Главная база' }, { id: 'c', name: 'Караван' }];
    const escort = orderShip(ship('cruiser', { assignedTo: BASE_POST }), 'c', caravans);
    expect(shipStatus(escort, posts, true).text).toBe('На посту: Караван. После рейса вернётся: Главная база');
  });
});

describe('бой, который корабль пережил (bigplan 72)', () => {
  const NOWHERE = [[]];
  /** Один шаг игры: бой на этих постах, урон, конец шага. */
  const step = (ships: Ship[], posts: string[], damage = 0, over: { autoDefend?: boolean; autoRetreat?: boolean } = {}) => {
    const fleet = session(ships, over);
    for (const post of posts) {
      fleet.engage(post, () => 100);
      if (damage > 0) fleet.hit(post, damage, 1);
    }
    fleet.standDown([[{ id: 'a' }], [{ id: 'c' }]]);
    return fleet;
  };

  it('засчитан, когда бой кончился, и один раз — сколько бы шагов он ни шёл', () => {
    let ships = [ship('fighter', { assignedTo: BASE_POST })];
    let survived = 0;
    for (const posts of [[], [BASE_POST], [BASE_POST], [BASE_POST], [], [], []]) {
      const fleet = step(ships, posts);
      ships = fleet.ships;
      survived += fleet.survived;
    }
    expect(survived).toBe(1);
    expect(ships[0].inBattle).toBeUndefined();
  });

  it('у базы, у платформы и при караване — одинаково; вызванный из резерва тоже участник', () => {
    for (const post of [BASE_POST, 'a', 'c']) {
      const on = step([ship('fighter', { assignedTo: post })], [post]);
      expect(step(on.ships, []).survived, post).toBe(1);
      const called = step([ship('fighter')], [post]);
      expect(called.ships[0].onCall, post).toBe(true);
      expect(step(called.ships, []).survived, post).toBe(1);
    }
  });

  it('ушедший в док бой пережил, погибший — нет', () => {
    const docked = step([ship('fighter', { assignedTo: BASE_POST })], [BASE_POST], 1e6);
    expect(docked.ships[0].status).toBe('repairing');
    expect(docked.survived).toBe(1);
    const lost = step([ship('fighter', { assignedTo: BASE_POST })], [BASE_POST], 1e6, { autoRetreat: false });
    expect(lost.ships).toEqual([]);
    expect(lost.survived + step(lost.ships, []).survived).toBe(0);
  });

  it('пост пропал посреди боя — корабль вернулся, бой засчитан', () => {
    const fleet = session([ship('fighter', { assignedTo: 'gone', inBattle: true })]);
    fleet.standDown(NOWHERE);
    expect(fleet.survived).toBe(1);
    expect(fleet.ships[0].assignedTo).toBeUndefined();
  });

  it('кто в бою не был, того не считают, и в тишине список кораблей не меняется', () => {
    const idle = [ship('fighter'), ship('fighter', { assignedTo: 'a' })];
    const off = step(idle, [BASE_POST], 0, { autoDefend: false });
    expect(off.survived).toBe(0);
    expect(off.ships).toBe(idle);
    expect(step(idle, []).ships).toBe(idle);
    // Во время боя список меняется один раз — при отметке, а не каждый шаг.
    const once = step([ship('fighter', { assignedTo: 'a' })], ['a']).ships;
    expect(step(once, ['a']).ships).toBe(once);
  });
});
