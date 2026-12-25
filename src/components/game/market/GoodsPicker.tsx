/**
 * Список товаров рынка базы — один у «Торговли» и у отложенных ордеров (bigplan 73).
 *
 * Было четыре кнопки в строку. Товаров стало полсотни, поэтому на виду короткая строка: полные склады первыми —
 * их продают в первую очередь, — выбранный товар всегда в ней, остальное открывает «Ещё N».
 */

import { useEffect, useState } from 'react';
import type Decimal from 'break_eternity.js';
import type { TradeResourceType } from '../../../core/gameTypes';
import { TRADE_LABEL } from '../../../core/constants/labels';
import { formatNumber } from '../../../core/math/format';
import { pieces } from '../../../core/systems/spotDeal';
import { isStockFull, spotChips, spotGoods, type SpotGoods } from '../../../core/systems/spotMarket';
import { useGameStore } from '../../../features/gameStore';

/** Сколько товаров видно до «Ещё»: две строки на панели и три на узком телефоне. */
const SHORT_LIST = 7;

interface GoodsPickerProps {
  selected: TradeResourceType;
  onSelect: (resource: TradeResourceType) => void;
  /** Что рынок продаёт сейчас (useOpenSpotGoods). */
  openToBuy: ReadonlySet<TradeResourceType>;
  /** Цена покупки единицы — подпись у того, чего нет на складе. */
  buyPriceOf: (resource: TradeResourceType) => Decimal;
}

interface Listed extends SpotGoods {
  full: ReadonlySet<TradeResourceType>;
}

function readGoods(openToBuy: ReadonlySet<TradeResourceType>): Listed {
  const { resources } = useGameStore.getState();
  const goods = spotGoods((r) => resources[r].amount, openToBuy);
  return { ...goods, full: new Set(goods.held.filter((r) => isStockFull(resources[r].amount, resources[r].max))) };
}

export function GoodsPicker({ selected, onSelect, openToBuy, buyPriceOf }: GoodsPickerProps) {
  const resources = useGameStore((s) => s.resources);
  const pricesAt = useGameStore((s) => s.market.nextUpdateAt);
  const [all, setAll] = useState(false);
  /*
   * Состав и порядок списка меняются вместе с ценами, а не каждый шаг: деталь, которую завод тут же съедает,
   * мигала бы в строке, и кнопка уезжала бы из-под пальца. Количество на кнопках — живое.
   */
  const [goods, setGoods] = useState(() => readGoods(openToBuy));
  useEffect(() => setGoods(readGoods(openToBuy)), [openToBuy, pricesAt]);

  const short = spotChips(goods.held, { isFull: (r) => goods.full.has(r), selected, limit: SHORT_LIST });
  const rest = new Set([...goods.held, ...goods.buyable, ...short]).size - short.length;

  const chip = (r: TradeResourceType) => {
    const { amount, max } = resources[r];
    const full = isStockFull(amount, max);
    return (
      <button
        key={r}
        type="button"
        aria-pressed={r === selected}
        onClick={() => {
          onSelect(r);
          setAll(false);
        }}
        className={`hud-touch rounded-md border px-2 py-1 text-left text-xs ${
          r === selected ? 'border-info bg-info/10' : 'border-edge hover:border-edge-strong'
        }`}
      >
        <span className="block font-semibold text-content-primary">{TRADE_LABEL[r]}</span>
        <span className={`block font-mono tabular-nums ${full ? 'text-warning' : 'text-content-muted'}`}>
          {amount.gte(0.01) ? pieces(amount) : openToBuy.has(r) ? `${formatNumber(buyPriceOf(r))} ₡` : '0'}
          {full && ' ПОЛНО'}
        </span>
      </button>
    );
  };

  const group = (title: string, list: TradeResourceType[]) =>
    list.length > 0 && (
      <div>
        <div className="mb-1 text-xs text-content-muted">{title}</div>
        <div className="flex flex-wrap gap-1.5">{list.map(chip)}</div>
      </div>
    );

  return (
    <div className="space-y-2">
      {all ? (
        <>
          {group('На складе — можно продать', goods.held)}
          {group('Можно купить', goods.buyable)}
          <p className="text-xs text-content-muted">
            Продаётся всё торгуемое, что лежит на складе. Купить можно то, чьё производство вы уже открыли.
          </p>
        </>
      ) : (
        <div className="flex flex-wrap gap-1.5">{short.map(chip)}</div>
      )}
      {(rest > 0 || all) && (
        <button type="button" className="btn btn-ghost hud-touch px-2 text-xs" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Свернуть список' : `Все товары: ещё ${rest}`}
        </button>
      )}
    </div>
  );
}
