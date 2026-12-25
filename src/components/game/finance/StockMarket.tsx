/**
 * Акции: список и сделка по выбранной бумаге (bigplan 73 — сделка стоит НАД списком).
 *
 * Карточка сделки открывалась под таблицей из двадцати строк, и нажатие по бумаге выглядело пустым. Покупка платит со
 * счёта в банке и сама добирает недостающее из кассы базы, поэтому кнопка сразу называет всю цену.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type Decimal from 'break_eternity.js';
import { extraIncomePerHour, getEffectiveDividendYield, incomeRoom, useFinanceStore } from '../../../features/financeStore';
import { sellStockToCash } from '../../../features/moneyTransfer';
import { INCOME_PAYOUT_MINUTES } from '../../../core/constants/financeParams';
import { purchasePower, topUpPlan, topUpText } from '../../../core/systems/bankTopUp';
import { idleMoneyText } from '../../../core/systems/incomeCap';
import { dividendHourlyRate } from '../../../core/systems/investmentIncome';
import { amountFromText, amountProblem, amountToText, snapToAll } from '../../../core/math/amountDraft';
import { formatNumber, D } from '../../../core/math/format';
import { getStockSectorName, getVolatilityName, FINANCE_CONFIG } from '../../../core/gameTypes.finance';
import type { Stock, StockSector } from '../../../core/gameTypes.finance';
import { ActionButton, EmptyState, Fold } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';
import { notify } from '../../../utils/notifications';

type SortBy = 'symbol' | 'price' | 'change' | 'dividend';
type SortOrder = 'asc' | 'desc';

const SECTORS: StockSector[] = ['energy', 'mining', 'technology', 'manufacturing', 'aerospace', 'entertainment', 'biotech', 'exotic'];
const FEE = FINANCE_CONFIG.STOCK_TRADING_FEE;

/** Та же ставка, по которой придёт выплата: у владельца советника она отличается от биржевой. */
const dividendPercent = (stock: Parameters<typeof getEffectiveDividendYield>[0]) => {
  const hourly = dividendHourlyRate(getEffectiveDividendYield(stock));
  return hourly > 0 ? `${(hourly * 100).toFixed(2)} %` : '—';
};

const signTone = (value: number) => (value > 0 ? 'text-accent' : value < 0 ? 'text-danger' : 'text-content-secondary');

