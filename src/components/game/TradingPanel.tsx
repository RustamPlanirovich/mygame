import { useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { D, formatNumber } from '../../core/math/format';
import type { TradeResourceType } from '../../core/gameTypes';
import { TRADE_LABEL } from '../../core/constants/labels';
import { TrendingUp, TrendingDown, X, Clock } from 'lucide-react';
import { GameIcon } from '../ui/icons';
import { Alert } from '../ui';
import { checkStorageRoom, inputAmount, storageRoomNotice } from '../../core/systems/storageRoom';
import { buildingGateOf } from '../../core/systems/buildingAccess';
import { buyMultiplier, buyUnitPrice, marketQuote, tradeTermsOf } from '../../core/systems/marketPrice';
import { spotBuyLock } from '../../core/systems/spotMarket';
import { useOpenSpotGoods } from '../../hooks/useSpotGoods';
import { GoodsPicker } from './market/GoodsPicker';
import { buyOrderCollateral } from '../../core/systems/marketOrders';

export function TradingPanel() {
  const market = useGameStore((s) => s.market);
  const currency = useGameStore((s) => s.currency);
  const resources = useGameStore((s) => s.resources);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const researchLevels = useGameStore((s) => s.research.levels);
  const placeTradingOrder = useGameStore((s) => s.placeTradingOrder);
  const cancelTradingOrder = useGameStore((s) => s.cancelTradingOrder);

  const [selected, setSelected] = useState<TradeResourceType>('ore');
  const [orderType, setOrderType] = useState<'buy' | 'sell'>('buy');
  const [targetPrice, setTargetPrice] = useState<string>('');
  const [amount, setAmount] = useState<string>('10');

  const orders = market.orders ?? [];
  const currentPrice = market.prices[selected];
  const eventMult = market.event?.multiplier ?? 1.0;
  const effectivePrice = currentPrice.mul(D(eventMult));

  // Залог — по той же цене покупки, что спишет стор (marketPrice.ts).
  const terms = tradeTermsOf(activePolicies, researchLevels);

  const targetPriceDec = targetPrice ? D(targetPrice) : D(0);
  const amountDec = amount ? D(amount) : D(0);

  const collateral = orderType === 'buy' 
    ? buyOrderCollateral(targetPriceDec, amountDec, terms, selected)
    : amountDec;

  const openToBuy = useOpenSpotGoods();
  const buyLock =
    orderType === 'buy' && !openToBuy.has(selected)
      ? spotBuyLock(selected, useGameStore.getState().buildings, buildingGateOf(useGameStore.getState()))
      : null;

  const canPlace = buyLock ? false : orderType === 'buy'
    ? currency.credits.gte(collateral) && targetPriceDec.gt(0) && amountDec.gt(0)
    : resources[selected].amount.gte(collateral) && targetPriceDec.gt(0) && amountDec.gt(0);

  /*
   * Замечание про склад. Ордер купит, сколько поместится, а остаток подождёт места или вернёт
   * залог (bigplan 71, А4). Ордер не блокируем: цена может сойтись через минуты, и к тому времени склад успеют
   * достроить, — поэтому предупреждаем и отдельно оговариваем, что место считается «на сейчас».
   */
  const orderRoom = checkStorageRoom(amountDec, resources[selected].amount, resources[selected].max);
  // Пока игрок не назвал цену, ордера ещё нет: форма открывалась сразу с тревогой про склад (bigplan 71).
  const orderRoomNotice =
    orderType === 'buy' && !buyLock && targetPriceDec.gt(0) ? storageRoomNotice(orderRoom, TRADE_LABEL[selected], 'wait') : null;

  const getTimeLeft = (expiresAt: number) => {
    const ms = Math.max(0, expiresAt - Date.now());
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    return minutes > 0 ? `${minutes} мин` : `${seconds} с`;
  };

  const handlePlace = () => {
    if (!canPlace) return;
    placeTradingOrder(selected, orderType, targetPriceDec, amountDec);
    setTargetPrice('');
    setAmount('10');
  };

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-2 mb-3">
        <TrendingUp className="w-5 h-5 text-cyber-blue" />
        <h3 className="text-lg font-semibold text-cyber-blue">Биржа</h3>
      </div>

      {/* Resource Selection */}
      <div className="cyber-panel">
        <div className="text-xs text-cyber-text-dim mb-2"><GameIcon icon="📦" /> Ресурс</div>
        <GoodsPicker
          selected={selected}
          onSelect={setSelected}
          resources={resources}
          openToBuy={openToBuy}
          buyPriceOf={(r) => buyUnitPrice(marketQuote(market.prices[r], eventMult), terms, r)}
        />
        <div className="mt-2 text-xs text-cyber-text-dim">
          Текущая цена: <span className="text-cyber-text font-mono">{formatNumber(effectivePrice)} ₡</span>
        </div>
      </div>

      {/* Order Type */}
      <div className="cyber-panel">
        <div className="text-xs text-cyber-text-dim mb-2">Тип ордера</div>
        <div className="grid grid-cols-2 gap-2">
          <button
            className={`py-2 rounded-lg border text-sm font-semibold transition-all ${
              orderType === 'buy'
                ? 'bg-green-500/20 border-green-500 text-green-400'
                : 'border-cyber-gray/40 hover:border-green-500/60 text-cyber-text'
            }`}
            onClick={() => setOrderType('buy')}
          >
            <TrendingUp className="w-4 h-4 inline mr-1" />
            КУПИТЬ
          </button>
          <button
            className={`py-2 rounded-lg border text-sm font-semibold transition-all ${
              orderType === 'sell'
                ? 'bg-red-500/20 border-red-500 text-red-400'
                : 'border-cyber-gray/40 hover:border-red-500/60 text-cyber-text'
            }`}
            onClick={() => setOrderType('sell')}
          >
            <TrendingDown className="w-4 h-4 inline mr-1" />
            ПРОДАТЬ
          </button>
        </div>
      </div>

      {/* Target Price & Amount */}
      <div className="cyber-panel space-y-3">
        <div>
          <div className="text-xs text-cyber-text-dim mb-1">Целевая цена (₡)</div>
          <input
            type="number"
            value={targetPrice}
            onChange={(e) => setTargetPrice(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-cyber-dark/60 border border-cyber-gray/60 text-gray-200 text-center font-mono focus:border-cyber-blue focus:outline-none"
            placeholder={inputAmount(effectivePrice)}
          />
        </div>
        <div>
          <div className="text-xs text-cyber-text-dim mb-1">Количество</div>
          <input
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-cyber-dark/60 border border-cyber-gray/60 text-gray-200 text-center font-mono focus:border-cyber-blue focus:outline-none"
            placeholder="10"
          />
        </div>
        
        {targetPriceDec.gt(0) && amountDec.gt(0) && (
          <div className="text-xs text-cyber-text-dim">
            Залог: <span className={`font-mono ${canPlace ? 'text-green-400' : 'text-red-400'}`}>
              {formatNumber(collateral)} {orderType === 'buy' ? '₡' : TRADE_LABEL[selected]}
            </span>
            {orderType === 'buy' && ` — покупка в ${buyMultiplier(terms, selected).toFixed(2)} раза дороже цены`}
          </div>
        )}

        {orderType === 'buy' && (
          <div className="text-xs text-cyber-text-dim">
            Место на складе:{' '}
            <span className={`font-mono ${orderRoom.isFull ? 'text-red-400' : 'text-cyber-text'}`}>
              {formatNumber(orderRoom.room)}
            </span>
          </div>
        )}
      </div>

      {orderRoomNotice && (
        <Alert tone={orderRoom.isFull ? 'danger' : 'warning'} title={orderRoomNotice.title}>
          {orderRoomNotice.text} Место считается по складу на сейчас, а ордер исполнится позже —
          успеете расширить склад, всё поместится.
        </Alert>
      )}

      {buyLock && <div className="text-xs text-cyber-text">{buyLock.text}</div>}

      {/* Place Order Button */}
      <button
        onClick={handlePlace}
        disabled={!canPlace}
        className={`w-full py-3 rounded-lg font-semibold transition-all ${
          canPlace
            ? orderType === 'buy'
              ? 'bg-green-500 hover:bg-green-600 text-white shadow-elev-3 shadow-green-500/20'
              : 'bg-red-500 hover:bg-red-600 text-white shadow-elev-3 shadow-red-500/20'
            : 'bg-cyber-gray/20 text-cyber-gray-light cursor-not-allowed'
        }`}
      >
        РАЗМЕСТИТЬ ОРДЕР
      </button>

      {/* Active Orders */}
      <div className="cyber-panel">
        <div className="text-xs text-cyber-text-dim mb-2">
          Активные ордера ({orders.length})
        </div>
        {orders.length === 0 ? (
          <div className="text-xs text-center text-cyber-text-dim py-4">
            Нет активных ордеров
          </div>
        ) : (
          <div className="space-y-2">
            {orders.map((order) => (
              <div
                key={order.id}
                className={`cyber-panel border-l-2 ${
                  order.type === 'buy' ? 'border-green-500' : 'border-red-500'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      {order.type === 'buy' ? (
                        <TrendingUp className="w-3 h-3 text-green-400" />
                      ) : (
                        <TrendingDown className="w-3 h-3 text-red-400" />
                      )}
                      <span className="text-xs font-semibold text-white">
                        {TRADE_LABEL[order.resource]}
                      </span>
                      <span className="text-xs text-cyber-text-dim flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {getTimeLeft(order.expiresAt)}
                      </span>
                    </div>
                    <div className="text-xs text-cyber-text-dim space-y-0.5">
                      <div>Цель: {formatNumber(order.targetPrice)} ₡</div>
                      <div>Кол-во: {formatNumber(order.amount)}</div>
                      <div>
                        Залог: {formatNumber(order.collateral)}{' '}
                        {order.type === 'buy' ? '₡' : TRADE_LABEL[order.resource]}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => cancelTradingOrder(order.id)}
                    title="Залог вернётся"
                    className="flex shrink-0 items-center gap-1 rounded p-1 text-xs text-red-400 transition-colors hover:bg-red-500/20"
                  >
                    <X className="w-4 h-4" /> Отменить
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Info */}
      <div className="text-xs text-cyber-text-dim bg-cyber-dark/30 rounded-lg p-3">
        <div className="font-semibold text-cyber-text mb-1"><GameIcon icon="💡" /> Как работает биржа:</div>
        <ul className="space-y-1 list-disc list-inside">
          <li>Разместите ордер на покупку/продажу по целевой цене</li>
          <li>Ордер исполнится когда цена достигнет целевой</li>
          <li>Ресурсы/кредиты блокируются как залог</li>
          <li>Ордер истекает через 5 минут если не исполнен</li>
        </ul>
      </div>
    </div>
  );
}
