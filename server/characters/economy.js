/**
 * ХОЗЯЙСТВО ТОРГУЮЩЕГО ПЕРСОНАЖА: чистый расчёт, без базы (docs/CHARACTERS_PLAN.md, раздел 6).
 *
 * ДЕНЬГИ НЕ ПЕЧАТАЮТСЯ. Кредиты станция получает только до своего капитала и не быстрее суточного предела;
 * всё, что сверх капитала, она тратит. Поэтому, как бы игроки ни торговали, вытянуть из персонажа можно не
 * больше «капитал + предел × дни» — это и проверяет симуляция на 30 дней.
 *
 * ЦЕНЫ НЕ ЛУЧШЕ РЫНОЧНЫХ. Ориентир — котировка сервера, прижатая к коридору вокруг базовой цены и сдвигаемая не
 * больше чем на 3% за шаг. Покупает персонаж ниже ориентира, продаёт выше: круга «купил — продал» нет.
 *
 * ЗАЯВКА СТОИТ, ПОКА НЕ ИСПОЛНЯТ ИЛИ НЕ ВЫЙДЕТ СРОК. «Гильдия торговцев» переставляет свои каждые пять минут,
 * и за полтора месяца это 69 тысяч отменённых строк; здесь заявок единицы в день.
 */

import { RESOURCE_REFERENCE_PRICES } from '../market-sim/universe.js';
import { CAPITAL } from './roster.js';

export const STEP_MS = 5 * 60_000;
const HOUR = 3_600_000;
/** Меньше биржа не принимает (market.js, MIN_ORDER_QUANTITY). */
export const MIN_LOT = 10;
/** Чужая заявка дешевле или дороже этого — не конкурент, а шутка. */
const CORRIDOR = [0.5, 1.5];

export function initialState(now, seed) {
  return { seed, draws: 0, lastAt: now - STEP_MS, hourAt: now, anchors: {}, nextOrderAt: now, nextDealAt: now, takeAfterMs: 5 * 60_000 };
}

