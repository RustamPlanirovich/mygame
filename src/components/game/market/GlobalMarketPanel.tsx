/**
 * «Рынок» → «Игроки»: общая биржа (bigplan 73).
 *
 * Вкладок было шесть в два ряда, и «где мои ордера», «сколько это стоит» и «чем торгуют» жили на трёх из них.
 * Теперь заявку выставляют, видят и отменяют на одном экране, а прошлое — сделки, цены, закрытые заявки — в «Истории».
 */

import { useEffect } from 'react';
import { useMarketStore } from '../../../features/marketStore';
import { Alert, Segmented } from '../../ui';
import type { TabItem } from '../../ui';
import type { PlayersTabId } from '../../../core/gameTypes.market';
import { PlaceLink } from '../PlaceLink';
import { OrderBook } from './OrderBook';
import { OrderForm } from './OrderForm';
import { MyActiveOrders, MyClosedOrders } from './MyOrders';
import { TradeHistory } from './TradeHistory';
import { PriceList } from './PriceList';
import { VaultPanel } from './VaultPanel';
import { DirectOffers } from './DirectOffers';
import { TradedGoods } from './TradedGoods';

export function GlobalMarketPanel() {
  const activeTab = useMarketStore((s) => s.activeTab);
  const setActiveTab = useMarketStore((s) => s.setActiveTab);
  const setOrderFormResource = useMarketStore((s) => s.setOrderFormResource);
  const setSelectedResource = useMarketStore((s) => s.setSelectedResource);
  const isLoading = useMarketStore((s) => s.isLoading);
  const error = useMarketStore((s) => s.error);
  const clearError = useMarketStore((s) => s.clearError);
  const fetchPrices = useMarketStore((s) => s.fetchPrices);
  const fetchMyGuild = useMarketStore((s) => s.fetchMyGuild);
  const fetchVault = useMarketStore((s) => s.fetchVault);
  const fetchOffers = useMarketStore((s) => s.fetchOffers);
  const fetchMyFeePercent = useMarketStore((s) => s.fetchMyFeePercent);

  const pendingWithdrawals = useMarketStore((s) => s.pendingWithdrawals.length);
  const openIncoming = useMarketStore((s) => s.offersIncoming.filter((o) => o.status === 'open').length);

  useEffect(() => {
    fetchPrices();
    fetchMyGuild();
    // Сейф и ставка комиссии нужны формам сразу: без них нельзя посчитать,
    // хватает ли покрытия, и кнопка «Купить» вводила бы в заблуждение.
    fetchVault();
    fetchMyFeePercent();
    // Ради числа на вкладке: предложение ждало бы, пока её не откроют.
    fetchOffers();
  }, [fetchPrices, fetchMyGuild, fetchVault, fetchMyFeePercent, fetchOffers]);

  const tabs: TabItem<PlayersTabId>[] = [
    { id: 'orders', label: 'Торговать' },
    { id: 'vault', label: 'Сейф', badge: pendingWithdrawals || undefined },
    { id: 'offers', label: 'Одному игроку', badge: openIncoming || undefined },
    { id: 'history', label: 'История' },
  ];

  return (
    <div className="relative space-y-3">
      {isLoading && <div className="absolute inset-x-0 -top-1 h-0.5 animate-pulse bg-accent" />}
      {/* Рамка, а не черта: черта под словом — у вкладок самого «Рынка», они старше (bigplan 77). */}
      <Segmented label="Что открыть на бирже" className="flex w-full" items={tabs} value={activeTab} onChange={setActiveTab} />

      {error && (
        <Alert tone="danger" onDismiss={clearError}>
          {error}
        </Alert>
      )}

      {activeTab === 'orders' && (
        <>
          <p className="text-xs text-content-muted">
            Сделки с другими игроками через сейф биржи.{' '}
            <PlaceLink target={{ to: 'market', tab: 'spot' }}>«Торговля»</PlaceLink> покупает и продаёт сразу, здесь ждут второго игрока, зато
            цену назначаете вы.
          </p>
          <TradedGoods
            onPick={(good) => {
              setOrderFormResource(good);
              setSelectedResource(good);
            }}
          />
          <OrderForm />
          <OrderBook />
          <MyActiveOrders />
        </>
      )}
      {activeTab === 'vault' && <VaultPanel />}
      {activeTab === 'offers' && <DirectOffers />}
      {activeTab === 'history' && (
        <>
          <TradeHistory />
          <PriceList />
          <MyClosedOrders />
        </>
      )}
    </div>
  );
}
