/**
 * «Торговля» — рынок базы: продать и купить рядом, без прокрутки (bigplan 73).
 *
 * «Продать» стояло под «Купить», и ради лишней руды панель листали каждый раз, а серая кнопка молчала. Обе сделки
 * теперь в одной строке экрана, на кнопке — сколько уйдёт на самом деле, под серой — почему.
 */
import { useMemo, useState, type ReactNode } from 'react';
import type Decimal from 'break_eternity.js';
import type { TradeResourceType } from '../../../core/gameTypes';
import { TRADE_LABEL } from '../../../core/constants/labels';
import { amountFromText } from '../../../core/math/amountDraft';
import { D, formatNumber } from '../../../core/math/format';
import { buildingGateOf } from '../../../core/systems/buildingAccess';
import { brokerKeep } from '../../../core/systems/broker';
import { buyUnitPrice, marketQuote, priceMood, sellUnitPrice, tradeTermsOf } from '../../../core/systems/marketPrice';
import { buyDeal, pieces, sellDeal, type SpotDeal } from '../../../core/systems/spotDeal';
import { isStockFull, spotBuyLock, spotChips, spotGoods } from '../../../core/systems/spotMarket';
import { inputAmount } from '../../../core/systems/storageRoom';
import { askConfirm } from '../../../features/confirmStore';
import { useGameStore } from '../../../features/gameStore';
import { useUiStore } from '../../../features/uiStore';
import { useOpenSpotGoods } from '../../../hooks/useSpotGoods';
import { ActionButton } from '../../ui';
import { PlaceLink } from '../PlaceLink';
import { BrokerCard } from './BrokerCard';
import { BrokerWarning } from './BrokerWarning';
import { GoodsPicker } from './GoodsPicker';
import { SpotPriceChart } from './SpotPriceChart';

/**
 * Дороже этой доли кассы «До полного» спрашивает. Кнопка на два миллиона стоит в восьми точках под «Купить 100», и
 * обратно рынок даёт на треть меньше (bigplan 77). Набранное число не спрашивает: его уже назвали.
 */
const ASK_FROM_SHARE = 0.1;

/** С чего открыть «Торговлю», если товар ещё не выбирали: полный склад — первый повод сюда прийти. */
function firstGood(openToBuy: ReadonlySet<TradeResourceType>): TradeResourceType {
  const { resources } = useGameStore.getState();
  const { held } = spotGoods((r) => resources[r].amount, openToBuy);
  return spotChips(held, { isFull: (r) => isStockFull(resources[r].amount, resources[r].max), selected: held[0] ?? 'ore', limit: 1 })[0];
}

function DealCard({
  title,
  price,
  mood,
  sumLabel,
  sum,
  tone,
  deal,
  verb,
  onDeal,
  children,
}: {
  title: string;
  price: Decimal;
  /** Дорого или дёшево сейчас: без этого цену не с чем сравнить. */
  mood?: string | null;
  sumLabel: string;
  sum: Decimal;
  tone: 'primary' | 'default';
  deal: SpotDeal;
  verb: string;
  onDeal: () => void;
  children?: ReactNode;
}) {
  return (
    <section className="min-w-0 space-y-1.5 rounded-md border border-edge p-2">
      <h3 className="text-xs text-content-muted">
        <span className="text-sm font-semibold text-content-primary">{title}</span> по{' '}
        <span className="font-mono tabular-nums text-content-secondary">{formatNumber(price)} ₡</span>
        {mood && <span className="block">{mood}</span>}
      </h3>
      {/* Рынок товар не продаёт — «заплатите 0.00 ₡» обещало его даром. */}
      {sum.gt(0) && (
        <p className="text-xs text-content-muted">
          {sumLabel}{' '}
          <span className="font-mono text-sm font-semibold tabular-nums text-content-primary">
            {formatNumber(sum)} ₡
          </span>
        </p>
      )}
      <ActionButton block tone={tone} reason={deal.refusal} onClick={onDeal}>
        {deal.refusal ? verb : `${verb} ${pieces(deal.amount)}`}
      </ActionButton>
      {deal.note && <p className="text-xs text-warning">{deal.note}</p>}
      {children}
    </section>
  );
}

