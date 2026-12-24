import { useEffect, useMemo, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { D, formatNumber } from '../../core/math/format.ts';
import type { TradeResourceType } from '../../core/gameTypes';
import { TRADE_LABEL } from '../../core/constants/labels';
import { ArrowLeftRight, TrendingUp, Gift, Globe } from 'lucide-react';
import { ContractsPanel } from './ContractsPanel';
import { TradingPanel } from './TradingPanel';
import { GlobalMarketPanel } from './market/GlobalMarketPanel';
import { GameIcon } from '../ui/icons';
import { buyPreview, checkStorageRoom, inputAmount, storageRoomNotice } from '../../core/systems/storageRoom';
import { buildingGateOf } from '../../core/systems/buildingAccess';
import { spotBuyLock } from '../../core/systems/spotMarket';
import { useOpenSpotGoods } from '../../hooks/useSpotGoods';
import { GoodsPicker } from './market/GoodsPicker';
import { buyUnitPrice, marketQuote, sellUnitPrice, tradeTermsOf } from '../../core/systems/marketPrice';

function PriceChart({ points }: { points: readonly number[] }) {
  if (points.length < 2) {
    return <div className="text-xs text-cyber-gray-light">График появится со следующим обновлением цен.</div>;
  }

  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;

  const pts = points
    .map((price, idx) => {
      const x = (idx / (points.length - 1)) * 100;
      const y = 100 - ((price - min) / span) * 100;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');

  const lastX = 100;
  const lastY = 100 - ((points[points.length - 1] - min) / span) * 100;

  return (
    <svg viewBox="0 0 100 100" className="w-full h-20">
      <rect x={0} y={0} width={100} height={100} fill="transparent" className="text-cyber-gray" stroke="currentColor" opacity={0.25} />
      {[25, 50, 75].map((y) => (
        <line key={y} x1={0} y1={y} x2={100} y2={y} stroke="currentColor" opacity={0.12} className="text-cyber-gray" />
      ))}
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={2} className="text-cyber-green" />
      <circle cx={lastX} cy={lastY} r={2.2} fill="currentColor" className="text-cyber-green" opacity={0.95} />
    </svg>
  );
}

export function MarketPanel() {
  const market = useGameStore((s) => s.market);
  const resources = useGameStore((s) => s.resources);
  const currency = useGameStore((s) => s.currency);
  const sellResource = useGameStore((s) => s.sellResource);
  const buyResource = useGameStore((s) => s.buyResource);
  const activePolicies = useGameStore((s) => s.politics.activePolicies);
  const researchLevels = useGameStore((s) => s.research.levels);

  /*
   * Активная вкладка живёт в uiStore, а не в useState: на биржу должен уметь переводить
   * и внешний код — плашка «кто-то покупает ваш материал» (features/marketNavigation.ts).
   */
  const tab = useUiStore((s) => s.marketTab);
  const setTab = useUiStore((s) => s.setMarketTab);
  const [selected, setSelected] = useState<TradeResourceType>('ore');
  const [qty, setQty] = useState<string>('10');
  // «ВСЁ» набирает количество на продажу: предупреждать при этом, что столько не купить, незачем (bigplan 71).
  const [sellingAll, setSellingAll] = useState(false);
  const chooseQty = (value: string, forSale = false) => {
    setQty(value);
    setSellingAll(forSale);
  };
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const secondsLeft = useMemo(() => {
    const ms = Math.max(0, market.nextUpdateAt - now);
    return Math.ceil(ms / 1000);
  }, [market.nextUpdateAt, now]);

  const basePrice = market.prices[selected];
  const eventMult = market.event?.multiplier ?? 1.0;
  // Та же функция цены, что у стора: панель не знала про политики и «Маржу» и обещала 31,6 ₡
  // там, где начислялось 39,55 (аудит 12.2026, п. 103).
  const terms = tradeTermsOf(activePolicies, researchLevels);
  const quote = marketQuote(basePrice, eventMult);
  const sellUnit = sellUnitPrice(quote, terms);
  const buyUnit = buyUnitPrice(quote, terms, selected);
  const buyPriceOf = (r: TradeResourceType) => buyUnitPrice(marketQuote(market.prices[r], eventMult), terms, r);

  const openToBuy = useOpenSpotGoods();
  // Причину считаем только у закрытого товара: у открытого её нет, а расчёт обходит весь каталог.
  const buyLock = useMemo(() => {
    if (openToBuy.has(selected)) return null;
    const s = useGameStore.getState();
    return spotBuyLock(selected, s.buildings, buildingGateOf(s));
  }, [openToBuy, selected]);

  const points = market.history?.[selected] ?? [];
  const chartStats = points.length < 2 ? null : { min: D(Math.min(...points)), max: D(Math.max(...points)) };

  const qtyNum = Number(String(qty).replace(',', '.'));
  const qtyDec = Number.isFinite(qtyNum) && qtyNum > 0 ? D(qtyNum) : D(0);

  const have = resources[selected].amount;
  const credits = currency.credits;
  /*
   * Замечание про склад. buyResource молча урезает покупку до свободного места, а на
   * полном складе кнопка «Купить» просто гаснет — без объяснения, почему. Считаем то же
   * самое заранее и говорим вслух — обычной строкой: красная плашка «покупка не пройдёт» встречала
   * того, кто открыл «Рынок» продать лишнее (bigplan 73).
   */
  const buyRoom = checkStorageRoom(qtyDec, have, resources[selected].max);
  const buyRoomNotice = sellingAll ? null : storageRoomNotice(buyRoom, TRADE_LABEL[selected], 'clamp');
  const affordable = buyUnit.gt(0) ? credits.div(buyUnit).max(D(0)) : D(0);
  const maxBuy = buyRoom.room.min(affordable);

  const canBuy = !buyLock && qtyDec.gt(0) && maxBuy.gt(0);
  const canSell = qtyDec.gt(0) && have.gt(0);

  // За то, что купится и продастся на самом деле: кнопки берут не больше места, денег и запаса.
  const preview = buyPreview({ want: qtyDec, room: buyRoom.room, credits, unitPrice: buyUnit });
  const estSellGain = sellUnit.mul(qtyDec.min(have));

  return (
    <div className="p-3 border-b border-cyber-gray">
      {/*
        Заголовок и строка состояния — В СТОЛБИК. В одну строку они не помещались:
        боковая панель шириной ~400px, и «Обновление через… Событие…» переносилось
        прямо на заголовок.
      */}
      <div className="mb-3">
        <h2 className="text-lg text-cyber-green uppercase tracking-wider flex items-center gap-2">
          <ArrowLeftRight size={18} className="shrink-0 text-cyber-green" />
          <span>Рынок</span>
        </h2>
        <div className="mt-0.5 text-2xs text-cyber-text-dim">
          Обновление через: {secondsLeft}с · Событие: <span className="text-cyber-text">{market.event.name}</span>
          <span className={`ml-1 ${eventMult > 1 ? 'text-green-400' : eventMult < 1 ? 'text-red-400' : 'text-cyber-text'}`}>
            {/* Два знака: «×0,97» и «×0,95» с одним выглядели бы как «×1,0» (bigplan 72). */}
            ×{eventMult.toFixed(2)}
          </span>
        </div>
      </div>
{/* Tabs: сетка 4×1, а не flex — иначе «Контракты» и «Глобальная» переносятся по слогам */}
      <div className="grid grid-cols-4 gap-1 mb-3">
        <button
          onClick={() => setTab('spot')}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5 text-2xs font-semibold leading-tight transition-all ${
            tab === 'spot'
              ? 'bg-cyber-green/10 border-cyber-green text-cyber-green'
              : 'border-cyber-gray/40 hover:border-cyber-green/60 text-cyber-text'
          }`}
        >
          <ArrowLeftRight className="h-4 w-4" />
          Спот
        </button>
        <button
          onClick={() => setTab('contracts')}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5 text-2xs font-semibold leading-tight transition-all ${
            tab === 'contracts'
              ? 'bg-cyber-green/10 border-cyber-green text-cyber-green'
              : 'border-cyber-gray/40 hover:border-cyber-green/60 text-cyber-text'
          }`}
        >
          <Gift className="h-4 w-4" />
          Контракты
        </button>
        <button
          onClick={() => setTab('trading')}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5 text-2xs font-semibold leading-tight transition-all ${
            tab === 'trading'
              ? 'bg-cyber-green/10 border-cyber-green text-cyber-green'
              : 'border-cyber-gray/40 hover:border-cyber-green/60 text-cyber-text'
          }`}
        >
          <TrendingUp className="h-4 w-4" />
          Биржа
        </button>
        <button
          onClick={() => setTab('global')}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5 text-2xs font-semibold leading-tight transition-all ${
            tab === 'global'
              ? 'bg-purple-500/10 border-purple-500 text-purple-400'
              : 'border-cyber-gray/40 hover:border-purple-500/60 text-cyber-text'
          }`}
        >
          <Globe className="h-4 w-4" />
          Глобальная
        </button>
      </div>

      {/* Tab Content */}
      {tab === 'spot' && (
        <SpotTradingContent
          selected={selected}
          setSelected={setSelected}
          qty={qty}
          setQty={chooseQty}
          resources={resources}
          credits={credits}
          canBuy={canBuy}
          buyLock={buyLock}
          openToBuy={openToBuy}
          buyPriceOf={buyPriceOf}
          canSell={canSell}
          preview={preview}
          estSellGain={estSellGain}
          sellUnit={sellUnit}
          buyUnit={buyUnit}
          have={have}
          maxBuy={maxBuy}
          buyRoom={buyRoom}
          buyRoomNotice={buyRoomNotice}
          chartStats={chartStats}
          points={points}
          buyResource={buyResource}
          sellResource={sellResource}
          qtyNum={qtyNum}
          qtyDec={qtyDec}
        />
      )}
      {tab === 'contracts' && <ContractsPanel />}
      {tab === 'trading' && <TradingPanel />}
      {tab === 'global' && <GlobalMarketPanel />}
    </div>
  );
}

// Spot Trading Tab Component
function SpotTradingContent({
  selected,
  setSelected,
  qty,
  setQty,
  resources,
  credits,
  canBuy,
  buyLock,
  openToBuy,
  buyPriceOf,
  canSell,
  preview,
  estSellGain,
  sellUnit,
  buyUnit,
  have,
  maxBuy,
  buyRoom,
  buyRoomNotice,
  chartStats,
  points,
  buyResource,
  sellResource,
  qtyNum,
  qtyDec,
}: any) {
  const openSection = useUiStore((s) => s.open);
  return (
      <div className="space-y-3">
        {/* Выбор ресурса */}
        <div className="cyber-panel">
          <div className="text-xs text-cyber-text-dim mb-2"><GameIcon icon="📦" /> Ресурсы</div>
          <GoodsPicker
            selected={selected}
            onSelect={setSelected}
            resources={resources}
            openToBuy={openToBuy}
            buyPriceOf={buyPriceOf}
          />
        </div>

        {/* Заголовок и кредиты */}
        <div className="flex items-baseline justify-between">
          <div className="text-lg text-cyber-blue font-bold">{TRADE_LABEL[selected as TradeResourceType]}</div>
          <div className="text-xs text-cyber-text-dim">
            <GameIcon icon="💰" /> {formatNumber(credits)} кредитов
          </div>
        </div>

        {/* Поле ввода количества */}
        <div className="cyber-panel">
          <input
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            inputMode="decimal"
            className="w-full px-3 py-3 rounded-lg bg-cyber-dark/60 border border-cyber-gray/60 text-gray-200 text-center text-2xl font-mono focus:border-cyber-blue focus:outline-none"
            placeholder="10"
          />
          
          <div className="mt-2 flex flex-wrap gap-2">
            {[1, 10, 100].map((n) => (
              <button 
                key={n} 
                className="cyber-button text-xs py-1.5 px-3 flex-1" 
                onClick={() => setQty(String(n))}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <button
              className="cyber-button text-xs py-1.5 px-3 flex-1"
              onClick={() => setQty(inputAmount(maxBuy))}
              disabled={maxBuy.lte(0)}
            >
              МАКС
            </button>
            <button 
              className="cyber-button text-xs py-1.5 px-3 flex-1" 
              onClick={() => setQty(inputAmount(have), true)}
              disabled={have.lte(0)}
            >
              ВСЁ
            </button>
          </div>
        </div>

        {/* Секция Покупки */}
        <div className="cyber-panel bg-cyber-dark/20">
          <div className="text-sm text-cyber-blue font-semibold mb-2"><GameIcon icon="💰" /> Купить</div>
          <div className="grid grid-cols-2 gap-2 text-xs mb-3">
            <div className="text-cyber-text-dim">
              Цена: <span className="text-cyber-text">{formatNumber(buyUnit)} ₡</span>
            </div>
            <div className="text-cyber-text-dim text-right">
              Макс: <span className="text-cyber-text">{formatNumber(maxBuy)}</span>
            </div>
            <div className="text-cyber-text-dim">
              Место на складе:{' '}
              <span className="text-cyber-text">{formatNumber(buyRoom.room)}</span>
            </div>
          </div>

          {qtyDec.gt(0) && (
            <div className="text-sm text-cyber-text-dim mb-3">
              Стоимость: <span className="text-cyber-blue font-semibold text-lg">{formatNumber(preview.cost)} ₡</span>
              {preview.limit && preview.buys.gt(0) && formatNumber(preview.buys) !== formatNumber(qtyDec) && (
                <span className="ml-1 text-xs">
                  за {formatNumber(preview.buys)}: {preview.limit === 'credits' ? 'на большее не хватит кредитов' : 'больше не влезет'}
                </span>
              )}
            </div>
          )}

          {/* Замечание про склад показываем ДО кнопки: после нажатия объяснять уже поздно. */}
          {buyLock ? (
            <div className="mb-3 text-xs text-cyber-text">
              {buyLock.text}{' '}
              {buyLock.kind && (
                <button
                  type="button"
                  className="min-h-11 text-cyber-blue underline md:min-h-0"
                  onClick={() => openSection(buyLock.kind === 'technology' ? 'research' : 'prestige')}
                >
                  Открыть «{buyLock.kind === 'technology' ? 'Исследования' : 'Престиж'}»
                </button>
              )}
            </div>
          ) : (
            buyRoomNotice && (
              <div className="mb-3 text-xs text-cyber-text-dim">
                {buyRoomNotice.title}. {buyRoomNotice.text}
              </div>
            )
          )}

          <button
            className={`w-full py-3 rounded-lg font-semibold transition-all ${
              canBuy 
                ? 'bg-cyber-blue hover:bg-cyber-blue/90 text-white shadow-elev-3 shadow-cyber-blue/20' 
                : 'bg-cyber-gray/20 text-cyber-gray-light cursor-not-allowed'
            }`}
            disabled={!canBuy}
            onClick={() => buyResource(selected, qtyNum)}
          >
            КУПИТЬ
          </button>
        </div>

        {/* Секция Продажи */}
        <div className="cyber-panel bg-cyber-dark/20">
          <div className="text-sm text-cyber-green font-semibold mb-2"><GameIcon icon="💵" /> Продать</div>
          <div className="grid grid-cols-2 gap-2 text-xs mb-3">
            <div className="text-cyber-text-dim">
              Цена: <span className="text-cyber-text">{formatNumber(sellUnit)} ₡</span>
            </div>
            <div className="text-cyber-text-dim text-right">
              В наличии: <span className="text-cyber-text">{formatNumber(have)}</span>
            </div>
          </div>
          
          {qtyDec.gt(0) && (
            <div className="text-sm text-cyber-text-dim mb-3">
              Получите: <span className="text-cyber-green font-semibold text-lg">{formatNumber(estSellGain)} ₡</span>
            </div>
          )}
          
          <button
            className={`w-full py-3 rounded-lg font-semibold transition-all ${
              canSell 
                ? 'bg-cyber-green hover:bg-cyber-green/90 text-white shadow-elev-3 shadow-cyber-green/20' 
                : 'bg-cyber-gray/20 text-cyber-gray-light cursor-not-allowed'
            }`}
            disabled={!canSell}
            onClick={() => sellResource(selected, qtyNum)}
          >
            ПРОДАТЬ
          </button>
        </div>

        {/* График цен */}
        <div className="cyber-panel">
          <div className="text-xs text-cyber-text-dim mb-2"><GameIcon icon="📊" /> История цен</div>
          <PriceChart points={points} />
          {chartStats ? (
            <div className="text-xs text-cyber-gray-light mt-1">
              min {formatNumber(chartStats.min)} · max {formatNumber(chartStats.max)}
            </div>
          ) : null}
        </div>
      </div>
  );
}
