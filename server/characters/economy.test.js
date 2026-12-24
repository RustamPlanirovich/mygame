/**
 * Хозяйство персонажей: 30 дней против жадных игроков (docs/CHARACTERS_PLAN.md, этап 3).
 *
 * Условие готовности этапа — «цены не уходят, деньги не печатаются». Здесь биржа упрощена до сути: заявка
 * персонажа исполняется, когда это выгодно игроку, а не персонажу. Настоящая биржа — integration.test.js.
 */
import { describe, expect, it } from 'vitest';
import { RESOURCE_REFERENCE_PRICES as REF } from '../market-sim/universe.js';
import { creditBudget, draw, initialState, limitPrice, MIN_LOT, neatPrice, STEP_MS, stepHousehold } from './economy.js';
import { CAPITAL, ROSTER } from './roster.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = 1_800_000_000_000;
const TRADERS = ['supplier', 'smelter'];
const DAILY = 10_000;
const FEE = 0.02;

/** Котировка ходит как попало, иногда далеко за разумное: персонаж обязан это пережить. */
function quoteWalk(seed) {
  const state = { seed, draws: 0 };
  const quotes = {};
  return () => {
    for (const r of ['ore', 'ice', 'carbon', 'steel']) {
      const next = (quotes[r] ?? REF[r]) * (1 + (draw(state) - 0.5) * 0.12);
      quotes[r] = draw(state) < 0.001 ? REF[r] * 20 : Math.min(REF[r] * 3, Math.max(REF[r] * 0.2, next));
    }
    return { ...quotes };
  };
}

/**
 * @param {{ days?: number, seed?: number, dump?: boolean, drain?: boolean, crowd?: number, daily?: number }} options
 *   dump — игроки продают персонажам всё, что те берут; drain — выкупают всё, что те продают;
 *   crowd — сколько ещё чужих заявок стоит на бирже
 */