function Deal({ stock, cash, onClose }: { stock: Stock; cash: Decimal; onClose: () => void }) {
  const [buyText, setBuyText] = useState('');
  const [sellText, setSellText] = useState('');
  const position = useFinanceStore((s) => s.positions.find((p) => p.stockId === stock.id));
  const account = useFinanceStore((s) => s.bank.balance);
  const buyStock = useFinanceStore((s) => s.buyStock);
  const pricesLive = useFinanceStore((s) => s.stockPricesLive);
  // Считается от чистой стоимости и покупок за день — строкой, чтобы не будить зря.
  const dayLeft = D(useFinanceStore((s) => s.getStockBuyAllowance().left.floor().toString()));

  const price = D(stock.currentPrice);
  const own = D(position?.shares ?? 0);
  const profit = D(position?.unrealizedPnL ?? 0);
  const power = purchasePower(D(account), cash);

  const buyShares = amountFromText(buyText);
  const cost = buyShares.mul(price).mul(1 + FEE);
  // Крупица запаса: предел считается делением, и «Макс.» не должен упереться в него на последнем знаке.
  const buyMax = power.div(1 + FEE).min(dayLeft).div(price).mul(1 - 1e-9);
  const sellShares = snapToAll(amountFromText(sellText), own);
  const proceeds = sellShares.mul(price).mul(1 - FEE);
  const waiting = pricesLive ? null : 'Ждём цены с сервера.';
  // Дивиденды — то, ради чего бумагу держат, а форма о них молчала (bigplan 77).
  const invested = buyShares.mul(price);
  const extra = buyShares.gt(0) ? extraIncomePerHour({ kind: 'stock', id: stock.id }, invested) : D(0);
  const pays = dividendHourlyRate(getEffectiveDividendYield(stock)) > 0;
  const incomeText = pays
    ? [extra.gt(0) && `Дивиденды ≈ +${formatNumber(extra)} ₡/ч.`, idleMoneyText(invested, extra, incomeRoom('stock'))].filter(Boolean).join(' ')
    : 'Дивидендов у этой бумаги сейчас нет.';

  const buyReason =
    waiting ??
    (buyShares.lte(0) ? amountProblem(buyText, 'Укажите, сколько акций.')
    : buyShares.mul(price).gt(dayLeft) ? `Дневной предел: сегодня ещё на ${formatNumber(dayLeft)} ₡.`
    : cost.gt(power) ? `На счёте и в кассе ${formatNumber(power)} ₡.`
    : null);
  const sellReason =
    waiting ??
    (own.lte(0) ? 'У вас нет этих акций.'
    : sellShares.lte(0) ? amountProblem(sellText, 'Укажите, сколько акций.')
    : sellShares.gt(own) ? `У вас ${formatNumber(own)} шт.`
    : null);

  const buy = () => {
    const result = buyStock(stock.id, buyShares);
    if (!result.success) return notify.error(result.error ?? 'Сделка не прошла');
    setBuyText('');
    notify.success(`Куплено: ${stock.symbol}, ${formatNumber(buyShares)} шт. за ${formatNumber(cost)} ₡`);
  };
  const sell = () => {
    const result = sellStockToCash(stock.id, sellShares);
    if (!result.ok) return notify.error(result.error);
    setSellText('');
    // Об убытке говорим здесь же: у фондов это было, а акции молчали (bigplan 77).
    const { received, profit: earned } = result;
    const tail = earned.abs().lt(0.01) ? '' : `, ${earned.gt(0) ? 'прибыль' : 'убыток'} ${formatNumber(earned.abs())} ₡`;
    notify.success(`Продано: ${stock.symbol}. В кассу базы: ${formatNumber(received)} ₡${tail}`);
  };

  const field = 'hud-touch w-full min-w-0 px-2 py-1.5 font-mono text-sm tabular-nums';
  return (
    <section className="space-y-2 rounded-md border border-edge-strong p-2">
      <header className="flex items-center gap-2">
        <span className="shrink-0 text-base text-content-secondary"><GameIcon icon={stock.emoji} /></span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-content-primary">
            <span className="font-mono">{stock.symbol}</span> · {stock.name}
          </div>
          <div className="text-xs text-content-muted">
            <span className="font-mono tabular-nums">{formatNumber(price)}</span> ₡{' '}
            <span className={`font-mono tabular-nums ${signTone(stock.dayChange)}`}>
              {stock.dayChange > 0 ? '+' : ''}{stock.dayChange.toFixed(1)} %
            </span>{' '}
            · дивиденды {dividendPercent(stock)} в час
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Закрыть сделку" className="icon-btn hud-touch shrink-0">
          <GameIcon icon="✕" />
        </button>
      </header>
      {position && (
        <p className="text-xs text-content-muted">
          У вас <span className="font-mono tabular-nums text-content-primary">{formatNumber(own)}</span> шт. по{' '}
          <span className="font-mono tabular-nums">{formatNumber(D(position.avgBuyPrice))}</span> ₡,{' '}
          {profit.lt(0) ? 'убыток' : 'прибыль'}{' '}
          <span className={`font-mono tabular-nums ${profit.lt(0) ? 'text-danger' : 'text-accent'}`}>{formatNumber(profit.abs())}</span> ₡,
          дивидендов <span className="font-mono tabular-nums">+{formatNumber(D(position.dividendsReceived))}</span> ₡
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0 space-y-1.5 rounded-md border border-edge p-2">
          <div className="text-xs font-semibold text-content-primary">Купить</div>
          <div className="flex gap-1">
            <input type="text" inputMode="decimal" value={buyText} onChange={(e) => setBuyText(e.target.value)} placeholder="Штук" aria-label="Сколько акций купить" className={field} />
            <button type="button" className="btn hud-touch shrink-0 px-2 text-xs" disabled={buyMax.lte(0)} onClick={() => setBuyText(amountToText(buyMax))}>
              Макс.
            </button>
          </div>
          {buyShares.gt(0) && (
            <p className="text-xs text-content-muted">
              {topUpText(topUpPlan(cost, D(account), cash))} С комиссией {(FEE * 100).toFixed(1)} %. {incomeText}
            </p>
          )}
          <ActionButton block tone="primary" reason={buyReason} onClick={buy}>
            {buyShares.gt(0) ? `Купить за ${formatNumber(cost)} ₡` : 'Купить'}
          </ActionButton>
        </div>
        <div className="min-w-0 space-y-1.5 rounded-md border border-edge p-2">
          <div className="text-xs font-semibold text-content-primary">Продать</div>
          <div className="flex gap-1">
            <input type="text" inputMode="decimal" value={sellText} onChange={(e) => setSellText(e.target.value)} placeholder="Штук" aria-label="Сколько акций продать" disabled={own.lte(0)} className={field} />
            <button type="button" className="btn hud-touch shrink-0 px-2 text-xs" disabled={own.lte(0)} onClick={() => setSellText(amountToText(own))}>
              Все
            </button>
          </div>
          {sellShares.gt(0) && own.gt(0) && <p className="text-xs text-content-muted">Придёт в кассу базы, комиссия {(FEE * 100).toFixed(1)} %.</p>}
          <ActionButton block reason={sellReason} onClick={sell}>
            {sellShares.gt(0) && own.gt(0) ? `Продать за ${formatNumber(proceeds)} ₡` : 'Продать'}
          </ActionButton>
        </div>
      </div>
      <p className="text-xs text-content-muted">
        <IconText>{stock.description}</IconText> Изменчивость цены: {getVolatilityName(stock.volatility).toLowerCase()}. Сегодня можно
        купить ещё на {formatNumber(dayLeft)} ₡. Дивиденды приходят на счёт раз в {INCOME_PAYOUT_MINUTES.get()} мин.
      </p>
    </section>
  );
}

export function StockMarket({ cash }: { cash: Decimal }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sector, setSector] = useState<StockSector | 'all' | 'mine'>('all');
  const [sortBy, setSortBy] = useState<SortBy>('symbol');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');

  const stocks = useFinanceStore((s) => s.stocks);
  const positions = useFinanceStore((s) => s.positions);
  const marketEvents = useFinanceStore((s) => s.marketEvents);

  // Бумагу берём из каталога по id: снимок на момент нажатия часами показывал старую цену (аудит 12.2026, п. 194).
  const selected = stocks.find((s) => s.id === selectedId) ?? null;
  const dealRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selectedId) dealRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedId]);

  const shown = useMemo(() => {
    const own = new Set(positions.map((p) => p.stockId));
    const list = stocks.filter((s) => (sector === 'all' ? true : sector === 'mine' ? own.has(s.id) : s.sector === sector));
    const compare: Record<SortBy, (a: Stock, b: Stock) => number> = {
      symbol: (a, b) => a.symbol.localeCompare(b.symbol),
      price: (a, b) => D(a.currentPrice).sub(D(b.currentPrice)).toNumber(),
      change: (a, b) => a.dayChange - b.dayChange,
      dividend: (a, b) => getEffectiveDividendYield(a) - getEffectiveDividendYield(b),
    };
    return list.sort((a, b) => (sortOrder === 'asc' ? 1 : -1) * compare[sortBy](a, b));
  }, [stocks, positions, sector, sortBy, sortOrder]);

  const sort = (column: SortBy) => {
    setSortOrder(sortBy === column && sortOrder === 'asc' ? 'desc' : 'asc');
    setSortBy(column);
  };
  const head = (column: SortBy, label: string, align: string) => (
    <th className={align} aria-sort={sortBy === column ? (sortOrder === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="place-link whitespace-nowrap text-content-muted" onClick={() => sort(column)}>
        {label}
        {sortBy === column && (sortOrder === 'asc' ? ' ↑' : ' ↓')}
      </button>
    </th>
  );
  const chips: { id: StockSector | 'all' | 'mine'; label: string }[] = [
    { id: 'all', label: 'Все' },
    ...(positions.length > 0 ? [{ id: 'mine' as const, label: `Мои: ${positions.length}` }] : []),
    ...SECTORS.map((id) => ({ id, label: getStockSectorName(id) })),
  ];

  return (
    <div className="space-y-2">
      <div ref={dealRef} className="scroll-mt-2">
        {selected ? (
          <Deal key={selected.id} stock={selected} cash={cash} onClose={() => setSelectedId(null)} />
        ) : (
          <p className="text-xs text-content-muted">Нажмите на бумагу — откроется покупка и продажа.</p>
        )}
      </div>

      <div className="flex flex-wrap gap-1">
        {chips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            aria-pressed={sector === chip.id}
            onClick={() => setSector(chip.id)}
            className={`btn hud-touch px-2 text-xs ${sector === chip.id ? 'btn-info' : ''}`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <EmptyState title="Таких бумаг нет" hint="Выберите другую отрасль или «Все»." />
      ) : (
        <div className="overflow-x-auto rounded-md border border-edge">
          <table className="data-table w-full">
            <thead>
              <tr>
                {head('symbol', 'Бумага', 'text-left')}
                {head('price', 'Цена', 'text-right')}
                {head('change', 'Сутки', 'text-right')}
                {head('dividend', 'Див./ч', 'text-right')}
              </tr>
            </thead>
            <tbody>
              {shown.map((stock) => {
                const position = positions.find((p) => p.stockId === stock.id);
                return (
                  <tr
                    key={stock.id}
                    className={`cursor-pointer ${selected?.id === stock.id ? 'bg-accent/10' : ''}`}
                    onClick={() => setSelectedId(stock.id)}
                  >
                    <td>
                      <button type="button" className="hud-touch flex w-full min-w-0 items-center gap-1.5 text-left">
                        <span className="shrink-0"><GameIcon icon={stock.emoji} /></span>
                        <span className="min-w-0">
                          <span className="block font-mono text-sm font-semibold">{stock.symbol}</span>
                          <span className="block max-w-32 truncate text-xs text-content-muted">
                            {position ? `у вас ${formatNumber(D(position.shares))} шт.` : stock.name}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="whitespace-nowrap text-right font-mono text-xs tabular-nums">{formatNumber(D(stock.currentPrice))}</td>
                    <td className={`whitespace-nowrap text-right font-mono text-xs tabular-nums ${signTone(stock.dayChange)}`}>
                      {stock.dayChange > 0 ? '+' : ''}{stock.dayChange.toFixed(1)} %
                    </td>
                    <td className="whitespace-nowrap text-right font-mono text-xs tabular-nums text-accent">{dividendPercent(stock)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {marketEvents.length > 0 && (
        <Fold title="Новости рынка" note={marketEvents.length}>
          <ul className="space-y-1">
            {marketEvents.slice(-5).reverse().map((event, index) => (
              <li key={index} className={`text-xs ${event.magnitude > 0 ? 'text-accent' : 'text-danger'}`}>
                <IconText>{event.description}</IconText>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}
