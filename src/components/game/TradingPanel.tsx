/**
 * «По своей цене» — ордера рынка базы: купить или продать, когда цена дойдёт до названной (bigplan 73).
 *
 * Вкладка звалась «Биржа», хотя с другими игроками здесь не торгуют: их биржа — соседняя, «Игроки». Размещённые
 * ордера стоят первыми: за ними сюда и возвращаются.
 *
 * Форма и список говорят ценами «Торговли» — теми, что спишутся и придут (bigplan 77). Сам ордер хранит котировку.
 */
import { useEffect, useMemo, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import type { TradeResourceType, TradingOrder } from '../../core/gameTypes';
import { TRADE_LABEL } from '../../core/constants/labels';
import { amountFromText } from '../../core/math/amountDraft';
import { formatNumber, formatTime } from '../../core/math/format';
import { buildingGateOf } from '../../core/systems/buildingAccess';
import { buyUnitPrice, marketQuote, sellUnitPrice, tradeTermsOf, type TradeTerms } from '../../core/systems/marketPrice';
import { buyOrderCollateral, orderPriceFactor, orderRefusal, orderShownPrice } from '../../core/systems/marketOrders';
import { pieces } from '../../core/systems/spotDeal';
import { spotBuyLock } from '../../core/systems/spotMarket';
import { checkStorageRoom, inputAmount, storageRoomNotice } from '../../core/systems/storageRoom';
import { useOpenSpotGoods } from '../../hooks/useSpotGoods';
import { ActionButton, Fold, Segmented } from '../ui';
import { BrokerWarning } from './market/BrokerWarning';
import { GoodsPicker } from './market/GoodsPicker';

const SIDES = [
  { id: 'buy', label: 'Купить дешевле' },
  { id: 'sell', label: 'Продать дороже' },
] as const;

/** Насколько ниже или выше нынешней цены: набирать копейки руками незачем. */
const STEPS = { buy: [-5, -10, -20], sell: [5, 10, 20] } as const;

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function OrderRow({ order, terms }: { order: TradingOrder; terms: TradeTerms }) {
  const now = useNow();
  const cancel = useGameStore((s) => s.cancelTradingOrder);
  const buying = order.type === 'buy';
  const price = orderShownPrice(order, terms);
  return (
    <li className="flex items-center gap-2 border-b border-edge py-1.5 last:border-0">
      <div className="min-w-0 flex-1 text-xs text-content-muted">
        <div className="text-content-primary">
          <span className={buying ? 'text-info' : 'text-accent'}>{buying ? 'Купить' : 'Продать'}</span>{' '}
          {TRADE_LABEL[order.resource]} {pieces(order.amount)} по {formatNumber(price)} ₡
        </div>
        <div>
          {buying ? `отложено ${formatNumber(order.collateral)} ₡` : `не меньше ${formatNumber(price.mul(order.amount))} ₡`} · ещё{' '}
          {formatTime(Math.max(0, Math.ceil((order.expiresAt - now) / 1000)))}
        </div>
      </div>
      <button type="button" className="btn hud-touch shrink-0 text-xs" title={buying ? 'Кредиты вернутся' : 'Товар вернётся на склад'} onClick={() => cancel(order.id)}>
        Отменить
      </button>
    </li>
  );
}

export function TradingPanel() {
  const orders = useGameStore((s) => s.market.orders);
  const prices = useGameStore((s) => s.market.prices);
  const event = useGameStore((s) => s.market.event);
  const credits = useGameStore((s) => s.currency.credits);
  const policies = useGameStore((s) => s.politics.activePolicies);
  const levels = useGameStore((s) => s.research.levels);
  const place = useGameStore((s) => s.placeTradingOrder);
  const openToBuy = useOpenSpotGoods();

  // Товар общий со «Торговлей»: пришли с него ждать цену лучше — выбирать заново незачем.
  const good = useUiStore((s) => s.spotGood) ?? 'ore';
  const setSpotGood = useUiStore((s) => s.setSpotGood);
  const stock = useGameStore((s) => s.resources[good]);
  const [side, setSide] = useState<TradingOrder['type']>('buy');
  const [priceText, setPriceText] = useState('');
  const [amountText, setAmountText] = useState('100');

  const terms = useMemo(() => tradeTermsOf(policies, levels), [policies, levels]);
  const quoteOf = (r: TradeResourceType) => marketQuote(prices[r], event?.multiplier);
  const quote = quoteOf(good);
  const amount = amountFromText(amountText);
  const buying = side === 'buy';
  const factor = orderPriceFactor(side, terms, good);
  const nowPrice = quote.mul(factor);
  const wantPrice = amountFromText(priceText);
  const targetPrice = wantPrice.div(factor);
  // Залог — по той же цене покупки, что спишет стор (marketPrice.ts).
  const collateral = buying ? buyOrderCollateral(targetPrice, amount, terms, good) : amount;

  const lock = useMemo(() => {
    if (openToBuy.has(good)) return null;
    const s = useGameStore.getState();
    return spotBuyLock(good, s.buildings, buildingGateOf(s))?.text ?? null;
  }, [openToBuy, good]);
  const refusal = orderRefusal({ type: side, targetPrice, amount, collateral, credits, have: stock.amount, lock });

  /*
   * Замечание про склад. Ордер купит, сколько поместится, а остаток подождёт места или вернёт
   * залог (bigplan 71, А4). Ордер не блокируем: цена может сойтись через минуты, и к тому времени склад успеют
   * достроить. Пока игрок не назвал цену, ордера ещё нет — и тревожить нечем.
   */
  const room =
    buying && !refusal ? storageRoomNotice(checkStorageRoom(amount, stock.amount, stock.max), TRADE_LABEL[good], 'wait') : null;

  const submit = () => {
    place(good, side, targetPrice, amount);
    setPriceText('');
  };

  return (
    <div className="space-y-3">
      {(orders?.length ?? 0) > 0 && (
        <section>
          <h3 className="text-xs font-semibold text-content-secondary">Ждут своей цены</h3>
          <ul>
            {orders!.map((order) => (
              <OrderRow key={order.id} order={order} terms={terms} />
            ))}
          </ul>
        </section>
      )}

      <GoodsPicker
        selected={good}
        onSelect={setSpotGood}
        openToBuy={openToBuy}
        buyPriceOf={(r) => buyUnitPrice(quoteOf(r), terms, r)}
        sellPriceOf={(r) => sellUnitPrice(quoteOf(r), terms)}
      />
      <Segmented items={SIDES} value={side} onChange={setSide} label="Купить или продать" className="flex w-full" />

      {/* По нижнему краю: подпись цены на телефоне в две строки, и поля стояли лесенкой. */}
      <div className="grid grid-cols-2 items-end gap-2">
        <label className="min-w-0 space-y-1 text-xs text-content-muted">
          <span className="block">
            Цена за штуку, ₡ <span className="text-content-secondary">— сейчас {formatNumber(nowPrice)}</span>
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={priceText}
            onChange={(e) => setPriceText(e.target.value)}
            placeholder={formatNumber(nowPrice)}
            className="hud-touch w-full px-2 py-1.5 font-mono text-sm tabular-nums"
          />
        </label>
        <label className="min-w-0 space-y-1 text-xs text-content-muted">
          <span className="block">
            Сколько <span className="text-content-secondary">— на складе {pieces(stock.amount)}</span>
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            className="hud-touch w-full px-2 py-1.5 font-mono text-sm tabular-nums"
          />
        </label>
      </div>
      <div className="flex gap-1">
        {STEPS[side].map((percent) => (
          <button
            key={percent}
            type="button"
            className="btn hud-touch flex-1 px-1 text-xs"
            onClick={() => setPriceText(inputAmount(nowPrice.mul(1 + percent / 100)))}
          >
            {percent > 0 ? '+' : '−'}
            {Math.abs(percent)} %
          </button>
        ))}
      </div>

      {targetPrice.gt(0) && amount.gt(0) && (
        <p className="text-xs text-content-muted">
          {buying ? 'Спишется' : 'Получите не меньше'}{' '}
          <span className="font-mono text-content-primary">{formatNumber(wantPrice.mul(amount))} ₡</span>. Не дождётся —{' '}
          {buying ? 'кредиты вернутся' : 'товар вернётся на склад'}.
        </p>
      )}
      {room && (
        <p className="text-xs text-warning">
          {room.title}. {room.text}
        </p>
      )}
      {buying && !refusal && <BrokerWarning good={good} incoming={amount} />}
      <ActionButton block tone="primary" reason={refusal} onClick={submit}>
        {buying ? 'Ждать и купить' : 'Ждать и продать'}
      </ActionButton>

      <Fold title="Как это работает">
        <ul className="list-inside list-disc space-y-1 text-xs text-content-muted">
          <li>Ордер ждёт 5 минут и исполняется сам, когда цена дойдёт до названной.</li>
          <li>Кредиты или товар на это время отложены: потратить их нельзя. Не дождались или отменили — вернутся.</li>
          <li>Продажа проходит по рынку на тот момент: цена выше названной — ваша выгода.</li>
        </ul>
      </Fold>
    </div>
  );
}