function simulate({ days = 30, seed = 7, dump = false, drain = false, crowd = 0, daily = DAILY } = {}) {
  const nextQuotes = quoteWalk(seed);
  const stations = Object.fromEntries(TRADERS.map((id, i) => [id, {
    id, profile: ROSTER[id].trade, state: initialState(START, seed * 100 + i), book: [], trades: [],
    stock: { ore: 0, ice: 0, carbon: 0, steel: 0, ...ROSTER[id].trade.stock, credits: CAPITAL },
  }]));
  const log = { toPlayers: 0, fromPlayers: 0, income: 0, fees: 0, orders: [], deals: [], peerDeals: 0, minimum: Infinity };
  let orderId = 0;

  const locked = (s) => s.book.filter((o) => o.type === 'buy').reduce((sum, o) => sum + o.remaining * o.price * (1 + FEE), 0);
  const settle = (s, order, quantity, now, withPlayer = true) => {
    const total = quantity * order.price;
    if (order.type === 'buy') { s.stock[order.resource] += quantity; if (withPlayer) log.toPlayers += total * (1 - FEE); }
    else { s.stock.credits += total * (1 - FEE); if (withPlayer) log.fromPlayers += total; }
    log.fees += total * FEE;
    if (!withPlayer) return;
    s.trades.push({ at: now, total });
    log.deals.push({ station: s.id, at: now, total });
  };

  for (let now = START; now < START + days * DAY; now += STEP_MS) {
    const quotes = nextQuotes();
    for (const s of Object.values(stations)) {
      for (const o of s.book.filter((x) => x.expires <= now)) {
        if (o.type === 'buy') s.stock.credits += o.remaining * o.price * (1 + FEE); else s.stock[o.resource] += o.remaining;
      }
      s.book = s.book.filter((o) => o.expires > now);
      s.trades = s.trades.filter((t) => t.at > now - DAY);
      // Жадные игроки держат на бирже заявки по самой выгодной для себя цене, какую персонаж ещё примет.
      const players = [];
      for (const resource of [...Object.keys(s.profile.buys), ...Object.keys(s.profile.sells)]) {
        const { type, price } = limitPrice(s.profile, resource, s.stock[resource], s.state.anchors[resource] ?? REF[resource]);
        if (type === 'buy' ? dump : drain) players.push({ id: `p${resource}`, type: type === 'buy' ? 'sell' : 'buy', resource, remaining: 1e6, price, ageMs: HOUR });
      }
      const peers = Object.values(stations).filter((x) => x !== s)
        .flatMap((x) => x.book.filter((o) => o.type === 'sell').map((o) => ({ ...o, character: x.id })));
      const next = stepHousehold(s.profile, s.state, {
        balances: s.stock, creditsInWork: locked(s), quotes, own: s.book, players, peers, liveOrders: crowd, dailyLimit: daily, quietOrders: 20, now,
        room: daily - s.trades.reduce((sum, t) => sum + t.total, 0) - s.book.reduce((sum, o) => sum + o.remaining * o.price, 0),
      });
      expect(next).not.toBeNull();
      s.state = next.state;
      for (const c of next.changes) {
        s.stock[c.resource] += c.amount;
        if (c.reason === 'character_income') log.income += c.amount;
      }
      for (const order of next.orders) {
        expect(order.quantity).toBeGreaterThanOrEqual(MIN_LOT);
        log.orders.push({ ...order, at: now, station: s.id, anchor: s.state.anchors[order.resource] });
        if (order.type === 'buy') s.stock.credits -= order.quantity * order.price * (1 + FEE); else s.stock[order.resource] -= order.quantity;
        if (order.peer) {
          const seller = stations[order.peer];
          const ask = seller.book.find((o) => o.type === 'sell' && o.resource === order.resource);
          ask.remaining -= order.quantity;
          if (ask.remaining < 1e-9) seller.book = seller.book.filter((o) => o !== ask);
          settle(s, order, order.quantity, now, false);
          settle(seller, { ...order, type: 'sell' }, order.quantity, now, false);
          log.peerDeals += 1;
        } else if (order.take) settle(s, order, order.quantity, now);
        else s.book.push({ ...order, id: ++orderId, remaining: order.quantity, expires: now + order.hours * HOUR });
      }
      // Стоящие заявки игроки разбирают сразу и целиком.
      for (const o of [...s.book]) {
        if (o.type === 'buy' ? !dump : !drain) continue;
        settle(s, o, o.remaining, now);
        s.book = s.book.filter((x) => x !== o);
      }
      log.minimum = Math.min(log.minimum, ...Object.values(s.stock));
    }
  }
  const wealth = Object.values(stations).reduce((sum, s) => sum + s.stock.credits + locked(s), 0);
  return { ...log, stations, wealth };
}

describe('30 дней', () => {
  const attacks = [
    ['никто не торгует', {}], ['продают всё подряд', { dump: true }],
    ['выкупают всю сталь', { drain: true }], ['и то и другое', { dump: true, drain: true }],
  ];
  it.each(attacks)('деньги не печатаются: %s', (_name, options) => {
    for (const seed of [1, 7, 42]) {
      const r = simulate({ ...options, seed });
      const most = TRADERS.length * (CAPITAL + 30 * DAILY);
      // Больше капитала и суточного дохода из станций не вытянуть.
      expect(r.toPlayers - r.fromPlayers).toBeLessThanOrEqual(most);
      expect(r.income).toBeLessThanOrEqual(TRADERS.length * 30 * DAILY);
      // И сами они не богатеют: лишнее тратят.
      expect(r.wealth).toBeLessThanOrEqual(TRADERS.length * (CAPITAL + 2 * DAILY));
      expect(r.minimum).toBeGreaterThanOrEqual(-1e-6);
    }
  });

  it.each(attacks)('предел оборота за любые сутки держится: %s', (_name, options) => {
    const { deals } = simulate({ ...options, days: 10 });
    let most = 0;
    for (const last of deals) {
      const day = deals.filter((d) => d.station === last.station && d.at > last.at - DAY && d.at <= last.at).reduce((sum, d) => sum + d.total, 0);
      most = Math.max(most, day);
    }
    expect(most).toBeLessThanOrEqual(DAILY + 1e-6);
    // Проверка не пустая: под напором игроков предел действительно выбирают почти весь.
    if (options.drain) expect(most).toBeGreaterThan(DAILY * 0.6);
  });

  it.each(attacks)('цены не уходят и не лучше рыночных: %s', (_name, options) => {
    for (const o of simulate({ ...options, seed: 3 }).orders) {
      const ratio = o.price / o.anchor;
      const base = o.price / REF[o.resource];
      if (o.type === 'buy' && !o.peer) {
        expect(ratio).toBeLessThanOrEqual(0.951);
        // Ниже, чем просит за тот же товар гильдия торговцев (135% базовой), — круга через неё нет.
        expect(base).toBeLessThan(1.3);
      }
      if (o.type === 'sell') {
        expect(ratio).toBeGreaterThanOrEqual(1.099);
        expect(base).toBeGreaterThan(0.75);
      }
    }
  });

  it('и на тридцатый день у всех есть дело, а заявок — единицы в сутки', () => {
    for (const options of [{}, { dump: true, drain: true }]) {
      const r = simulate(options);
      for (const id of TRADERS) {
        const own = r.orders.filter((o) => o.station === id);
        expect(own.filter((o) => o.at > START + 28 * DAY).length, `${id} ${JSON.stringify(options)}`).toBeGreaterThan(0);
        expect(own.length / 30).toBeLessThan(80);
      }
    }
    // Без игроков книга почти не меняется (у гильдии торговцев — 2300 ордеров в сутки), но персонажи торгуют друг с другом.
    const quiet = simulate();
    expect(quiet.orders.length / 30).toBeLessThan(20);
    expect(quiet.peerDeals).toBeGreaterThan(20);
    expect(quiet.peerDeals).toBeLessThan(60);
  });
});