/** Случайное число от 0 до 1. Счётчик в состоянии: повтор шага после сбоя даёт то же самое. */
export function draw(state) {
  let t = (state.seed + Math.imul(++state.draws, 0x6d2b79f5)) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const units = (value) => Math.floor(value * 100) / 100;
/** Цена, которую назвал бы человек: шаг 0,05 до десяти кредитов, дальше 0,1. Покупка — вниз, продажа — вверх. */
export function neatPrice(price, type) {
  const step = price < 10 ? 20 : 10;
  return (type === 'buy' ? Math.floor(price * step + 1e-9) : Math.ceil(price * step - 1e-9)) / step;
}

/** Производство и расход за прошедшие часы; после простоя — не больше суток. */
function runHours(profile, state, stock, now, dailyLimit, creditsInWork) {
  const passed = Math.floor((now - state.hourAt) / HOUR);
  if (passed < 1) return [];
  const hours = Math.min(24, passed);
  state.hourAt += passed * HOUR;
  const changes = [];
  const change = (resource, amount, reason) => {
    const rounded = amount < 0 ? -units(Math.min(-amount, stock[resource])) : units(amount);
    if (rounded === 0) return;
    stock[resource] += rounded;
    changes.push({ resource, amount: rounded, reason });
  };

  for (const [resource, perHour] of Object.entries(profile.mine ?? {})) {
    change(resource, clamp(profile.buys[resource].target - stock[resource], 0, perHour * hours), 'character_production');
  }
  if (profile.furnace) {
    // Две руды и углерод на сталь — как в плавильне игрока.
    const steel = units(Math.max(0, Math.min(profile.furnace * hours, profile.sells.steel.cap - stock.steel, stock.ore / 2, stock.carbon)));
    change('ore', -steel * 2, 'character_processing');
    change('carbon', -steel, 'character_processing');
    change('steel', steel, 'character_production');
  }
  for (const [resource, { use }] of Object.entries({ ...profile.buys, ...profile.peer })) {
    change(resource, -use * hours, 'character_consumption');
  }

  const budget = creditBudget(stock.credits, creditsInWork, dailyLimit, hours);
  if (budget !== 0) change('credits', budget, budget > 0 ? 'character_income' : 'character_upkeep');
  return changes;
}

/** Доход до капитала или трата излишка — в обе стороны не быстрее суточного предела. */
export function creditBudget(available, inWork, dailyLimit, hours) {
  const perHours = (dailyLimit / 24) * hours;
  const total = available + inWork;
  if (total < CAPITAL) return units(Math.min(CAPITAL - total, perHours));
  return 0 - units(Math.min(total - CAPITAL, perHours, available));
}

/** Насколько не хватает ресурса: 0 — склад полон, 1 — пусто. */
const hunger = (stock, target) => clamp(1 - stock / target, 0, 1);

/** Крайняя цена, на которую персонаж согласен. Чем нужнее товар, тем она ближе к ориентиру. */
export function limitPrice(profile, resource, stock, anchor) {
  const sells = profile.sells[resource];
  if (sells) return { type: 'sell', price: anchor * (1.25 - 0.15 * clamp(stock / sells.cap, 0, 1)) };
  return { type: 'buy', price: anchor * (0.8 + 0.15 * hunger(stock, profile.buys[resource].target)) };
}

/**
 * Один шаг.
 *
 * @param {object} profile `trade` из roster.js
 * @param {{ balances: Record<string, number>, creditsInWork: number, quotes: Record<string, number>,
 *   own: { id, type, resource }[], players: { id, type, resource, remaining: number, price: number, ageMs: number }[],
 *   peers: { character, resource, remaining: number, price: number }[], liveOrders: number,
 *   dailyLimit: number, room: number, quietOrders: number, now: number, want?: string }} input
 *   balances — свободное в сейфе, кредиты — ключ `credits`; creditsInWork — кредиты в заявках и займах;
 *   players — заявки живых игроков; liveOrders — сколько их на всей бирже; room — сколько ещё можно наторговать
 *   сегодня, ₡; want — игрок спросил об этом ресурсе: заявку ставим, не дожидаясь очереди.
 * @returns {{ state, changes, orders: { type, resource, quantity, price, hours?, take?, peer? }[] } | null}
 */
export function stepHousehold(profile, previous, input) {
  const { now, want } = input;
  if (!want && now < previous.lastAt + STEP_MS) return null;
  const state = structuredClone(previous);
  state.lastAt = Math.max(state.lastAt, now);
  const stock = { ...input.balances };
  const changes = runHours(profile, state, stock, now, input.dailyLimit, input.creditsInWork);

  const traded = [...Object.keys(profile.buys), ...Object.keys(profile.sells)];
  for (const resource of new Set([...traded, ...Object.keys(profile.peer)])) {
    const ref = RESOURCE_REFERENCE_PRICES[resource];
    const quote = Number(input.quotes[resource]);
    const target = quote > 0 && Number.isFinite(quote) ? clamp(quote, ref * 0.7, ref * 1.3) : ref;
    const last = state.anchors[resource];
    state.anchors[resource] = last ? clamp(target, last * 0.97, last * 1.03) : target;
  }

  const orders = [];
  if (input.dailyLimit <= 0) return { state, changes, orders };
  let { room } = input;
  // 3% — запас на комиссию биржи.
  const affordable = (price) => stock.credits / (price * 1.03);
  const place = (order) => {
    const cost = order.quantity * order.price;
    room -= cost;
    if (order.type === 'buy') stock.credits -= cost * 1.03;
    else stock[order.resource] -= order.quantity;
    orders.push(order);
  };

  // 1. Заявка живого игрока подошла — исполняем её. Не сразу: сначала шанс у других игроков.
  if (now >= state.nextDealAt || want) {
    const offers = input.players.filter((o) => traded.includes(o.resource) && (o.ageMs >= state.takeAfterMs || o.resource === want));
    for (const offer of offers) {
      const limit = limitPrice(profile, offer.resource, stock[offer.resource], state.anchors[offer.resource]);
      if (offer.type === limit.type || (limit.type === 'buy' ? offer.price > limit.price : offer.price < limit.price)) continue;
      const need = limit.type === 'buy'
        ? Math.min(profile.buys[offer.resource].target - stock[offer.resource], affordable(offer.price))
        : stock[offer.resource];
      const quantity = Math.floor(Math.min(offer.remaining, need, room / offer.price));
      if (quantity < MIN_LOT) continue;
      place({ type: limit.type, resource: offer.resource, quantity, price: offer.price, take: true });
      state.nextDealAt = now + (10 + 20 * draw(state)) * 60_000;
      state.takeAfterMs = (5 + 10 * draw(state)) * 60_000;
      break;
    }
  }

  // 2. Сделка с другим персонажем: редкая, по его же цене из книги. Предел оборота она не тратит.
  for (const [resource, { target }] of Object.entries(profile.peer)) {
    const ask = input.peers.find((o) => o.resource === resource);
    if (!ask || hunger(stock[resource], target) < 0.5 || ask.price > state.anchors[resource] * 1.27) continue;
    const quantity = Math.floor(Math.min(ask.remaining, target - stock[resource], affordable(ask.price)));
    if (quantity < MIN_LOT) continue;
    stock.credits -= quantity * ask.price * 1.03;
    orders.push({ type: 'buy', resource, quantity, price: ask.price, take: true, peer: ask.character });
  }

  // 3. Своя заявка. Чем больше живых заявок на бирже, тем реже и меньше; дошли до предела — ни одной.
  const share = clamp(1 - input.liveOrders / input.quietOrders, 0, 1);
  if (share > 0 && (want || (now >= state.nextOrderAt && input.own.length < profile.maxOrders))) {
    const choices = traded
      .filter((resource) => (!want || resource === want) && !input.own.some((o) => o.resource === resource)
        && !orders.some((o) => o.resource === resource))
      .map((resource) => {
        const { type, price } = limitPrice(profile, resource, stock[resource], state.anchors[resource]);
        const need = type === 'buy' ? hunger(stock[resource], profile.buys[resource].target) : stock[resource] / profile.sells[resource].cap;
        return { resource, type, price: neatPrice(price, type), need };
      })
      // Живой игрок уже просит или продаёт то же самое — не мешаем ему.
      .filter(({ resource, type, need }) => need >= 0.15 && (want || !input.players.some((o) => {
        const ratio = o.price / RESOURCE_REFERENCE_PRICES[resource];
        return o.resource === resource && o.type === type && o.remaining >= 50 && ratio >= CORRIDOR[0] && ratio <= CORRIDOR[1];
      })))
      .map((choice) => ({ ...choice, weight: choice.need * (0.5 + draw(state)) }))
      .sort((a, b) => b.weight - a.weight);
    const best = choices[0];
    if (best) {
      const wanted = (100 + 250 * draw(state)) * share;
      const most = best.type === 'buy'
        ? Math.min(profile.buys[best.resource].target - stock[best.resource], affordable(best.price))
        : stock[best.resource];
      const quantity = Math.floor(Math.min(wanted, most, room / best.price) / 10) * 10;
      if (quantity >= MIN_LOT) {
        place({ type: best.type, resource: best.resource, quantity, price: best.price, hours: 3 + Math.floor(6 * draw(state)) });
      }
    }
    // Не вышло — тоже ждём: иначе каждый шаг перебирал бы одно и то же.
    state.nextOrderAt = now + (30 + 90 * draw(state)) * 60_000 / share;
  }
  return { state, changes, orders };
}