export function SpotPanel() {
  const openToBuy = useOpenSpotGoods();
  const chosen = useUiStore((s) => s.spotGood);
  const setSpotGood = useUiStore((s) => s.setSpotGood);
  const [fallback] = useState(() => firstGood(openToBuy));
  const good = chosen ?? fallback;

  const stock = useGameStore((s) => s.resources[good]);
  const prices = useGameStore((s) => s.market.prices);
  const event = useGameStore((s) => s.market.event);
  const history = useGameStore((s) => s.market.history?.[good]);
  const credits = useGameStore((s) => s.currency.credits);
  const policies = useGameStore((s) => s.politics.activePolicies);
  const levels = useGameStore((s) => s.research.levels);
  const demons = useGameStore((s) => s.demons);
  const sellResource = useGameStore((s) => s.sellResource);
  const buyResource = useGameStore((s) => s.buyResource);

  const text = useUiStore((s) => s.spotAmount);
  const setText = useUiStore((s) => s.setSpotAmount);
  const [lastDeal, setLastDeal] = useState<string | null>(null);
  const want = amountFromText(text);

  // Та же функция цены, что у стора: панель не знала про политики и «Маржу» и обещала 31,6 ₡
  // там, где начислялось 39,55 (аудит 12.2026, п. 103).
  const terms = useMemo(() => tradeTermsOf(policies, levels), [policies, levels]);
  const quoteOf = (r: TradeResourceType) => marketQuote(prices[r], event?.multiplier);
  const buyPriceOf = (r: TradeResourceType) => buyUnitPrice(quoteOf(r), terms, r);
  const sellPriceOf = (r: TradeResourceType) => sellUnitPrice(quoteOf(r), terms);
  const sellPrice = sellPriceOf(good);
  const buyPrice = buyPriceOf(good);

  // Причину считаем только у закрытого товара: у открытого её нет, а расчёт обходит весь каталог.
  const lock = useMemo(() => {
    if (openToBuy.has(good)) return null;
    const s = useGameStore.getState();
    return spotBuyLock(good, s.buildings, buildingGateOf(s));
  }, [openToBuy, good]);

  const { amount: have, max: cap } = stock;
  const sell = sellDeal({ want, have, unitPrice: sellPrice });
  const sellAll = sellDeal({ want: have, have, unitPrice: sellPrice });
  const buyInput = { have, cap, credits, unitPrice: buyPrice, lock: lock?.text ?? null };
  const buy = buyDeal({ ...buyInput, want });
  // Доверху при Брокере не покупаем: верхние 10 % он продал бы в ту же секунду, на треть дешевле (bigplan 77).
  const keep = brokerKeep(good, cap, demons);
  const buyFull = buyDeal({ ...buyInput, want: (keep ?? cap).sub(have).max(0) });
  const full = isStockFull(have, cap);

  /** Сделку проводит стор и урезает её по-своему, поэтому итог читаем по кассе, а не по обещанию кнопки. */
  const run = (side: 'sell' | 'buy', amount: Decimal) => {
    const before = useGameStore.getState();
    (side === 'sell' ? sellResource : buyResource)(good, amount);
    const after = useGameStore.getState();
    const moved = after.resources[good].amount.sub(before.resources[good].amount).abs();
    const paid = after.currency.credits.sub(before.currency.credits).abs();
    setLastDeal(
      moved.gt(0)
        ? `${side === 'sell' ? 'Продано' : 'Куплено'}: ${TRADE_LABEL[good]} ${pieces(moved)} за ${formatNumber(paid)} ₡.`
        : 'Сделка не прошла: запас или цена только что изменились.',
    );
  };

  const fillUp = async () => {
    const { amount, credits: cost } = buyFull;
    const agreed =
      cost.lte(credits.mul(ASK_FROM_SHARE)) ||
      (await askConfirm({
        title: `Купить ${pieces(amount)} за ${formatNumber(cost)} ₡?`,
        message: `${TRADE_LABEL[good]}. В кассе останется ${formatNumber(credits.sub(cost).max(0))} ₡.`,
        confirmText: 'Купить',
      }));
    if (agreed) run('buy', amount);
  };

  const choose = (r: TradeResourceType) => {
    setSpotGood(r);
    setLastDeal(null);
  };

  return (
    <div className="space-y-3">
      <GoodsPicker selected={good} onSelect={choose} openToBuy={openToBuy} buyPriceOf={buyPriceOf} sellPriceOf={sellPriceOf} />

      <div>
        <div className="mb-1 flex items-baseline justify-between gap-2 text-xs text-content-muted">
          <span className="text-sm font-semibold text-content-primary">{TRADE_LABEL[good]}</span>
          <span>
            на складе{' '}
            <span className={`font-mono tabular-nums ${full ? 'text-warning' : 'text-content-secondary'}`}>
              {pieces(have)} / {pieces(cap)}
            </span>
          </span>
        </div>
        <div className="flex gap-1">
          <input
            type="text"
            inputMode="decimal"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Сколько продать или купить"
            className="hud-touch w-24 min-w-0 flex-1 px-2 py-1.5 text-center font-mono text-base tabular-nums"
          />
          {['10', '100'].map((n) => (
            <button key={n} type="button" className="btn hud-touch px-2.5 text-xs" onClick={() => setText(n)}>
              {n}
            </button>
          ))}
          <button
            type="button"
            className="btn hud-touch px-2.5 text-xs"
            disabled={have.lt(0.02)}
            onClick={() => setText(inputAmount(have.gt(20) ? have.div(2).floor() : have.div(2)))}
          >
            Половина
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <DealCard
          title="Продать"
          price={sellPrice}
          mood={priceMood(quoteOf(good), good)}
          sumLabel="получите"
          sum={sell.credits}
          // Главная — та сторона, которая сейчас возможна: пустой склад пришли пополнять (bigplan 77).
          tone={have.gte(0.02) ? 'primary' : 'default'}
          deal={sell}
          verb="Продать"
          onDeal={() => run('sell', sell.amount)}
        >
          {/* Главная кнопка уже продаёт всё — второй такой же не нужно. */}
          {!sellAll.refusal && sell.amount.lt(have) && (
            <button type="button" className="btn btn-block hud-touch px-1 text-xs" onClick={() => run('sell', have.max(cap))}>
              Всё за {formatNumber(sellAll.credits)} ₡
            </button>
          )}
        </DealCard>
        <DealCard
          title="Купить"
          price={buyPrice}
          sumLabel="заплатите"
          sum={buy.refusal ? buyPrice.mul(lock ? D(0) : want) : buy.credits}
          tone={have.gte(0.02) ? 'default' : 'primary'}
          deal={buy}
          verb="Купить"
          onDeal={() => run('buy', buy.amount)}
        >
          {lock?.kind && (
            <p className="text-xs">
              <PlaceLink
                target={
                  lock.technologyId
                    ? { to: 'technology', technologyId: lock.technologyId }
                    : { to: 'section', section: lock.kind === 'technology' ? 'research' : 'prestige' }
                }
              >
                Открыть «{lock.kind === 'technology' ? 'Исследования' : 'Престиж'}»
              </PlaceLink>
            </p>
          )}
          {!buyFull.refusal && buy.amount.lt(buyFull.amount) && (
            <button type="button" className="btn btn-block hud-touch mt-3 px-1 text-xs" onClick={() => void fillUp()}>
              {buyFull.note ? `На все: ${pieces(buyFull.amount)}` : keep ? 'До 90 %' : 'До полного'} за {formatNumber(buyFull.credits)} ₡
            </button>
          )}
        </DealCard>
      </div>
      {!buy.refusal && <BrokerWarning good={good} incoming={buy.amount} />}
      {lastDeal && (
        <p role="status" className="text-xs text-content-secondary">
          {lastDeal}
        </p>
      )}

      <BrokerCard />
      <SpotPriceChart quotes={history ?? []} sellMultiplier={terms.sell} />
    </div>
  );
}
