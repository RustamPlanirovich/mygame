/**
 * «НЕ ХВАТАЕТ — МОЖНО КУПИТЬ» (bigplan 77).
 *
 * Каталог, флот и платформы называли нехватку, а купить её вели в «Рынок» без товара и числа: искать там же сорок
 * строк и считать разницу в уме. Здесь — готовая покупка: что, сколько и во сколько обойдётся. Цена та же, что у
 * «Торговли» (marketPrice.ts).
 */
import type Decimal from 'break_eternity.js';
import type { GameState, ResourceType, TradeResourceType } from '../gameTypes';
import { isSectionOpen } from '../constants/chapters';
import { buildingGateOf } from './buildingAccess';
import { buyUnitPrice, marketQuote, tradeTermsOf } from './marketPrice';
import { isSpotBuyOpen, isTradeable } from './spotMarket';
import type { SupplyState } from './supplyAdvice';

export type MissingState = SupplyState & Pick<GameState, 'market' | 'politics' | 'currency' | 'resources'>;

export interface MissingOffer {
  good: TradeResourceType;
  /** Целыми: дробь осталась бы лежать на складе, а не хватало бы опять. */
  amount: Decimal;
  credits: Decimal;
  /** Кредитов хватает прямо сейчас. */
  affordable: boolean;
}

/** null — купить нельзя или незачем: рынок закрыт, товар не продают, столько не поместится на склад. */
export function missingOffer(resource: string, need: Decimal, have: Decimal, state: MissingState): MissingOffer | null {
  const lack = need.sub(have);
  // Цену пишут и в кредитах, и в очках: у них склада нет.
  const id = resource as ResourceType;
  if (lack.lte(0) || !isTradeable(id)) return null;
  // Нужно больше, чем вмещает склад: покупка не поможет, пока его не расширят.
  if (need.gt(state.resources[id].max)) return null;
  const gate = buildingGateOf(state);
  if (!isSectionOpen('market', gate.prestigeCount, gate.scenario) || !isSpotBuyOpen(id, state.buildings, gate)) return null;
  const quote = marketQuote(state.market.prices[id], state.market.event?.multiplier);
  const amount = lack.ceil();
  const credits = buyUnitPrice(quote, tradeTermsOf(state.politics.activePolicies, state.research.levels), id).mul(amount);
  return { good: id, amount, credits, affordable: state.currency.credits.gte(credits) };
}
