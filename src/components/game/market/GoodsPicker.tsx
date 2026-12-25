/**
 * Список товаров рынка базы — один у «Торговли» и у ордеров «По своей цене» (bigplan 73).
 *
 * Было четыре кнопки в строку. Товаров стало полсотни, поэтому на виду короткая строка: полные склады первыми —
 * их продают в первую очередь, — выбранный товар всегда в ней, остальное открывает «Ещё N».
 *
 * На кнопке — и сколько лежит, и сколько за это дадут, и порядок по выручке: «что из моего выгоднее продать?»
 * узнавали, нажимая товары по одному (bigplan 77).
 */

import { useEffect, useMemo, useState } from 'react';
import type Decimal from 'break_eternity.js';
import type { TradeResourceType } from '../../../core/gameTypes';
import { TRADE_LABEL } from '../../../core/constants/labels';
import { MARKET_RESOURCES } from '../../../core/constants/market';
import { resourceLabel } from '../../../core/i18n/label';
import { formatNumber } from '../../../core/math/format';
import { buildingGateOf } from '../../../core/systems/buildingAccess';
import { pieces } from '../../../core/systems/spotDeal';
import { closedSpotGoods, isStockFull, spotChips, spotGoods, unsellable, type SpotGoods } from '../../../core/systems/spotMarket';
import { useGameStore } from '../../../features/gameStore';
import { Fold } from '../../ui';
import { PlaceLink } from '../PlaceLink';

/** Сколько товаров видно до «Ещё»: две строки на панели и три на узком телефоне. */
const SHORT_LIST = 7;

type PriceOf = (resource: TradeResourceType) => Decimal;

interface GoodsPickerProps {
  selected: TradeResourceType;
  onSelect: (resource: TradeResourceType) => void;
  /** Что рынок продаёт сейчас (useOpenSpotGoods). */
  openToBuy: ReadonlySet<TradeResourceType>;
  /** Цена покупки единицы — подпись у того, чего нет на складе. */
  buyPriceOf: PriceOf;
  /** Цена продажи единицы — из неё выручка за всё, что лежит. */
  sellPriceOf: PriceOf;
}

interface Listed extends SpotGoods {
  full: ReadonlySet<TradeResourceType>;
}

function readGoods(openToBuy: ReadonlySet<TradeResourceType>, sellPriceOf: PriceOf): Listed {
  const { resources } = useGameStore.getState();
  const { held, buyable } = spotGoods((r) => resources[r].amount, openToBuy);
  const income = new Map(held.map((r) => [r, resources[r].amount.mul(sellPriceOf(r))]));
  held.sort((a, b) => income.get(b)!.cmp(income.get(a)!));
  return { held, buyable, full: new Set(held.filter((r) => isStockFull(resources[r].amount, resources[r].max))) };
}

/** Что рынок не берёт и чего ещё не продаёт. */
function NotForSale({ listed }: { listed: ReadonlySet<TradeResourceType> }) {
  const [closed, stuck] = useMemo(() => {
    const s = useGameStore.getState();
    return [
      closedSpotGoods(MARKET_RESOURCES.filter((r) => !listed.has(r)), s.buildings, buildingGateOf(s)),
      unsellable(s.resources).map((r) => `${resourceLabel(r)} ${pieces(s.resources[r].amount)}`),
    ];
  }, [listed]);
  const count = closed.reduce((sum, group) => sum + group.goods.length, 0);
  return (
    <>
      {stuck.length > 0 && <p className="text-xs text-content-muted">Рынок не берёт: {stuck.join(', ')}.</p>}
      {count > 0 && (
        <Fold title="Ещё закрыто" note={count}>
          <ul className="space-y-1.5 text-xs text-content-muted">
            {closed.map(({ goods, lock }) => (
              <li key={lock.name ?? ''}>
                <span className="text-content-secondary">{goods.map((r) => TRADE_LABEL[r]).join(', ')}</span> —{' '}
                {lock.kind === null ? (
                  'в следующих главах'
                ) : lock.technologyId ? (
                  <PlaceLink target={{ to: 'technology', technologyId: lock.technologyId }}>технология «{lock.name}»</PlaceLink>
                ) : (
                  <PlaceLink target={{ to: 'section', section: 'prestige' }}>чертёж «{lock.name}»</PlaceLink>
                )}
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </>
  );
}

export function GoodsPicker({ selected, onSelect, openToBuy, buyPriceOf, sellPriceOf }: GoodsPickerProps) {
  const resources = useGameStore((s) => s.resources);
  const pricesAt = useGameStore((s) => s.market.nextUpdateAt);
  const [all, setAll] = useState(false);
  /*
   * Состав и порядок списка меняются вместе с ценами, а не каждый шаг: деталь, которую завод тут же съедает,
   * мигала бы в строке, и кнопка уезжала бы из-под пальца. Количество на кнопках — живое.
   */
  const [goods, setGoods] = useState(() => readGoods(openToBuy, sellPriceOf));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- цены меняются вместе с pricesAt, а сама функция — каждый показ
  useEffect(() => setGoods(readGoods(openToBuy, sellPriceOf)), [openToBuy, pricesAt]);

  const short = spotChips(goods.held, { isFull: (r) => goods.full.has(r), selected, limit: SHORT_LIST });
  const rest = new Set([...goods.held, ...goods.buyable, ...short]).size - short.length;
  const listed = useMemo(() => new Set([...goods.held, ...goods.buyable]), [goods]);

  const chip = (r: TradeResourceType) => {
    const { amount, max } = resources[r];
    const full = isStockFull(amount, max);
    const held = amount.gte(0.01);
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
        <span className="block">
          <span className="font-semibold text-content-primary">{TRADE_LABEL[r]}</span>
          {held && (
            // У полного склада — вместимость: запас дрожит у предела, и число мигало бы.
            <span className={`ml-1.5 font-mono tabular-nums ${full ? 'text-warning' : 'text-content-secondary'}`}>
              {pieces(full ? max : amount)}
            </span>
          )}
        </span>
        <span className="block text-content-muted">
          {full && <span className="text-warning">ПОЛНО · </span>}
          {held ? (
            <>
              всё за <span className="font-mono tabular-nums">{formatNumber(sellPriceOf(r).mul(full ? max : amount))} ₡</span>
            </>
          ) : openToBuy.has(r) ? (
            <>
              купить по <span className="font-mono tabular-nums">{formatNumber(buyPriceOf(r))} ₡</span>
            </>
          ) : (
            'на складе нет'
          )}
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
          {group('На складе — можно продать, дороже всего первым', goods.held)}
          {group('Можно купить', goods.buyable)}
          <NotForSale listed={listed} />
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
