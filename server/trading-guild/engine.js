/** Хозяйство гильдии. Все активы приходят из сейфа, изменения возвращаются для журнала. */
import { dbUnits, fromUnits, mulUnits, VAULT_CREDITS } from '../market-vault.js';
import { RESOURCE_REFERENCE_PRICES } from '../market-sim/universe.js';

export const GUILD_KEY = 'free-traders';
export const GUILD_NAME = 'Гильдия вольных торговцев';
export const STEP_MS = 5 * 60 * 1000;
export const RESOURCES = ['ore', 'ice', 'carbon', 'steel'];
export const INITIAL_CAPITAL = '50000';
export const INITIAL_STOCK = '600';
const U = dbUnits;
const min = (a, b) => a < b ? a : b;
const max = (a, b) => a > b ? a : b;

export const PROJECTS = [
  { title: 'Дополнительный склад', effect: 'Вместимость складов +500', cost: '4000', hours: 2,
    needs: { steel: 1200, carbon: 600 } },
  { title: 'Добывающий модуль', effect: 'Добыча сырья +25%', cost: '6000', hours: 3,
    needs: { steel: 1600, ice: 1000 } },
  { title: 'Переработка стали', effect: 'Выпуск стали +25%', cost: '8000', hours: 4,
    needs: { ore: 2400, carbon: 1600, steel: 800 } },
  { title: 'Торговый маршрут', effect: 'Объём торговых партий +25%', cost: '10000', hours: 5,
    needs: { steel: 2000, ice: 1800, carbon: 1000 } },
];

export function initialState(now, seed) {
  return { version: 1, lastAt: now - STEP_MS, seed, completed: 0, project: null,
    anchors: {}, events: [] };
}

/** Детерминированный разброс сроков, не меняется при повторном исполнении шага. */
function jitter(seed, n) {
  return (((seed ^ Math.imul(n + 1, 2654435761)) >>> 0) % 31) / 100;
}

