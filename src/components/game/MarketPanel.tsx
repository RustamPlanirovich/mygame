/**
 * «Рынок»: четыре вкладки и строка о ценах над теми двумя, где торгуют с рынком базы (bigplan 73).
 *
 * Активная вкладка живёт в uiStore, а не в useState: сюда должен уметь переводить и внешний код — плашка «кто-то
 * покупает ваш материал» (features/marketNavigation.ts), цели и советы.
 */
import { useEffect, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { contractsReady } from '../../core/systems/menuBadges';
import { MARKET_TAB_LABEL } from '../../core/constants/sectionLabels';
import { useUiStore, type MarketTabId } from '../../features/uiStore';
import { Tabs } from '../ui';
import { ContractsPanel } from './ContractsPanel';
import { TradingPanel } from './TradingPanel';
import { GlobalMarketPanel } from './market/GlobalMarketPanel';
import { SpotPanel } from './market/SpotPanel';

/** Событие рынка и через сколько сменятся цены. Отдельно: секунды не должны перерисовывать вкладку. */
function PriceClock() {
  const event = useGameStore((s) => s.market.event);
  const nextUpdateAt = useGameStore((s) => s.market.nextUpdateAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const multiplier = event?.multiplier ?? 1;
  return (
    <p className="text-xs text-content-muted">
      <span className="font-semibold text-content-secondary">{event?.name ?? 'Обычный рынок'}</span>
      {multiplier !== 1 && (
        // Два знака: «×0,97» и «×0,95» с одним выглядели бы как «×1,0» (bigplan 72).
        <span className={`ml-1 font-mono ${multiplier > 1 ? 'text-accent' : 'text-danger'}`}>×{multiplier.toFixed(2)}</span>
      )}
      {' · '}новые цены через {Math.max(0, Math.ceil((nextUpdateAt - now) / 1000))} с
    </p>
  );
}

export function MarketPanel() {
  const tab = useUiStore((s) => s.marketTab);
  const setTab = useUiStore((s) => s.setMarketTab);
  const contracts = useGameStore(contractsReady);
  const orders = useGameStore((s) => s.market.orders?.length ?? 0);

  const items: { id: MarketTabId; label: string; badge?: number }[] = [
    { id: 'spot', label: MARKET_TAB_LABEL.spot },
    { id: 'contracts', label: MARKET_TAB_LABEL.contracts, badge: contracts || undefined },
    { id: 'trading', label: MARKET_TAB_LABEL.trading, badge: orders || undefined },
    { id: 'global', label: MARKET_TAB_LABEL.global },
  ];

  return (
    <div className="space-y-3 p-3">
      <Tabs items={items} value={tab} onChange={setTab} />
      {/* К заявкам игроков и к контрактам событие не относится: там ждали, что чужая цена сменится через 29 секунд (bigplan 77). */}
      {(tab === 'spot' || tab === 'trading') && <PriceClock />}
      {tab === 'spot' && <SpotPanel />}
      {tab === 'contracts' && <ContractsPanel />}
      {tab === 'trading' && <TradingPanel />}
      {tab === 'global' && <GlobalMarketPanel />}
    </div>
  );
}
