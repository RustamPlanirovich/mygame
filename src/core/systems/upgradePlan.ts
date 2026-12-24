/**
 * УЛУЧШЕНИЕ КЛЕТКИ: до какого уровня хватит склада, сколько это стоит и сколько ждать.
 *
 * Один расчёт на стор и на кнопку «МАКС» в инспекторе (bigplan 71, Б7): кнопка тратила весь склад на
 * одну работу и ни слова не говорила, какую. Теперь игрок видит то же, что спишет стор.
 */
import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { Building, GameState, ResourceType } from '../gameTypes';
import { upgradeDurationSeconds } from './construction';
import type { Price } from './baseStock';
import { upgradePrice } from './baseStock';
import { isTileRuined, requiredDepositForBuilding } from './deposits';
import { productionValuePerSec } from './runPeak';
import { isUpgradeUseful } from './upgradeUse';

export const MAX_BUILDING_LEVEL = 500;
/** Потолок времени «МАКС»: на 400 уровней работа встала бы на часы. */
export const MAX_TOTAL_UPGRADE_SECONDS = 300;

export interface UpgradePlan {
  /** Уровень, до которого дойдёт работа. */
  level: number;
  /** Цена всех уровней вместе. */
  price: Price;
  seconds: number;
}

/**
 * Не больше `maxSteps` уровней и пока хватает запаса; null — не хватает и на один.
 * `held` — запас базы, `credits` — ₡ в кассе.
 */
export function planUpgrade(
  building: Building,
  from: number,
  held: (resource: ResourceType) => Decimal,
  credits: Decimal,
  maxSteps: number,
): UpgradePlan | null {
  let price: Price = {};
  let level = from;
  let seconds = 0;
  while (level < MAX_BUILDING_LEVEL && level - from < maxSteps) {
    const next: Price = { ...price };
    for (const [res, amount] of Object.entries(upgradePrice(building, level)) as Array<[keyof Price, Decimal]>) {
      next[res] = (next[res] ?? D(0)).add(amount);
    }
    const affordable = (Object.entries(next) as Array<[keyof Price, Decimal]>).every(([res, amount]) =>
      amount.lte(res === 'credits' ? credits : held(res)),
    );
    if (!affordable) break;
    price = next;
    // Время каждого уровня складывается: «МАКС» — длинная работа, а не мгновенный прыжок.
    seconds += upgradeDurationSeconds(building, level);
    level++;
  }
  if (level === from) return null;
  return { level, price, seconds: maxSteps === 1 ? seconds : Math.min(seconds, MAX_TOTAL_UPGRADE_SECONDS) };
}

const PLENTY = D(Infinity);

/** Во что обойдутся ровно `steps` уровней и сколько ждать — хватает на них или нет. null — уровень предельный. */
export const quoteUpgrade = (building: Building, from: number, steps: number): UpgradePlan | null =>
  planUpgrade(building, from, () => PLENTY, PLENTY, steps);

/**
 * Клетка, которую дешевле всего довести до уровня `level`: куда ведёт цель «улучшите любое здание до
 * третьего уровня» (bigplan 73). Сначала те, на чей ближайший уровень хватает запаса, — иначе ссылка
 * приводила бы к недоступной кнопке рядом с доступной. null — улучшать нечего.
 */
export function cheapestUpgradeTile(
  state: Pick<GameState, 'grid' | 'buildings' | 'resources' | 'currency'>,
  level: number,
): string | null {
  const byId = new Map(state.buildings.map((b) => [b.id, b]));
  const held = (res: ResourceType) => state.resources[res]?.amount ?? D(0);
  // Клеток тысячи, а видов здания и уровней — десятки: цену считаем один раз на вид и уровень.
  const known = new Map<string, { value: Decimal; payable: boolean }>();
  let best: { key: string; value: Decimal; payable: boolean } | null = null;
  for (const [key, id] of Object.entries(state.grid.tiles)) {
    const building = byId.get(id);
    const from = state.grid.tileLevels?.[key] ?? 1;
    if (!building || from >= level || state.grid.tileJobs?.[key]) continue;
    const name = `${id}:${from}`;
    let price = known.get(name);
    if (!price) {
      let value = D(0);
      for (let step = from; step < level; step++) {
        const next = upgradePrice(building, step);
        value = value.add(next.credits ?? 0).add(productionValuePerSec(next, 1));
      }
      price = { value, payable: planUpgrade(building, from, held, state.currency.credits, 1) !== null };
      known.set(name, price);
    }
    const better =
      !best || (price.payable !== best.payable ? price.payable : price.value.lt(best.value));
    if (better) best = { key, ...price };
  }
  return best?.key ?? null;
}

