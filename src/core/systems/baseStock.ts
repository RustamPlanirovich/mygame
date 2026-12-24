/**
 * СКЛАД БАЗЫ: чтение и запись буфера клетки, оплата и возврат.
 *
 * `resources[*].amount` — зеркало `grid.buffers.base`, и ближайший шаг его перетирает, поэтому списывают
 * и возвращают только через `payFromBase` и `refundToBase`. Вынесено из `gameStore.ts` (аудит 12.2026,
 * п. 112).
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { Building, GameState, GridCoord, ResourceType } from '../gameTypes';
import { parseStock } from './tickBuffers';
import { INITIAL_RESOURCES } from '../constants/initialState';
import { stockCeiling } from './stockCeiling';
import type { SettledReward } from './rewardGrant';
import { settleResourceReward } from './rewardGrant';
import type { TileJob } from './construction';
import { UPGRADE_COST_GROWTH } from './construction';

// ОПТИМИЗАЦИЯ: Кэшированные Decimal константы (избегаем создания новых объектов каждый тик)
export const D_ZERO = D(0);

export const keyOf = (pos: GridCoord) => `${pos.x},${pos.y}`;

export const parseKey = (k: string): GridCoord | null => {
  const [xs, ys] = k.split(',');
  const x = Number(xs);
  const y = Number(ys);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
};

export const getBuf = (buffers: Record<string, Partial<Record<ResourceType, string>>>, key: string, res: ResourceType) => {
  const raw = buffers[key]?.[res];
  return raw == null ? D_ZERO : parseStock(raw);
};

export const setBuf = (buffers: Record<string, Partial<Record<ResourceType, string>>>, key: string, res: ResourceType, val: Decimal) => {
  const next = { ...buffers };
  const row = { ...(next[key] ?? {}) };
  row[res] = val.max(D(0)).toString();
  next[key] = row;
  return next;
};

export const syncResourcesFromBase = (resources: typeof INITIAL_RESOURCES, buffers: Record<string, Partial<Record<ResourceType, string>>>) => {
  const base = buffers.base ?? {};
  const next = { ...resources };
  for (const r of Object.keys(next) as ResourceType[]) {
    const amt = base[r] != null ? parseStock(base[r]!) : D_ZERO;
    // Важно: сохраняем production, max и другие поля, обновляем только amount
    next[r] = { ...next[r], amount: amt.min(stockCeiling(next[r].amount, next[r].max)).max(D(0)) };
  }
  return next;
};

/**
 * Срезать с буфера базы всё, что ВЫРОСЛО сверх вместимости. `resources` — запас на начало
 * изменения: если уже тогда лежало больше лимита, потолком служит он (см. stockCeiling).
 */
export const clampBaseBufferToCaps = (
  buffers: Record<string, Partial<Record<ResourceType, string>>>,
  resources: typeof INITIAL_RESOURCES,
) => {
  const baseKey = 'base';
  let next = { ...buffers };
  if (!next[baseKey]) next[baseKey] = {};

  for (const r of Object.keys(resources) as ResourceType[]) {
    const cap = stockCeiling(resources[r].amount, resources[r].max);
    const cur = getBuf(next, baseKey, r);
    if (cur.gt(cap)) {
      next = setBuf(next, baseKey, r, cap);
    }
  }

  return next;
};

/**
 * Положить награду ресурсами на склад базы; остаток сверх вместимости возвращается кредитами
 * (settled.overflowCredits), а не сгорает на ближайшем тике (аудит 12.2026, п. 138).
 */
export const grantResourceReward = (
  state: Pick<GameState, 'grid' | 'resources'>,
  reward: Partial<Record<ResourceType, Decimal>> | undefined,
): { grid: GameState['grid']; settled: SettledReward } => {
  const settled = settleResourceReward(reward, (r) => ({
    held: getBuf(state.grid.buffers, 'base', r),
    cap: state.resources[r]?.max ?? D(0),
  }));
  let buffers = state.grid.buffers;
  for (const { resource, granted } of settled.lines) {
    if (granted.gt(0)) buffers = setBuf(buffers, 'base', resource, getBuf(buffers, 'base', resource).add(granted));
  }
  return { grid: buffers === state.grid.buffers ? state.grid : { ...state.grid, buffers }, settled };
};

export const canAffordFromBase = (
  buffers: Record<string, Partial<Record<ResourceType, string>>>,
  cost: Partial<Record<ResourceType, Decimal>>,
) => {
  for (const [res, amt] of Object.entries(cost)) {
    const r = res as ResourceType;
    if (getBuf(buffers, 'base', r).lt(D(amt))) return false;
  }
  return true;
};

export const spendCostFromBase = (
  buffers: Record<string, Partial<Record<ResourceType, string>>>,
  cost: Partial<Record<ResourceType, Decimal>>,
) => {
  let next = buffers;
  for (const [res, amt] of Object.entries(cost)) {
    const r = res as ResourceType;
    const cur = getBuf(next, 'base', r);
    next = setBuf(next, 'base', r, cur.sub(D(amt)).max(D(0)));
  }
  return next;
};

/*
 * КАССА БАЗЫ — единственный способ заплатить или получить возврат за действие (аудит 12.2026,
 * п. 28 и 38).
 *
 * `resources[*].amount` — зеркало буфера базы, и ближайший шаг игры его перетирает. Постройка
 * корабля, его улучшение и ремонт списывали только зеркало: ресурсы возвращались через
 * мгновение, то есть корабли были бесплатными, а «отмена» печатала их цену. Возврат за
 * понижение и разбор корабля, наоборот, пропадал. Проверка «хватает ли» тоже идёт по буферу.
 */
