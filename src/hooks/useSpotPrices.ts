/** По какой цене «Торговля» прямо сейчас купит и продаст этот товар (bigplan 77): с ней сравнивают заявки игроков. */
import { useMemo } from 'react';
import type { TradeResourceType } from '../core/gameTypes';
import type { SpotPrices } from '../core/market/spotAdvice';
import { buyUnitPrice, marketQuote, sellUnitPrice, tradeTermsOf } from '../core/systems/marketPrice';
import { useGameStore } from '../features/gameStore';
import { useOpenSpotGoods } from './useSpotGoods';

export function useSpotPrices(good: TradeResourceType | null): SpotPrices | null {
  const openToBuy = useOpenSpotGoods();
  const price = useGameStore((s) => (good ? s.market.prices[good] : null));
  const event = useGameStore((s) => s.market.event?.multiplier);
  const policies = useGameStore((s) => s.politics.activePolicies);
  const levels = useGameStore((s) => s.research.levels);
  return useMemo(() => {
    if (!good || !price) return null;
    const quote = marketQuote(price, event);
    const terms = tradeTermsOf(policies, levels);
    return { buy: openToBuy.has(good) ? buyUnitPrice(quote, terms, good) : null, sell: sellUnitPrice(quote, terms) };
  }, [good, price, event, policies, levels, openToBuy]);
}