/** Почему здание не попало в общее улучшение. */
export type BulkSkip = 'busy' | 'ruined' | 'useless' | 'max';

export interface BulkUpgradePlan {
  /** Кого улучшаем, от дешёвых к дорогим. */
  items: Array<{ key: string; from: number; plan: UpgradePlan }>;
  /** Цена всех работ вместе. */
  price: Price;
  /** Когда закончится последняя: работы идут одновременно. */
  seconds: number;
  /** Сколько зданий можно улучшить вообще — без оглядки на деньги. */
  eligible: number;
  /** Во что обошлись бы все они. */
  fullPrice: Price;
  skipped: Record<BulkSkip, number>;
}

const addPrice = (a: Price, b: Price): Price => {
  const sum: Price = { ...a };
  for (const [res, amount] of Object.entries(b) as Array<[keyof Price, Decimal]>) sum[res] = (sum[res] ?? D(0)).add(amount);
  return sum;
};


/**
 * Улучшить сразу несколько зданий на `steps` уровней (bigplan 73): поштучно это двадцать нажатий на десять
 * плавилен. Цена и срок каждого — те же, что у одиночного улучшения: расчёт один, `planUpgrade`.
 *
 * Не хватает на все — берём сначала дешёвые: так улучшится больше зданий. На здание либо все `steps`
 * уровней, либо ничего: «+5», давший кому-то три, пришлось бы потом разбирать по одному.
 */
export function planBulkUpgrade(
  grid: Pick<GameState['grid'], 'tiles' | 'tileLevels' | 'tileJobs' | 'depositReserves'>,
  buildings: readonly Building[],
  keys: Iterable<string>,
  held: (resource: ResourceType) => Decimal,
  credits: Decimal,
  steps: number,
): BulkUpgradePlan {
  const byId = new Map(buildings.map((b) => [b.id, b]));
  const skipped: BulkUpgradePlan['skipped'] = { busy: 0, ruined: 0, useless: 0, max: 0 };
  // Выделены бывают сотни клеток, а видов и уровней среди них единицы: цену считаем раз на вид и уровень.
  const known = new Map<string, { plan: UpgradePlan; value: Decimal }>();
  const wanted: Array<{ key: string; from: number; plan: UpgradePlan; value: Decimal }> = [];

  for (const key of new Set(keys)) {
    const building = byId.get(grid.tiles[key]);
    if (!building) continue;
    const from = grid.tileLevels?.[key] || 1;
    if (grid.tileJobs?.[key]) skipped.busy++;
    else if (isTileRuined(requiredDepositForBuilding(building.id), grid.depositReserves, key)) skipped.ruined++;
    else if (!isUpgradeUseful(building)) skipped.useless++;
    else if (from >= MAX_BUILDING_LEVEL) skipped.max++;
    else {
      const name = `${building.id}:${from}`;
      let next = known.get(name);
      if (!next) {
        const plan = quoteUpgrade(building, from, steps)!;
        next = { plan, value: D(plan.price.credits ?? 0).add(productionValuePerSec(plan.price, 1)) };
        known.set(name, next);
      }
      wanted.push({ key, from, ...next });
    }
  }

  wanted.sort((a, b) => a.value.cmp(b.value));
  const items: BulkUpgradePlan['items'] = [];
  let price: Price = {};
  let fullPrice: Price = {};
  let seconds = 0;
  for (const { key, from, plan } of wanted) {
    fullPrice = addPrice(fullPrice, plan.price);
    const next = addPrice(price, plan.price);
    const fits = (Object.entries(next) as Array<[keyof Price, Decimal]>).every(([res, amount]) =>
      amount.lte(res === 'credits' ? credits : held(res)),
    );
    // Не «хватит»: у следующего здания может быть другое сырьё.
    if (!fits) continue;
    price = next;
    seconds = Math.max(seconds, plan.seconds);
    items.push({ key, from, plan });
  }
  return { items, price, seconds, eligible: wanted.length, fullPrice, skipped };
}
