/**
 * ВОЛЬНЫЙ ТОРГОВЕЦ (Scens/15-Новый-сценарий.md, §4).
 *
 * Раздела не существует, пока сцена знакомства не сыграна: меню и полоса фильтруют его по `npcTrader.met`. Это то же
 * правило, что и с главами — запертое не показывается серым, оно отсутствует.
 *
 * ПОЧЕМУ ЭТО НЕ ДУБЛЬ РЫНКА
 * «Игроки» зависят от чужой ликвидности. Торговец мгновенен и всегда на месте, но берёт наценку: если бы он был ещё
 * и дешевле, рынок не понадобился бы никогда. Рынок открыт — рядом с каждой ценой торговца стоит рыночная: «Торговля»
 * тоже продаёт сразу и почти вдвое дороже, а узнать об этом было негде (bigplan 77).
 */

import { contractMarketOf, useGameStore } from '../../features/gameStore';
import { useOpenSpotGoods } from '../../hooks/useSpotGoods';
import { formatNumber, D } from '../../core/math/format';
import { resourceLabel } from '../../core/i18n/label';
import type { ResourceType } from '../../core/gameTypes';
import { TRADER_BUYS, TRADER_NAME, quoteTraderSale, traderBuyPrice } from '../../core/constants/npcTrader';
import { buyUnitPrice, marketQuote, sellUnitPrice } from '../../core/systems/marketPrice';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { pieces } from '../../core/systems/spotDeal';
import { isTradeable } from '../../core/systems/spotMarket';
import { traderDealRefusal, traderSaleRefusal } from '../../core/systems/traderDeal';
import { traderRefreshLine } from '../../core/systems/traderRefresh';
import { useNowTicker } from '../../hooks/useNowTicker';
import { ActionButton } from '../ui';
import { PlaceLink } from './PlaceLink';