export type Price = Partial<Record<ResourceType | 'credits', Decimal>>;
interface Purse {
  resources: typeof INITIAL_RESOURCES;
  buffers: Record<string, Partial<Record<ResourceType, string>>>;
  credits: Decimal;
}

export const purseOf = (state: GameState): Purse => ({
  resources: state.resources,
  buffers: state.grid.buffers,
  credits: state.currency.credits,
});

const splitPrice = (price: Price) => {
  const { credits = D(0), ...cost } = price;
  return { credits, cost: cost as Partial<Record<ResourceType, Decimal>> };
};

/** Заплатить со склада базы; null — не хватает, и ничего не списано. */
export const payFromBase = (purse: Purse, price: Price): Purse | null => {
  const { credits, cost } = splitPrice(price);
  if (purse.credits.lt(credits) || !canAffordFromBase(purse.buffers, cost)) return null;
  const buffers = spendCostFromBase(purse.buffers, cost);
  return {
    buffers,
    resources: syncResourcesFromBase(purse.resources, buffers),
    credits: purse.credits.sub(credits),
  };
};

/** Вернуть на склад базы. Сверх вместимости не кладём, но и уже лежащий излишек не срезаем. */
export const refundToBase = (purse: Purse, refund: Price): Purse => {
  const { credits, cost } = splitPrice(refund);
  let buffers = purse.buffers;
  for (const [res, amount] of Object.entries(cost)) {
    const r = res as ResourceType;
    if (!amount || !purse.resources[r]) continue;
    const cur = getBuf(buffers, 'base', r);
    buffers = setBuf(buffers, 'base', r, cur.add(D(amount)).min(purse.resources[r].max).max(cur));
  }
  return {
    buffers,
    resources: syncResourcesFromBase(purse.resources, buffers),
    credits: purse.credits.add(credits),
  };
};

/** Касса обратно в состояние. */
export const pursePatch = (state: GameState, purse: Purse): Pick<GameState, 'resources' | 'grid' | 'currency'> => ({
  resources: purse.resources,
  grid: { ...state.grid, buffers: purse.buffers },
  currency: { ...state.currency, credits: purse.credits },
});

/** Цена, умноженная на долю: ремонт — часть цены постройки, разбор — тоже. */
export const scalePrice = (price: Price, share: number): Price =>
  Object.fromEntries(Object.entries(price).map(([res, amount]) => [res, D(amount).mul(share)])) as Price;

/** Цена улучшения с уровня `level` на следующий. */
export const upgradePrice = (building: Building, level: number): Price => {
  const price: Price = { ...building.baseCost };
  if (building.creditCost) price.credits = building.creditCost;
  return scalePrice(price, Math.pow(UPGRADE_COST_GROWTH.get(), level));
};

/**
 * Возврат за понижение с уровня `level`: доля цены последнего улучшения, но ₡ — не больше, чем записано
 * уплаченным за улучшения этой клетки (bigplan 71, А1). Инспектор показывает это же число.
 */
export const downgradeRefund = (
  building: Building,
  level: number,
  rate: number,
  paidCredits: string | undefined,
): { refund: Price; paidLeft: Decimal } => {
  const { credits: price = D_ZERO, ...cost } = upgradePrice(building, level - 1);
  const paid = D(paidCredits ?? 0);
  const covered = price.min(paid);
  const refund = scalePrice(cost, rate);
  if (covered.gt(0)) refund.credits = covered.mul(rate);
  return { refund, paidLeft: paid.sub(covered) };
};

/** Завершённое улучшение дописывает уплаченные за него ₡ к записи клетки. */
export const withUpgradePaid = (
  paid: Record<string, string> | undefined,
  key: string,
  job: Pick<TileJob, 'paidCredits'>,
): Record<string, string> | undefined =>
  job.paidCredits ? withPaidCredits(paid, key, D(paid?.[key] ?? 0).add(D(job.paidCredits))) : paid;

/** Записи «сколько ₡ заплачено за клетку» с новой постройкой: бесплатная стирает чужую запись. */
export const withPaidCredits = (
  paid: Record<string, string> | undefined,
  key: string,
  credits: Decimal,
): Record<string, string> => {
  const next = { ...(paid ?? {}) };
  if (credits.gt(0)) next[key] = credits.toString();
  else delete next[key];
  return next;
};

/** Уплаченное за работу — в виде, в котором оно лежит в сейве. */
export const paidOf = (price: Price): Pick<TileJob, 'paidCost' | 'paidCredits'> => {
  const { credits, cost } = splitPrice(price);
  return {
    paidCost: Object.fromEntries(Object.entries(cost).map(([res, amount]) => [res, D(amount!).toString()])),
    ...(credits.gt(0) ? { paidCredits: credits.toString() } : {}),
  };
};

/**
 * Клетки освобождены: накопленное в них уезжает на склад базы, а запись клетки исчезает.
 *
 * Раньше содержимое оставалось под снесённым зданием и доставалось следующему, что встанет на
 * это место (п. 67). Только для базы: у клеток платформы своих буферов нет.
 */
export const releaseTileBuffers = (purse: Purse, keys: readonly string[]): Purse => {
  let next = purse;
  for (const key of keys) {
    const row = next.buffers[key];
    if (!row || key === 'base') continue;
    next = refundToBase(next, Object.fromEntries(Object.entries(row).map(([r, v]) => [r, D(v ?? 0)])) as Price);
    const { [key]: _gone, ...rest } = next.buffers;
    next = { ...next, buffers: rest };
  }
  return next;
};
