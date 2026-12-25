/**
 * «Брокер продаст всё выше 71 100» — там, где товар кладут на склад (bigplan 77).
 *
 * Купленное доверху и забранное из сейфа уходило обратно на рынок в ту же секунду, на треть дешевле: Брокер держит
 * только девять десятых склада. Кнопка рядом выводит товар из автопродажи, не уводя на его карточку.
 */
import type Decimal from 'break_eternity.js';
import type { TradeResourceType } from '../../../core/gameTypes';
import { TRADE_LABEL } from '../../../core/constants/labels';
import { brokerKeep } from '../../../core/systems/broker';
import { pieces } from '../../../core/systems/spotDeal';
import { useGameStore } from '../../../features/gameStore';

export function BrokerWarning({ good, incoming }: { good: TradeResourceType; incoming: Decimal }) {
  const { amount, max } = useGameStore((s) => s.resources[good]);
  const demons = useGameStore((s) => s.demons);
  const exclude = useGameStore((s) => s.toggleBrokerAutoSell);
  const keep = brokerKeep(good, max, demons);
  if (!keep || incoming.lte(0) || amount.add(incoming).lte(keep)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-warning">
      <span className="min-w-0 flex-1 basis-40">Брокер продаст всё выше {pieces(keep)}.</span>
      <button type="button" className="btn hud-touch px-2 text-xs" onClick={() => exclude(good)}>
        Не продавать: {TRADE_LABEL[good]}
      </button>
    </div>
  );
}