export function TraderPanel() {
  const trader = useGameStore((s) => s.npcTrader);
  const accept = useGameStore((s) => s.acceptTraderDeal);
  const sell = useGameStore((s) => s.sellToTrader);
  // Склад меняется каждый шаг: читаем его раз в секунду, вместе с часами, а не подпиской.
  const now = useNowTicker(1000);
  const openToBuy = useOpenSpotGoods();
  const state = useGameStore.getState();
  const { grid, resources } = state;
  const stockOf = (resource: ResourceType) => D(grid.buffers.base?.[resource] ?? 0);

  if (!trader.met) return null;

  const refresh = traderRefreshLine(trader, now);
  const shop = canOpenSection(state, 'market') ? contractMarketOf(state) : null;
  const quoteOf = (r: ResourceType) => (shop && isTradeable(r) && shop.prices[r] ? marketQuote(shop.prices[r], shop.eventMultiplier) : null);
  /** Почём то же на «Рынке»; null — рынок закрыт или этим не торгует. */
  const sellPriceOf = (r: ResourceType) => {
    const quote = quoteOf(r);
    return shop && quote && sellUnitPrice(quote, shop.terms);
  };
  const buyPriceOf = (r: ResourceType) => {
    const quote = quoteOf(r);
    return shop && quote && isTradeable(r) && openToBuy.has(r) ? buyUnitPrice(quote, shop.terms, r) : null;
  };

  return (
    <div className="space-y-3 p-3">
      <p className="text-xs text-content-muted">
        <span className="font-semibold text-content-primary">{TRADER_NAME}:</span>{' '}
        {trader.firstDealDone
          ? '«Меняю то, чего под ногами не бывает, на то, чего у вас в избытке. Сталь, стекло и пластик беру и за кредиты».'
          : '«У меня встал добывающий модуль, а контракт горит. Меняюсь один к одному, не торгуясь».'}
      </p>
      {refresh && <p className="text-xs text-content-secondary">{refresh}</p>}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-content-primary">Обмен</h3>
        {trader.deals.length === 0 && <p className="text-xs text-content-muted">Предложений сейчас нет — торговец ушёл за грузом.</p>}
        {trader.deals.map((deal) => {
          const stock = stockOf(deal.wants);
          const room = (resources[deal.gives]?.max ?? D(0)).sub(stockOf(deal.gives));
          const sold = sellPriceOf(deal.wants);
          const bought = buyPriceOf(deal.gives);
          return (
            <div key={deal.id} className={`space-y-1.5 rounded-md border p-2 ${deal.tutorial ? 'border-warning' : 'border-edge'}`}>
              <div className="grid grid-cols-2 gap-2 text-xs text-content-muted">
                <div className="min-w-0">
                  <div>Получите</div>
                  <div className="text-sm font-semibold text-accent">
                    {resourceLabel(deal.gives)}, {pieces(D(deal.givesAmount))}
                  </div>
                </div>
                <div className="min-w-0">
                  <div>Отдадите</div>
                  <div className="text-sm font-semibold text-content-primary">
                    {resourceLabel(deal.wants)}, {pieces(D(deal.wantsAmount))}
                  </div>
                  <div>у вас {pieces(stock)}</div>
                </div>
              </div>
              {(sold || bought) && (
                <p className="text-xs text-content-muted">
                  На «Рынке»{sold && ` отдаваемое продаётся за ${formatNumber(sold.mul(deal.wantsAmount))} ₡`}
                  {sold && bought && ','}
                  {bought && ` получаемое стоит ${formatNumber(bought.mul(deal.givesAmount))} ₡`}.
                </p>
              )}
              {deal.tutorial && <p className="text-xs text-warning">Один к одному — срочная нужда.</p>}
              <ActionButton block tone="primary" reason={traderDealRefusal(deal, { stock, room })} onClick={() => accept(deal.id)}>
                Обменять
              </ActionButton>
            </div>
          );
        })}
      </section>

      {/*
        Сбыт за кредиты (Scens/17, §4.2): рынок первой главы. Спрос ограничен окном
        обновления предложений — это сбыт, а не бесконечный кран кредитов.
      */}
      {!trader.firstDealDone && (
        // Уведомление обещало кредиты, а в разделе о них не было ни слова (bigplan 77).
        <section className="rounded-md border border-edge p-2 text-xs text-content-muted">
          <h3 className="text-sm font-semibold">Купит за кредиты — после первого обмена</h3>
          {TRADER_BUYS.map((resource) => `${resourceLabel(resource)} по ${formatNumber(D(traderBuyPrice(resource)))} ₡`).join(' · ')}
        </section>
      )}
      {trader.firstDealDone && (
        <section>
          <h3 className="mb-1 text-sm font-semibold text-content-primary">Купит за кредиты</h3>
          {TRADER_BUYS.map((resource) => {
            const stock = stockOf(resource);
            const left = trader.demand?.[resource] ?? 0;
            const quote = quoteTraderSale(resource, stock.toNumber(), left);
            const shopPrice = sellPriceOf(resource);
            return (
              <div key={resource} className="flex items-center gap-2 border-b border-edge py-1.5 last:border-0">
                <div className="min-w-0 flex-1 text-xs text-content-muted">
                  <div className="text-content-primary">
                    {resourceLabel(resource)} по {formatNumber(D(traderBuyPrice(resource)))} ₡
                  </div>
                  <div>
                    возьмёт ещё {pieces(D(left))} · у вас {pieces(stock)}
                  </div>
                  {shopPrice && isTradeable(resource) && (
                    <PlaceLink target={{ to: 'market', tab: 'spot', good: resource }}>на «Рынке» — {formatNumber(shopPrice)} ₡</PlaceLink>
                  )}
                </div>
                <ActionButton className="shrink-0" reason={traderSaleRefusal(quote.amount, left)} onClick={() => sell(resource)}>
                  {quote.amount > 0 ? `Продать ${pieces(D(quote.amount))} за ${formatNumber(D(quote.credits))} ₡` : 'Продать'}
                </ActionButton>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
