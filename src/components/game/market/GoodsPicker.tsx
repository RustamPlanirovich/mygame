/**
 * Список товаров рынка базы — один у «Спота» и у лимитных ордеров (bigplan 73).
 *
 * Было четыре кнопки в строку. Товаров стало полсотни, поэтому сначала то, что лежит на складе и продаётся
 * сразу, потом то, что можно купить, — и список прокручивается сам, а не отодвигает кнопки сделки за экран.
 */

import type Decimal from 'break_eternity.js';
import type { ResourceState, ResourceType, TradeResourceType } from '../../../core/gameTypes';
import { TRADE_LABEL } from '../../../core/constants/labels';
import { formatNumber } from '../../../core/math/format';
import { spotGoods } from '../../../core/systems/spotMarket';

interface GoodsPickerProps {
  selected: TradeResourceType;
  onSelect: (resource: TradeResourceType) => void;
  resources: Record<ResourceType, ResourceState>;
  /** Что рынок продаёт сейчас (useOpenSpotGoods). */
  openToBuy: ReadonlySet<TradeResourceType>;
  /** Цена покупки единицы — подпись у того, чего нет на складе. */
  buyPriceOf: (resource: TradeResourceType) => Decimal;
}

export function GoodsPicker({ selected, onSelect, resources, openToBuy, buyPriceOf }: GoodsPickerProps) {
  const { held, buyable } = spotGoods((r) => resources[r].amount, openToBuy);

  const group = (title: string, goods: TradeResourceType[], noteOf: (r: TradeResourceType) => string) =>
    goods.length > 0 && (
      <div>
        <div className="mb-1 text-2xs text-cyber-text-dim">{title}</div>
        <div className="flex flex-wrap gap-1.5">
          {goods.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={r === selected}
              className={`min-h-11 rounded-lg border px-2.5 py-1 text-left transition-all md:min-h-0 ${
                r === selected ? 'border-cyber-blue bg-cyber-blue/10' : 'border-cyber-gray/40 hover:border-cyber-blue/60'
              }`}
              onClick={() => onSelect(r)}
            >
              <div className={`text-sm font-medium ${r === selected ? 'text-cyber-blue' : 'text-cyber-text'}`}>
                {TRADE_LABEL[r]}
              </div>
              <div className="font-mono text-xs text-cyber-text-dim">{noteOf(r)}</div>
            </button>
          ))}
        </div>
      </div>
    );

  return (
    <>
      <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
        {group('На складе — можно продать', held, (r) => formatNumber(resources[r].amount))}
        {group('Можно купить', buyable, (r) => `${formatNumber(buyPriceOf(r))} ₡`)}
      </div>
      <div className="mt-2 text-2xs text-cyber-text-dim">
        Продаётся всё торгуемое, что лежит на складе. Купить можно то, чьё производство вы уже открыли.
      </div>
    </>
  );
}