describe('один шаг', () => {
  const { supplier: { trade: supplier }, smelter: { trade: smelter } } = ROSTER;
  const input = (over = {}) => ({
    balances: { ore: 300, ice: 300, carbon: 300, steel: 300, credits: CAPITAL }, creditsInWork: 0, quotes: {}, own: [], players: [], peers: [],
    liveOrders: 0, dailyLimit: DAILY, room: DAILY, quietOrders: 20, now: START, ...over,
  });
  const fresh = () => initialState(START, 5);
  const player = (over) => ({ id: 'x', type: 'sell', resource: 'ore', remaining: 100, price: 1.5, ageMs: HOUR, ...over });

  it('повтор шага после сбоя даёт то же самое, раньше срока шага нет', () => {
    const state = fresh();
    const first = stepHousehold(supplier, state, input());
    expect(stepHousehold(supplier, state, input())).toEqual(first);
    expect(first.orders).toHaveLength(1);
    expect(stepHousehold(supplier, first.state, input({ now: START + STEP_MS - 1 }))).toBeNull();
  });

  it('берёт заявку игрока по его цене, но не дороже своего предела и не сразу', () => {
    const take = (players) => stepHousehold(supplier, fresh(), input({ players })).orders.find((o) => o.take);
    expect(take([player()])).toMatchObject({ type: 'buy', resource: 'ore', price: 1.5, quantity: 100 });
    // Предел при таком складе — 0,92 от базовых 2 ₡.
    expect(take([player({ price: 1.95 })])).toBeUndefined();
    expect(take([player({ ageMs: 60_000 })])).toBeUndefined();
    expect(take([player({ resource: 'uranium', price: 1 })])).toBeUndefined();
    // Литейщик руду тоже берёт, а сталь отдаёт только дороже ориентира.
    const sell = (price) => stepHousehold(smelter, fresh(), input({ players: [player({ type: 'buy', resource: 'steel', price })] })).orders.find((o) => o.take);
    expect(sell(18)).toMatchObject({ type: 'sell', quantity: 100, price: 18 });
    expect(sell(16)).toBeUndefined();
  });

  it('предел оборота режет и заявку, и сделку; ноль — не торгует вовсе', () => {
    for (const room of [100, 30, 5]) {
      const { orders } = stepHousehold(supplier, fresh(), input({ room, players: [player({ remaining: 1e6 })] }));
      expect(orders.reduce((sum, o) => sum + o.quantity * o.price, 0)).toBeLessThanOrEqual(room);
    }
    expect(stepHousehold(supplier, fresh(), input({ dailyLimit: 0, room: 0, players: [player()] })).orders).toEqual([]);
    // И у другого персонажа тоже: его сталь мимо предела, но ноль значит «никакой торговли».
    const peers = [{ character: 'smelter', resource: 'steel', remaining: 100, price: 16 }];
    const hungry = { balances: { ore: 1500, ice: 1200, carbon: 1000, steel: 0, credits: CAPITAL }, peers };
    expect(stepHousehold(supplier, fresh(), input(hungry)).orders).toHaveLength(1);
    expect(stepHousehold(supplier, fresh(), input({ ...hungry, dailyLimit: 0, room: 0 })).orders).toEqual([]);
  });

  it('живых заявок много — своих не ставит, а чужие берёт', () => {
    const resting = (liveOrders) => stepHousehold(supplier, fresh(), input({ liveOrders })).orders.filter((o) => !o.take);
    expect(resting(0)).toHaveLength(1);
    expect(resting(10)[0].quantity).toBeLessThan(resting(0)[0].quantity);
    expect(resting(20)).toEqual([]);
    expect(stepHousehold(supplier, fresh(), input({ liveOrders: 50, players: [player()] })).orders).toMatchObject([{ take: true }]);
  });

  it('не соперничает с игроком, который просит то же самое', () => {
    const rivals = ['ore', 'ice', 'carbon'].map((resource) => player({ type: 'buy', resource, price: REF[resource] }));
    expect(stepHousehold(supplier, fresh(), input({ players: rivals })).orders).toEqual([]);
    // Заявка по цене-шутке — не соперник.
    expect(stepHousehold(supplier, fresh(), input({ players: rivals.map((r) => ({ ...r, price: 0.01 })) })).orders).toHaveLength(1);
  });

  it('спросили о товаре — заявка сразу, но одна и на тех же условиях', () => {
    const busy = { ...fresh(), nextOrderAt: START + DAY, lastAt: START };
    expect(stepHousehold(smelter, busy, input())).toBeNull();
    const asked = stepHousehold(smelter, busy, input({ want: 'steel' }));
    expect(asked.orders).toMatchObject([{ type: 'sell', resource: 'steel' }]);
    expect(asked.orders[0].price).toBeGreaterThanOrEqual(REF.steel * 1.1);
    expect(stepHousehold(smelter, busy, input({ want: 'steel', own: [{ id: 1, type: 'sell', resource: 'steel' }] })).orders).toEqual([]);
    expect(stepHousehold(smelter, busy, input({ want: 'steel', room: 0 })).orders).toEqual([]);
  });

  it('негодная котировка не сдвигает цену больше чем на 3% за шаг', () => {
    const state = { ...fresh(), anchors: { ore: 2, ice: 3, carbon: 4, steel: 15 } };
    for (const quote of [1e99, 0.0001, NaN, -5, Infinity, '7']) {
      const { anchors } = stepHousehold(supplier, state, input({ quotes: { ore: quote } })).state;
      expect(anchors.ore).toBeGreaterThanOrEqual(1.94);
      expect(anchors.ore).toBeLessThanOrEqual(2.06);
    }
  });

  it('после простоя работает не больше суток', () => {
    const changes = (now) => stepHousehold(smelter, fresh(), input({ now, balances: { ...input().balances, credits: 0 } })).changes;
    expect(changes(START + 365 * DAY)).toEqual(changes(START + DAY));
  });

  it('доход — до капитала, излишек тратится, в обе стороны не быстрее предела', () => {
    expect(creditBudget(CAPITAL, 0, DAILY, 24)).toBe(0);
    expect(creditBudget(0, 0, DAILY, 24)).toBe(DAILY);
    expect(creditBudget(CAPITAL - 100, 0, DAILY, 24)).toBe(100);
    // Кредиты в заявках и займах — тоже свои: иначе капитал рос бы с каждой заявкой.
    expect(creditBudget(CAPITAL - 5000, 5000, DAILY, 24)).toBe(0);
    expect(creditBudget(CAPITAL * 3, 0, DAILY, 24)).toBe(-DAILY);
    expect(creditBudget(0, 0, 0, 24)).toBe(0);
  });

  it('цена круглая и не выгоднее расчётной', () => {
    expect([neatPrice(2.64, 'buy'), neatPrice(2.64, 'sell'), neatPrice(17.23, 'buy'), neatPrice(17.23, 'sell'), neatPrice(2.6, 'sell')]).toEqual([2.6, 2.65, 17.2, 17.3, 2.6]);
  });
});
