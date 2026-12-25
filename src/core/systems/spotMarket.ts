/**
 * ЧЕМ ТОРГУЕТ РЫНОК БАЗЫ (bigplan 73).
 *
 * «Торговля» знал четыре ресурса, а игра посылала на него за пластиком, двигателями и оружием и советовала
 * продать там бензин. Цены при этом есть у всех торгуемых товаров, и Брокер с автопродажей давно продавали
 * их по той же цене — не хватало только кнопки.
 *
 * ПРОДАТЬ можно всё торгуемое: единица товара продаётся один раз и по той же цене, что у Брокера, так что
 * новых денег ручная продажа не создаёт.
 *
 * КУПИТЬ — только то, чьё производство уже открыто: здание есть в «Строительстве» без замка. Иначе рынок
 * продавал бы детали из глав, до которых игрок не дошёл, и чертежи с технологиями теряли бы смысл. Свободная
 * жила для этого не нужна: на планете без титана рынок и есть способ его взять. Руда, лёд, углерод и сталь
 * продаются всегда — ими рынок торговал и до этого правила, и после перезапуска они нужны раньше технологий.
 */

import type Decimal from 'break_eternity.js';
import type { Building, ResourceType, TradeResourceType } from '../gameTypes';
import { BASIC_GOODS, MARKET_RESOURCES, TRADEABLE_RESOURCES } from '../constants/market';
import { buildingKey, isBuildingOpen, type BuildingGate, type BuildingKey } from './buildingAccess';

export const isTradeable = (resource: ResourceType): resource is TradeResourceType =>
  TRADEABLE_RESOURCES.includes(resource);

const makersOf = (resource: ResourceType, buildings: readonly Building[]): Building[] =>
  buildings.filter((b) => b.production?.[resource]?.gt(0));

/** Продаёт ли рынок базы этот ресурс игроку. */
export function isSpotBuyOpen(resource: ResourceType, buildings: readonly Building[], gate: BuildingGate): boolean {
  if (!isTradeable(resource)) return false;
  if (BASIC_GOODS.includes(resource)) return true;
  return makersOf(resource, buildings).some((b) => isBuildingOpen(b, gate));
}

/**
 * Всё, что рынок продаёт игроку сейчас, в порядке каталога. Для списков: спрашивать про каждый товар отдельно
 * значило бы пройти каталог зданий полсотни раз.
 */
export function openSpotGoods(buildings: readonly Building[], gate: BuildingGate): TradeResourceType[] {
  const open = new Set<string>(BASIC_GOODS);
  for (const b of buildings) {
    const outputs = Object.keys(b.production ?? {}).filter((r) => b.production?.[r as ResourceType]?.gt(0));
    if (outputs.every((r) => open.has(r)) || !isBuildingOpen(b, gate)) continue;
    for (const r of outputs) open.add(r);
  }
  return MARKET_RESOURCES.filter((r) => open.has(r));
}

export interface SpotBuyLock {
  text: string;
  /** Чем открывается: по нему форма решает, куда вести ссылку. null — ждать следующей главы. */
  kind: BuildingKey['kind'] | null;
  technologyId?: string;
}

/** Почему рынок не продаёт ресурс; null — продаёт. */
export function spotBuyLock(
  resource: TradeResourceType,
  buildings: readonly Building[],
  gate: BuildingGate,
): SpotBuyLock | null {
  if (isSpotBuyOpen(resource, buildings, gate)) return null;
  const key = makersOf(resource, buildings)
    .map((b) => buildingKey(b, gate))
    .filter((k): k is BuildingKey => k !== null)
    .sort((a, b) => a.rank - b.rank)[0];
  if (!key) return { text: 'Рынок продаст его, когда вы откроете здание, которое его выпускает.', kind: null };
  return key.kind === 'technology'
    ? { text: `Рынок продаст его, когда вы изучите технологию «${key.name}».`, kind: 'technology', technologyId: key.technologyId }
    : { text: `Рынок продаст его, когда вы купите чертёж «${key.name}».`, kind: 'blueprint' };
}

export interface SpotGoods {
  /** Лежит на складе: можно продать. */
  held: TradeResourceType[];
  /** На складе нет, но рынок продаёт. */
  buyable: TradeResourceType[];
}

/** Списки товаров «Торговли» и ордеров — в порядке каталога, чтобы кнопки не прыгали от каждой сделки. */
export function spotGoods(
  amountOf: (resource: TradeResourceType) => Decimal,
  openToBuy: ReadonlySet<TradeResourceType>,
): SpotGoods {
  const held: TradeResourceType[] = [];
  const buyable: TradeResourceType[] = [];
  for (const r of MARKET_RESOURCES) {
    // Крошки меньше показываемых сотых — не товар: кнопка с подписью «0.00» продавать нечего.
    if (amountOf(r).gte(0.01)) held.push(r);
    else if (openToBuy.has(r)) buyable.push(r);
  }
  return { held, buyable };
}

/** Склад забит этим товаром: дальше он только пропадает, и продать его — первое дело. */
export const isStockFull = (amount: Decimal, cap: Decimal): boolean => cap.gt(0) && amount.gte(cap.mul(0.995));

/**
 * Товары одной строкой: полные первыми, выбранный — всегда на виду, остальное под «ещё N». Полсотни кнопок
 * отодвигали сделку за край экрана (bigplan 73).
 */
export function spotChips(
  held: readonly TradeResourceType[],
  options: { isFull: (resource: TradeResourceType) => boolean; selected: TradeResourceType; limit: number },
): TradeResourceType[] {
  const full = held.filter(options.isFull);
  const shown = [...full, ...held.filter((r) => !full.includes(r))].slice(0, options.limit);
  return shown.includes(options.selected) ? shown : [options.selected, ...shown.slice(0, options.limit - 1)];
}