export function stepEconomy(previous, balances, quotes, now, liquidity = {}) {
  const state = structuredClone(previous);
  const elapsed = Math.floor((now - state.lastAt) / STEP_MS);
  if (elapsed < 1) return null;
  // После долгого простоя только сутки производства; прошлую книгу ордеров не разыгрываем.
  const ticks = Math.min(288, elapsed);
  state.lastAt = now;
  const stock = Object.fromEntries([...RESOURCES, VAULT_CREDITS].map(r => [r, U(balances[r] ?? '0')]));
  const changes = [];
  const event = text => {
    state.events = [{ at: now, text }, ...state.events].slice(0, 8);
  };
  const change = (resource, amount, reason) => {
    if (amount === 0n) return;
    if (stock[resource] + amount < 0n) throw new Error('GUILD_NEGATIVE_BALANCE');
    stock[resource] += amount;
    changes.push({ resource, amount: fromUnits(amount), reason });
  };

  const priorCompleted = state.completed;
  if (state.project?.finishAt && now >= state.project.finishAt) {
    event(`Завершён проект «${state.project.title}». ${state.project.effect}.`);
    state.completed += 1;
    state.project = null;
  }
  // За прошедший период работают прежние мощности, новый модуль не производит задним числом.
  const warehouses = Math.ceil(priorCompleted / 4);
  const mines = Math.floor((priorCompleted + 2) / 4);
  const mills = Math.floor((priorCompleted + 1) / 4);
  const routes = Math.floor(state.completed / 4);
  const cap = U(String(3000 + warehouses * 500));

  // Сырьё добывается, сталь требует руду и углерод; переполнение не создаёт скрытый склад.
  for (const resource of RESOURCES.slice(0, 3)) {
    const output = U(String(20 * (1 + mines * 0.25) * ticks));
    change(resource, min(output, max(0n, cap - stock[resource])), 'guild_production');
  }
  const steel = min(U(String(8 * (1 + mills * 0.25) * ticks)),
    min(max(0n, cap - stock.steel), min(stock.ore / 2n, stock.carbon)));
  change('ore', -steel * 2n, 'guild_processing');
  change('carbon', -steel, 'guild_processing');
  change('steel', steel, 'guild_production');

  // Внешний сбыт переводит ограниченную часть запасов в деньги; денег из воздуха по запросу нет.
  for (const resource of RESOURCES) {
    // Заполненный склад должен освобождаться и при богатой казне: иначе закупки этого
    // ресурса исчезнут навсегда. Излишек уходит на обслуживание торговой сети.
    const supplies = min(max(0n, stock[resource] - U('1500')), U(String(20 * ticks)));
    change(resource, -supplies, 'guild_network_supplies');
  }
  for (const resource of RESOURCES) {
    if (stock[VAULT_CREDITS] >= U('50000')) break;
    const quantity = min(max(0n, stock[resource] - U('500')), U(String(10 * ticks)));
    const price = U((RESOURCE_REFERENCE_PRICES[resource] * 0.5).toFixed(6));
    change(resource, -quantity, 'guild_external_sale');
    change(VAULT_CREDITS, mulUnits(quantity, price), 'guild_external_income');
  }
  change(VAULT_CREDITS, -min(stock[VAULT_CREDITS], U(String(4 * ticks))), 'guild_upkeep');

  if (!state.project && state.completed < 9) {
    const template = PROJECTS[state.completed % PROJECTS.length];
    const tier = 1 + Math.floor(state.completed / PROJECTS.length);
    const cost = U(template.cost) * BigInt(tier);
    if (stock[VAULT_CREDITS] >= cost + U('10000')) {
      change(VAULT_CREDITS, -cost, 'guild_project_budget');
      state.project = { title: template.title, effect: template.effect, finishAt: null,
        durationMs: Math.round(template.hours * 3600000 * (1 + jitter(state.seed, state.completed))),
        needs: Object.fromEntries(Object.entries(template.needs).map(([r, q]) => [r, q * tier])),
        supplied: {} };
      event(`Открыта закупка материалов для проекта «${template.title}».`);
    }
  }
  if (state.project && !state.project.finishAt) {
    const p = state.project;
    for (const [resource, required] of Object.entries(p.needs)) {
      const missing = U(String(required)) - U(p.supplied[resource] ?? '0');
      const allocated = min(missing, max(0n, stock[resource] - U('200')));
      change(resource, -allocated, 'guild_project_material');
      p.supplied[resource] = fromUnits(U(p.supplied[resource] ?? '0') + allocated);
    }
    if (Object.entries(p.needs).every(([r, q]) => U(p.supplied[r]) >= U(String(q)))) {
      p.finishAt = now + p.durationMs;
      event(`Начато строительство: ${p.title}.`);
    }
  }

  const orders = [];
  let spendable = max(0n, stock[VAULT_CREDITS] - U('2000'));
  for (const resource of RESOURCES) {
    const ref = RESOURCE_REFERENCE_PRICES[resource];
    const quote = Number(quotes[resource]);
    const target = Number.isFinite(quote) && quote > 0 ? Math.max(ref * 0.7, Math.min(ref * 1.3, quote)) : ref;
    const previousAnchor = state.anchors[resource] ?? ref;
    const anchor = Math.max(previousAnchor * 0.97, Math.min(previousAnchor * 1.03, target));
    state.anchors[resource] = anchor;
    const bid = U((Math.min(ref * 0.75, anchor * 0.70)).toFixed(6));
    const ask = U((Math.max(ref * 1.35, anchor * 1.45)).toFixed(6));
    const lot = U(String(100 + routes * 25));
    // Глубина влияет лишь на дополнительные партии. Базовые 100 остаются даже при
    // фиктивных встречных предложениях; онлайн-счётчик не участвует в решении.
    const suppliedMarket = U(liquidity[`${resource}:sell`] ?? '0') >= U('400');
    const demandedMarket = U(liquidity[`${resource}:buy`] ?? '0') >= U('400');
    const sell = min(suppliedMarket ? U('100') : lot, stock[resource]);
    if (sell >= U('10')) orders.push({ type: 'sell', resource, quantity: fromUnits(sell), pricePerUnit: fromUnits(ask) });

    const missing = state.project && !state.project.finishAt
      ? max(0n, U(String(state.project.needs[resource] ?? 0)) - U(state.project.supplied[resource] ?? '0')) : 0n;
    const wanted = min(demandedMarket ? U('100') : lot + min(missing, lot), max(0n, cap - stock[resource]));
    // Резерв 3% покрывает стандартные 2% комиссии и округление; не расходуем деньги дважды.
    const unitCost = mulUnits(bid, U('1.03'));
    const affordable = unitCost > 0n ? (spendable / unitCost) * U('1') : 0n;
    const buy = min(wanted, affordable);
    if (buy >= U('10')) {
      spendable -= mulUnits(buy, unitCost);
      orders.push({ type: 'buy', resource, quantity: fromUnits(buy), pricePerUnit: fromUnits(bid) });
    }
  }
  return { state, changes, orders };
}

export function publicDevelopment(state, enabled = true) {
  const p = state.project;
  return {
    nextSupplyAt: enabled ? state.lastAt + STEP_MS : null,
    completedProjects: state.completed,
    project: p ? { title: p.title, effect: p.effect, finishAt: p.finishAt,
      materials: Object.entries(p.needs).map(([resource, quantity]) => ({
        resource, required: String(quantity), supplied: p.supplied[resource] ?? '0',
      })) } : null,
    events: state.events,
  };
}
