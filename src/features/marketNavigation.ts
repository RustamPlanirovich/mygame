/**
 * ПЕРЕХОД «ОТКУДА УГОДНО» К ТОРГОВЛЕ С ИГРОКАМИ (bigplan.md, пункт 17)
 *
 * Она на два уровня вглубь: раздел «Рынок» -> вкладка «Игроки» -> вкладка «Торговать». Клик по плашке «кто-то
 * покупает ваш материал» должен приводить игрока сразу туда, иначе предложение бесполезно: пока он ищет нужную
 * вкладку, заявку разберут.
 *
 * Функция лежит отдельным модулем, потому что связывает ДВА стора (uiStore — оболочка
 * интерфейса, marketStore — данные биржи). Класть её в любой из них значило бы завести
 * между ними импорт ради одной кнопки.
 */

import { useUiStore } from './uiStore';
import { useMarketStore } from './marketStore';
import type { TradeResourceType } from '../core/gameTypes.market';
import { tradeResourceLabel } from '../core/i18n/label';
import { formatNumber } from '../core/math/format';
import { useMarketAlertStore, type MarketOfferAlert } from './marketAlertStore';
import { formatAmount } from './marketEscrow';

export interface MarketFocus {
  /** Ресурс, на который навести книгу ордеров и форму. */
  resource?: TradeResourceType;
  /** Цена покупателя: подставляем в форму, чтобы продажа сматчилась сразу. */
  price?: string;
  /** Что игрок собирается сделать. По умолчанию — продать (плашка про это и есть). */
  side?: 'buy' | 'sell';
  /**
   * Вкладка внутри биржи, по умолчанию — книга заявок. Гильдии здесь нет: у неё свой раздел (openGuild).
   */
  tab?: ReturnType<typeof useMarketStore.getState>['activeTab'];
}

/**
 * Открыть «Рынок» → «Игроки», при необходимости — сразу на нужном ресурсе.
 *
 * Форму заполняем осознанно, а не «на всякий случай»: игрок пришёл сюда по конкретному
 * предложению, и заново выбирать тот же ресурс и переписывать ту же цену — лишняя работа.
 */
export function openGlobalMarket(focus: MarketFocus = {}): void {
  const ui = useUiStore.getState();
  // Одним действием: сменённая заранее вкладка попала бы в дорогу назад вместо прежней (bigplan 77).
  ui.openMarket('global');

  const market = useMarketStore.getState();
  market.setActiveTab(focus.tab ?? 'orders');

  if (!focus.resource) return;

  market.setOrderFormType(focus.side ?? 'sell');
  market.setOrderFormResource(focus.resource);
  if (focus.price) market.setOrderFormPrice(focus.price);
  // Ставим последним: сеттер сам дёргает загрузку книги ордеров по этому ресурсу.
  market.setSelectedResource(focus.resource);
}

/** Предложение одной строкой — для общей очереди сообщений. */
export const offerText = (offer: MarketOfferAlert): string =>
  `${offer.playerName} покупает ${tradeResourceLabel(offer.resource)} — ${formatAmount(offer.quantity)} по ${formatAmount(offer.pricePerUnit)} ₡. У вас ${formatNumber(offer.stock)}.`;

/** Открыть биржу на этой заявке и убрать предложение. */
export function openOffer(offer: MarketOfferAlert): void {
  openGlobalMarket({ resource: offer.resource, price: offer.pricePerUnit, side: 'sell' });
  useMarketAlertStore.getState().dismiss(offer.id);
}
