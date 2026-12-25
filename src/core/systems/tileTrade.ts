/**
 * ТОРГОВЛЯ ЗДАНИЯ ЗА ЭНЕРГИЮ — что показать в «Настройках» инспектора (bigplan 73).
 *
 * У каждого здания стоял один список: руда, лёд, углерод и сталь. Плавильне предлагали докупать лёд, а
 * плавильне титана — ни титана, ни хрома; и нигде не говорилось, что платят здесь энергией. Теперь строки
 * берутся из паспорта: вход можно докупать, выход — менять на энергию.
 */

import type Decimal from 'break_eternity.js';
import type { Building, GameState, ResourceType, TradeResourceType } from '../gameTypes';
import { exportEnergyPrice, importEnergyPrice } from './marketPrice';
import { isTradeable } from './spotMarket';

type TilePolicy = NonNullable<GameState['grid']['marketPolicy']>[string];

export interface TileTradeRow {
  resource: TradeResourceType;
  side: 'import' | 'export';
  enabled: boolean;
  /** Сколько ⚡ за единицу: платит при докупке, получает при обмене. */
  energyPerUnit: Decimal;
  /** Рынок этот ресурс пока не продаёт: докупку включить нельзя. */
  locked: boolean;
}

export interface TileTrade {
  inputs: TileTradeRow[];
  outputs: TileTradeRow[];
  /**
   * Включено до bigplan 73, а к зданию не относится. Шаг игры такие переключатели исполняет — скажем, меняет
   * на энергию привезённое сырьё, — поэтому прятать их нельзя: выключить стало бы негде.
   */
  leftovers: TileTradeRow[];
}

const tradeableIn = (amounts: Building['consumption']): TradeResourceType[] =>
  (Object.entries(amounts ?? {}) as Array<[ResourceType, Decimal]>)
    .filter(([resource, amount]) => amount.gt(0) && isTradeable(resource))
    .map(([resource]) => resource as TradeResourceType);

/** Есть ли зданию чем торговать за энергию. Нет ни этого, ни режимов — и вкладки «Настройки» нет (bigplan 77). */
export const hasTileTrade = (building: Pick<Building, 'consumption' | 'production'>, policy: TilePolicy | undefined): boolean =>
  tradeableIn(building.consumption).length + tradeableIn(building.production).length > 0 ||
  Object.values(policy ?? {}).some((sides) => sides?.import || sides?.export);

export function tileTrade(
  building: Pick<Building, 'consumption' | 'production'>,
  policy: TilePolicy | undefined,
  market: {
    prices: Record<TradeResourceType, Decimal>;
    /** Множитель «Биржи: Маржа» (computeTradeMultiplier). */
    tradeMargin: number;
    openToBuy: ReadonlySet<TradeResourceType>;
  },
): TileTrade {
  const row = (resource: TradeResourceType, side: TileTradeRow['side']): TileTradeRow => {
    const enabled = Boolean(policy?.[resource]?.[side]);
    const price = market.prices[resource];
    return {
      resource,
      side,
      enabled,
      energyPerUnit:
        side === 'import'
          ? importEnergyPrice(price, market.tradeMargin, resource)
          : exportEnergyPrice(price, market.tradeMargin),
      locked: side === 'import' && !enabled && !market.openToBuy.has(resource),
    };
  };

  const inputs = tradeableIn(building.consumption);
  const outputs = tradeableIn(building.production);
  const leftovers = (Object.keys(policy ?? {}) as TradeResourceType[]).flatMap((resource) => [
    ...(policy?.[resource]?.import && !inputs.includes(resource) ? [row(resource, 'import')] : []),
    ...(policy?.[resource]?.export && !outputs.includes(resource) ? [row(resource, 'export')] : []),
  ]);
  return { inputs: inputs.map((r) => row(r, 'import')), outputs: outputs.map((r) => row(r, 'export')), leftovers };
}
